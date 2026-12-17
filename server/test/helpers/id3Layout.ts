/**
 * @file Разбор ID3v2.3 по байтам файла, без схемы unsynchronisation.
 * Размер кадра — это число следующих байт, как у ffprobe и обычных плееров.
 */

/** Кадр в том виде, в каком он лежит после заголовка тега. */
export interface StoredId3Frame {
    /** Четыре латинские буквы или цифры. */
    id: string;
    /** Тело ровно той длины, что записана в заголовке кадра. */
    payload: Buffer;
}

/** Тег ID3v2.3, прочитанный без подстановки нулей. */
export interface StoredId3 {
    /** Байт флагов заголовка. У файла для скачивания это 0. */
    flags: number;
    /** Кадры по порядку, без сдвига. */
    frames: StoredId3Frame[];
    /** Хвост тела тега после последнего кадра. */
    padding: Buffer;
    /** Байты после тега. */
    audio: Buffer;
}

/**
 * Читает ID3v2.3 так, как декодер читает `size` байт кадра напрямую.
 * @param file MP3
 * @returns Тег или null, если заголовок не ID3v2.3 или кадр не влезает в тело
 */
export const readStoredId3v23 = (file: Buffer): StoredId3 | null => {
    if (file.length < 10 || file.toString('ascii', 0, 3) !== 'ID3' || file[3] !== 3 || file[4] !== 0) {
        return null;
    }
    if ([file[6], file[7], file[8], file[9]].some((byte) => (byte & 0x80) !== 0)) {
        return null;
    }
    const size = (file[6] << 21) | (file[7] << 14) | (file[8] << 7) | file[9];
    if (10 + size > file.length) {
        return null;
    }
    const body = file.subarray(10, 10 + size);
    const frames: StoredId3Frame[] = [];
    let offset = 0;
    while (offset + 10 <= body.length) {
        const id = body.toString('ascii', offset, offset + 4);
        if (!/^[A-Z0-9]{4}$/.test(id)) {
            break;
        }
        const frameSize = body.readUInt32BE(offset + 4);
        if (offset + 10 + frameSize > body.length) {
            return null;
        }
        frames.push({
            id,
            payload: body.subarray(offset + 10, offset + 10 + frameSize),
        });
        offset += 10 + frameSize;
    }
    return {
        flags: file[5],
        frames,
        padding: body.subarray(offset),
        audio: file.subarray(10 + size),
    };
};

/**
 * Текст кадра: кодировка UTF-16, BOM `FF FE` и чётное тело без нуля между `FF` и `FE`.
 * @param payload Тело текстового кадра
 * @returns Строка без хвостовых NUL или null, если BOM или длина другие
 */
export const readUtf16Frame = (payload: Buffer): string | null => {
    if (payload.length < 3 || (payload.length - 3) % 2 !== 0) {
        return null;
    }
    if (payload[0] !== 0x01 || payload[1] !== 0xff || payload[2] !== 0xfe) {
        return null;
    }
    return payload.subarray(3).toString('utf16le').replace(/\0+$/u, '');
};

/**
 * APIC ID3v2.3 с пустым описанием в Latin-1: MIME, тип `$03`, затем байты картинки как есть.
 * @param payload Тело кадра
 * @returns MIME и картинка или null, если структура другая
 */
export const readApicFrame = (payload: Buffer): { mime: string; bytes: Buffer } | null => {
    if (payload.length < 5 || payload[0] !== 0x00) {
        return null;
    }
    const mimeEnd = payload.indexOf(0, 1);
    if (mimeEnd < 0 || mimeEnd + 2 >= payload.length) {
        return null;
    }
    if (payload[mimeEnd + 1] !== 0x03 || payload[mimeEnd + 2] !== 0x00) {
        return null;
    }
    return {
        mime: payload.toString('latin1', 1, mimeEnd),
        bytes: payload.subarray(mimeEnd + 3),
    };
};
