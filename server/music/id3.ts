/**
 * @file ID3v2.3 для скачиваемого MP3: UTF-16 и обложка, без ffmpeg.
 * Старый тег в начале и ID3v1 в конце снимаются. Кадры MPEG после тега не трогаются.
 */

/** Обложка кадра APIC. WebP сюда уже не приходит: его переводят в JPEG раньше. */
export interface Id3Cover {
    /** MIME, который понимают плееры. */
    mime: 'image/jpeg' | 'image/png';
    /** Байты картинки. */
    bytes: Buffer;
}

/** Теги одной записи. Пустые альбом и номер не пишутся. */
export interface Id3Tags {
    /** TIT2. */
    title: string;
    /** TPE1, строка «кто играет». */
    artist: string;
    /** TALB, если запись в видимом альбоме. */
    album?: string | null;
    /** TRCK, например `2/10`. */
    trackNumber?: string | null;
    /** APIC, лицевая обложка. Нет кадра — поля нет. */
    cover?: Id3Cover | null;
}

/** Разобранный тег. `audio` — байты после заголовка, без декодирования unsync. */
export interface ParsedId3 {
    /** 3 или 4. */
    version: number;
    /** Текстовые кадры: TIT2, TPE1, TALB, TRCK. */
    texts: Record<string, string>;
    /** Первая картинка или null. */
    cover: Id3Cover | null;
    /** Хвост файла после тега. */
    audio: Buffer;
}

/**
 * Снимает NUL, чтобы кадр не оборвался посередине строки.
 * @param value Текст из базы
 * @returns Строка без нулевых байтов
 */
const cleanTagText = (value: string): string => value.replace(/\0/g, '').trim();

/**
 * Четыре байта synchsafe.
 * @param size Длина тела тега, меньше 256 МБ
 * @returns Буфер
 */
const encodeSynchsafe = (size: number): Buffer => Buffer.from([
    (size >> 21) & 0x7f,
    (size >> 14) & 0x7f,
    (size >> 7) & 0x7f,
    size & 0x7f,
]);

/**
 * Читает synchsafe. Старший бит в байте — это не synchsafe.
 * @param body Буфер
 * @param offset Начало четырёх байтов
 * @returns Число или null
 */
const decodeSynchsafe = (body: Buffer, offset: number): number | null => {
    if (offset + 4 > body.length) {
        return null;
    }
    const bytes = [body[offset], body[offset + 1], body[offset + 2], body[offset + 3]];
    if (bytes.some((byte) => (byte & 0x80) !== 0)) {
        return null;
    }
    return (bytes[0] << 21) | (bytes[1] << 14) | (bytes[2] << 7) | bytes[3];
};

/**
 * Вставляет нули после ложного синхрослова MPEG внутри тега (ID3v2.3 §5).
 * @param data Тело тега до флага
 * @returns Байты, которые лежат в файле
 */
const unsynchronise = (data: Buffer): Buffer => {
    const out: number[] = [];
    for (let index = 0; index < data.length; index += 1) {
        const byte = data[index];
        out.push(byte);
        const next = data[index + 1];
        if (byte === 0xff && next !== undefined && (next === 0x00 || (next & 0xe0) === 0xe0)) {
            out.push(0x00);
        }
    }
    return Buffer.from(out);
};

/**
 * Убирает нули, вставленные unsynchronisation.
 * @param data Тело тега из файла
 * @returns Байты кадров
 */
const deunsynchronise = (data: Buffer): Buffer => {
    const out: number[] = [];
    for (let index = 0; index < data.length; index += 1) {
        out.push(data[index]);
        if (data[index] === 0xff && data[index + 1] === 0x00) {
            index += 1;
        }
    }
    return Buffer.from(out);
};

/**
 * Один кадр ID3v2.3: id, размер без synchsafe, флаги, данные.
 * @param id Четыре латинские буквы
 * @param payload Тело кадра
 * @returns Кадр
 */
const frame = (id: string, payload: Buffer): Buffer => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(payload.length, 0);
    return Buffer.concat([
        Buffer.from(id, 'ascii'),
        size,
        Buffer.from([0x00, 0x00]),
        payload,
    ]);
};

/**
 * Текст в UTF-16 с BOM. Кириллица живёт в этом кодировании у ID3v2.3.
 * @param value Строка
 * @returns Байт кодировки и текст
 */
const utf16Text = (value: string): Buffer => Buffer.concat([
    Buffer.from([0x01]),
    Buffer.from([0xff, 0xfe]),
    Buffer.from(value, 'utf16le'),
]);

/**
 * Собирает тело тега без заголовка и без unsync.
 * @param tags Поля записи
 * @returns Кадры и короткий хвост нулей
 */
const encodeFrames = (tags: Id3Tags): Buffer => {
    const frames = [
        frame('TIT2', utf16Text(cleanTagText(tags.title))),
        frame('TPE1', utf16Text(cleanTagText(tags.artist))),
    ];
    const album = tags.album ? cleanTagText(tags.album) : '';
    if (album) {
        frames.push(frame('TALB', utf16Text(album)));
    }
    const trackNumber = tags.trackNumber ? cleanTagText(tags.trackNumber) : '';
    if (trackNumber) {
        frames.push(frame('TRCK', utf16Text(trackNumber)));
    }
    if (tags.cover && tags.cover.bytes.length > 0) {
        frames.push(frame('APIC', Buffer.concat([
            Buffer.from([0x00]),
            Buffer.from(`${tags.cover.mime}\0`, 'latin1'),
            Buffer.from([0x03]),
            Buffer.from([0x00]),
            tags.cover.bytes,
        ])));
    }
    return Buffer.concat([...frames, Buffer.alloc(16)]);
};

/**
 * Длина ID3v2 в начале файла, вместе с заголовком и футером v2.4.
 * Невалидный заголовок не снимается: это может быть начало звука.
 * @param file Файл
 * @returns Сколько байт занимает тег, или 0
 */
const id3v2PrefixLength = (file: Buffer): number => {
    if (file.length < 10 || file.toString('ascii', 0, 3) !== 'ID3') {
        return 0;
    }
    const major = file[3];
    if (major < 2 || major > 4) {
        return 0;
    }
    const size = decodeSynchsafe(file, 6);
    if (size === null) {
        return 0;
    }
    const footer = major === 4 && (file[5] & 0x10) !== 0 ? 10 : 0;
    const total = 10 + size + footer;
    if (total > file.length) {
        return 0;
    }
    return total;
};

/**
 * Убирает ID3v2 в начале (несколько подряд) и ID3v1 в последних 128 байтах.
 * @param file Исходный MP3
 * @returns Байты звука
 */
export const stripLegacyId3 = (file: Buffer): Buffer => {
    let audio = file;
    let prefix = id3v2PrefixLength(audio);
    while (prefix > 0) {
        audio = audio.subarray(prefix);
        prefix = id3v2PrefixLength(audio);
    }
    if (
        audio.length >= 128
        && audio.toString('ascii', audio.length - 128, audio.length - 125) === 'TAG'
    ) {
        audio = audio.subarray(0, audio.length - 128);
    }
    return audio;
};

/**
 * Пишет новый ID3v2.3 перед звуком. Прежний тег в файл не переносится.
 * @param source Исходный MP3, с тегами или без
 * @param tags Свежие поля записи
 * @returns Файл для скачивания
 */
export const embedId3v2 = (source: Buffer, tags: Id3Tags): Buffer => {
    const audio = stripLegacyId3(source);
    const raw = encodeFrames(tags);
    const body = unsynchronise(raw);
    const header = Buffer.alloc(10);
    header.write('ID3', 0, 'ascii');
    header[3] = 3;
    header[4] = 0;
    header[5] = body.length === raw.length ? 0 : 0x80;
    encodeSynchsafe(body.length).copy(header, 6);
    return Buffer.concat([header, body, audio]);
};

/**
 * Текст кадра: байт кодировки и строка.
 * @param payload Тело текстового кадра
 * @returns Строка без хвостовых NUL
 */
const decodeText = (payload: Buffer): string => {
    if (payload.length === 0) {
        return '';
    }
    const encoding = payload[0];
    const data = payload.subarray(1);
    if (encoding === 0) {
        return data.toString('latin1').replace(/\0+$/u, '');
    }
    if (encoding === 3) {
        return data.toString('utf8').replace(/\0+$/u, '');
    }
    if (encoding !== 1 && encoding !== 2) {
        return '';
    }
    let body = data;
    let little = encoding === 1;
    if (body.length >= 2 && body[0] === 0xff && body[1] === 0xfe) {
        little = true;
        body = body.subarray(2);
    } else if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) {
        little = false;
        body = body.subarray(2);
    }
    const even = body.length - (body.length % 2);
    const text = little
        ? body.subarray(0, even).toString('utf16le')
        : Buffer.from(body.subarray(0, even)).swap16().toString('utf16le');
    return text.replace(/\0+$/u, '');
};

/**
 * APIC с латинским описанием (так пишет {@link embedId3v2}).
 * @param payload Тело кадра
 * @returns Картинка или null
 */
const decodeApic = (payload: Buffer): Id3Cover | null => {
    if (payload.length < 4 || payload[0] !== 0) {
        return null;
    }
    const mimeEnd = payload.indexOf(0, 1);
    if (mimeEnd < 0 || mimeEnd + 2 >= payload.length) {
        return null;
    }
    const mime = payload.toString('latin1', 1, mimeEnd);
    if (mime !== 'image/jpeg' && mime !== 'image/png') {
        return null;
    }
    const descriptionEnd = payload.indexOf(0, mimeEnd + 2);
    if (descriptionEnd < 0) {
        return null;
    }
    return {
        mime,
        bytes: Buffer.from(payload.subarray(descriptionEnd + 1)),
    };
};

/**
 * Читает ID3v2.3 или 2.4 в начале файла.
 * @param file MP3
 * @returns Тег и хвост или null, если заголовка нет
 */
export const readId3v2 = (file: Buffer): ParsedId3 | null => {
    const prefix = id3v2PrefixLength(file);
    if (prefix < 10 || file[3] < 3) {
        return null;
    }
    const version = file[3];
    const size = decodeSynchsafe(file, 6);
    if (size === null) {
        return null;
    }
    let body: Buffer = file.subarray(10, 10 + size);
    if ((file[5] & 0x80) !== 0) {
        body = deunsynchronise(body);
    }
    const texts: Record<string, string> = {};
    let cover: Id3Cover | null = null;
    let offset = 0;
    while (offset + 10 <= body.length) {
        const id = body.toString('ascii', offset, offset + 4);
        if (!/^[A-Z0-9]{4}$/.test(id)) {
            break;
        }
        const frameSize = version === 4
            ? decodeSynchsafe(body, offset + 4)
            : body.readUInt32BE(offset + 4);
        if (frameSize === null || frameSize < 0 || offset + 10 + frameSize > body.length) {
            break;
        }
        const payload = body.subarray(offset + 10, offset + 10 + frameSize);
        if (id.startsWith('T')) {
            texts[id] = decodeText(payload);
        } else if (id === 'APIC' && !cover) {
            cover = decodeApic(payload);
        }
        offset += 10 + frameSize;
    }
    return {
        version,
        texts,
        cover,
        audio: file.subarray(prefix),
    };
};
