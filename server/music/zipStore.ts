/**
 * @file ZIP без сжатия: метод store, флаг UTF-8 в имени.
 * MP3 уже сжат, поэтому уровень 0 не тратит CPU и не раздувает чтение на VPS.
 * Каталог и локальные заголовки пишутся одним кодом, чтобы длина ответа совпала с телом.
 */
import fs from 'node:fs/promises';
import { crc32 } from 'node:zlib';

/** Один файл архива. Имя — путь внутри ZIP, без каталогов. */
export interface StoredZipEntry {
    /** Имя в архиве, UTF-8. Слеши и нули не допускаются. */
    name: string;
    /** Байты файла. Для store они же лежат в архиве. */
    data: Buffer;
}

/** Файл на диске, который надо положить в архив, не держа все MP3 в памяти разом. */
export interface StoredZipFileEntry {
    /** Имя в архиве. */
    name: string;
    /** Абсолютный путь временного MP3. */
    sourcePath: string;
}

/** Метка времени DOS внутри ZIP. Одна на весь архив. */
interface DosStamp {
    /** Время. */
    time: number;
    /** Дата. */
    date: number;
}

/** Запланированный файл: заголовки уже посчитаны, данные ещё можно записать потоком. */
interface PlannedZipEntry {
    /** Безопасное имя, оно же в локальном и центральном заголовках. */
    name: string;
    /** Локальный заголовок. */
    local: Buffer;
    /** Строка центрального каталога. */
    central: Buffer;
    /** Несжатые байты. */
    data: Buffer;
}

const LOCAL_HEADER = 30;
const CENTRAL_HEADER = 46;
const EOCD_SIZE = 22;
/** Бит 11: имя в UTF-8, а не в CP437. */
const UTF8_FLAG = 0x0800;
/** Версия 2.0. Старший байт 3 — Unix, чтобы у файла был обычный режим. */
const VERSION_MADE_BY = 0x0314;
const VERSION_NEEDED = 20;
const UNIX_FILE_MODE = 0o100644;

/**
 * Текущие дата и время в формате DOS.
 * @param now Момент сборки
 * @returns Два слова заголовка
 */
const dosStamp = (now: Date): DosStamp => {
    const year = Math.max(now.getFullYear(), 1980);
    return {
        time: (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1),
        date: ((year - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(),
    };
};

/**
 * Имя внутри архива без перехода по каталогам.
 * @param name То, что просит вызывающий код
 * @returns Одна строка файла
 */
const safeEntryName = (name: string): string => {
    const cleaned = name.replace(/[\\/\0]/g, ' ').trim();
    if (!cleaned || cleaned === '.' || cleaned === '..') {
        throw new Error('Пустое имя в архиве.');
    }
    return cleaned;
};

/**
 * Локальный заголовок store: размер и CRC уже известны, data descriptor не нужен.
 * @param name Имя UTF-8
 * @param checksum CRC32 данных
 * @param size Длина
 * @param stamp Дата DOS
 * @returns Заголовок и имя
 */
const localHeader = (name: string, checksum: number, size: number, stamp: DosStamp): Buffer => {
    const filename = Buffer.from(name, 'utf8');
    const header = Buffer.alloc(LOCAL_HEADER);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(VERSION_NEEDED, 4);
    header.writeUInt16LE(UTF8_FLAG, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt16LE(stamp.time, 10);
    header.writeUInt16LE(stamp.date, 12);
    header.writeUInt32LE(checksum >>> 0, 14);
    header.writeUInt32LE(size, 18);
    header.writeUInt32LE(size, 22);
    header.writeUInt16LE(filename.length, 26);
    header.writeUInt16LE(0, 28);
    return Buffer.concat([header, filename]);
};

/**
 * Строка центрального каталога. Смещение — начало локального заголовка.
 * @param name Имя UTF-8
 * @param checksum CRC32
 * @param size Длина
 * @param offset Смещение локального заголовка
 * @param stamp Дата DOS
 * @returns Заголовок и имя
 */
const centralHeader = (
    name: string,
    checksum: number,
    size: number,
    offset: number,
    stamp: DosStamp,
): Buffer => {
    const filename = Buffer.from(name, 'utf8');
    const header = Buffer.alloc(CENTRAL_HEADER);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(VERSION_MADE_BY, 4);
    header.writeUInt16LE(VERSION_NEEDED, 6);
    header.writeUInt16LE(UTF8_FLAG, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(stamp.time, 12);
    header.writeUInt16LE(stamp.date, 14);
    header.writeUInt32LE(checksum >>> 0, 16);
    header.writeUInt32LE(size, 20);
    header.writeUInt32LE(size, 24);
    header.writeUInt16LE(filename.length, 28);
    header.writeUInt16LE(0, 30);
    header.writeUInt16LE(0, 32);
    header.writeUInt16LE(0, 34);
    header.writeUInt16LE(0, 36);
    header.writeUInt32LE((UNIX_FILE_MODE << 16) >>> 0, 38);
    header.writeUInt32LE(offset, 42);
    return Buffer.concat([header, filename]);
};

/**
 * Конец центрального каталога.
 * @param count Число файлов, меньше 65535
 * @param centralSize Длина каталога
 * @param centralOffset Смещение каталога
 * @returns 22 байта
 */
const endOfCentralDirectory = (count: number, centralSize: number, centralOffset: number): Buffer => {
    const header = Buffer.alloc(EOCD_SIZE);
    header.writeUInt32LE(0x06054b50, 0);
    header.writeUInt16LE(0, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(count, 8);
    header.writeUInt16LE(count, 10);
    header.writeUInt32LE(centralSize, 12);
    header.writeUInt32LE(centralOffset, 16);
    header.writeUInt16LE(0, 20);
    return header;
};

/**
 * Заголовки одного файла. Данные в архив не кладёт: их пишет вызывающий код следом.
 * @param name Имя
 * @param data Байты
 * @param offset Текущее смещение
 * @param stamp Дата архива
 * @returns Заголовки и безопасное имя
 */
const planEntry = (
    name: string,
    data: Buffer,
    offset: number,
    stamp: DosStamp,
): PlannedZipEntry => {
    if (data.length > 0xffffffff || offset > 0xffffffff) {
        throw new Error('Архив больше 4 ГБ.');
    }
    const safe = safeEntryName(name);
    const checksum = crc32(data) >>> 0;
    return {
        name: safe,
        local: localHeader(safe, checksum, data.length, stamp),
        central: centralHeader(safe, checksum, data.length, offset, stamp),
        data,
    };
};

/**
 * Длина ZIP методом store. Совпадает с тем, что запишут {@link buildStoredZip} и {@link pipeStoredZip}.
 * @param entries Имена и размеры файлов
 * @returns Число байт архива
 */
export const storedZipByteLength = (
    entries: Array<{ name: string; bytes: number }>,
): number => {
    let total = EOCD_SIZE;
    for (const entry of entries) {
        const nameLen = Buffer.byteLength(safeEntryName(entry.name));
        total += LOCAL_HEADER + nameLen + entry.bytes + CENTRAL_HEADER + nameLen;
    }
    return total;
};

/**
 * Собирает ZIP целиком в памяти. Для коротких проверок заголовков.
 * Отдача альбома пишет тот же формат потоком, не через эту функцию.
 * @param entries Файлы по порядку
 * @param now Дата в заголовках. По умолчанию сейчас
 * @returns Байты архива
 */
export const buildStoredZip = (entries: StoredZipEntry[], now = new Date()): Buffer => {
    const stamp = dosStamp(now);
    const planned: PlannedZipEntry[] = [];
    let offset = 0;
    for (const entry of entries) {
        const item = planEntry(entry.name, entry.data, offset, stamp);
        planned.push(item);
        offset += item.local.length + item.data.length;
    }
    const central = Buffer.concat(planned.map((item) => item.central));
    return Buffer.concat([
        ...planned.flatMap((item) => [item.local, item.data]),
        central,
        endOfCentralDirectory(planned.length, central.length, offset),
    ]);
};

/**
 * Пишет ZIP методом store: по одному файлу с диска, затем центральный каталог.
 * @param entries Файлы по порядку
 * @param write Куда слать очередной кусок. Ошибка или обрыв клиента должны reject
 * @param isAborted Клиент уже отключился
 * @param now Дата в заголовках
 * @returns Сколько байт ушло в архив
 */
export const pipeStoredZip = async (
    entries: StoredZipFileEntry[],
    write: (chunk: Buffer) => Promise<void>,
    isAborted: () => boolean = () => false,
    now = new Date(),
): Promise<number> => {
    const stamp = dosStamp(now);
    const centrals: Buffer[] = [];
    let offset = 0;
    for (const entry of entries) {
        if (isAborted()) {
            throw new Error('ALBUM_ZIP_ABORTED');
        }
        const data = await fs.readFile(entry.sourcePath);
        const item = planEntry(entry.name, data, offset, stamp);
        await write(item.local);
        await write(item.data);
        centrals.push(item.central);
        offset += item.local.length + item.data.length;
    }
    if (isAborted()) {
        throw new Error('ALBUM_ZIP_ABORTED');
    }
    const central = Buffer.concat(centrals);
    const end = endOfCentralDirectory(entries.length, central.length, offset);
    await write(central);
    await write(end);
    return offset + central.length + end.length;
};
