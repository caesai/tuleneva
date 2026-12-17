/**
 * @file Читает ZIP метода store из теста: имена, CRC и байты без сторонней библиотеки.
 */

/** Файл из локального заголовка. */
export interface StoredZipFile {
    /** Имя в UTF-8. */
    name: string;
    /** Метод сжатия. Для store это 0. */
    method: number;
    /** Флаги, включая бит UTF-8. */
    flags: number;
    /** CRC32. */
    crc: number;
    /** Байты файла. */
    data: Buffer;
}

/**
 * Обходит локальные заголовки до центрального каталога и сверяет конец архива.
 * @param file Байты ZIP
 * @returns Файлы по порядку
 */
export const readStoredZip = (file: Buffer): StoredZipFile[] => {
    const files: StoredZipFile[] = [];
    let offset = 0;
    while (offset + 4 <= file.length) {
        const signature = file.readUInt32LE(offset);
        if (signature === 0x02014b50) {
            break;
        }
        if (signature !== 0x04034b50) {
            throw new Error(`Не локальный заголовок ZIP по смещению ${offset}.`);
        }
        const flags = file.readUInt16LE(offset + 6);
        const method = file.readUInt16LE(offset + 8);
        const crc = file.readUInt32LE(offset + 14);
        const compressed = file.readUInt32LE(offset + 18);
        const uncompressed = file.readUInt32LE(offset + 22);
        const nameLength = file.readUInt16LE(offset + 26);
        const extraLength = file.readUInt16LE(offset + 28);
        const nameStart = offset + 30;
        const name = file.toString('utf8', nameStart, nameStart + nameLength);
        const dataStart = nameStart + nameLength + extraLength;
        const data = Buffer.from(file.subarray(dataStart, dataStart + compressed));
        if (compressed !== uncompressed) {
            throw new Error(`Файл ${name} сжат, метод ${method}.`);
        }
        files.push({ name, method, flags, crc, data });
        offset = dataStart + compressed;
    }
    const centralStart = offset;
    let count = 0;
    while (offset + 4 <= file.length && file.readUInt32LE(offset) === 0x02014b50) {
        const nameLength = file.readUInt16LE(offset + 28);
        const extraLength = file.readUInt16LE(offset + 30);
        const commentLength = file.readUInt16LE(offset + 32);
        offset += 46 + nameLength + extraLength + commentLength;
        count += 1;
    }
    if (offset + 22 > file.length || file.readUInt32LE(offset) !== 0x06054b50) {
        throw new Error('В ZIP нет конца центрального каталога.');
    }
    const total = file.readUInt16LE(offset + 10);
    const centralSize = file.readUInt32LE(offset + 12);
    const centralOffset = file.readUInt32LE(offset + 16);
    if (total !== count || count !== files.length || centralOffset !== centralStart) {
        throw new Error('Центральный каталог ZIP не сходится с файлами.');
    }
    if (centralOffset + centralSize !== offset) {
        throw new Error('Длина центрального каталога ZIP не сходится.');
    }
    return files;
};
