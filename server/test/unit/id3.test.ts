/**
 * @file ID3v2.3: кириллица, обложка, снятие старого тега, целые кадры MPEG.
 */
import { describe, expect, it } from 'vitest';
import {
    embedId3v2,
    readId3v2,
    stripLegacyId3,
} from '../../music/id3';
import {
    asciiDownloadName,
    contentDispositionAttachment,
    unicodeDownloadName,
} from '../../../shared/musicDownload';

/**
 * Короткий текстовый кадр ID3v2.3, как у чужого теггера.
 * @param id Четыре буквы
 * @param text Строка
 * @returns Кадр
 */
const foreignTextFrame = (id: string, text: string): Buffer => {
    const payload = Buffer.concat([
        Buffer.from([0x01, 0xff, 0xfe]),
        Buffer.from(text, 'utf16le'),
    ]);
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
 * Заголовок ID3v2.3 указанного размера тела.
 * @param size Длина тела
 * @param flags Байт флагов
 * @param version Старшая версия
 * @returns 10 байт
 */
const foreignHeader = (size: number, flags = 0, version = 3): Buffer => {
    const header = Buffer.alloc(10);
    header.write('ID3', 0, 'ascii');
    header[3] = version;
    header[4] = 0;
    header[5] = flags;
    header[6] = (size >> 21) & 0x7f;
    header[7] = (size >> 14) & 0x7f;
    header[8] = (size >> 7) & 0x7f;
    header[9] = size & 0x7f;
    return header;
};

const mpeg = Buffer.from([0xff, 0xfb, 0x90, 0x64, 0xde, 0xad, 0xbe, 0xef]);

describe('embedId3v2', () => {
    it('пишет кириллицу и не трогает кадр MPEG', () => {
        const file = embedId3v2(mpeg, {
            title: 'Ночь — Ёлка',
            artist: 'Анна Петрова',
            album: 'Север',
            trackNumber: '2/10',
        });
        const parsed = readId3v2(file);
        expect(file.subarray(0, 3).toString('ascii')).toBe('ID3');
        expect(file[3]).toBe(3);
        expect(parsed).toMatchObject({
            version: 3,
            texts: {
                TIT2: 'Ночь — Ёлка',
                TPE1: 'Анна Петрова',
                TALB: 'Север',
                TRCK: '2/10',
            },
            cover: null,
        });
        expect(parsed?.audio.equals(mpeg)).toBe(true);
        expect(file.includes(Buffer.from('Ночь — Ёлка', 'utf16le'))).toBe(true);
    });

    it('заменяет чужой ID3v2 и ID3v1, ложный синхр в обложке не остаётся в теге', () => {
        const oldFrame = foreignTextFrame('TIT2', 'Старое');
        const id3v1 = Buffer.concat([Buffer.from('TAG'), Buffer.alloc(125, 0x41)]);
        const source = Buffer.concat([
            foreignHeader(oldFrame.length),
            oldFrame,
            mpeg,
            id3v1,
        ]);
        const jpeg = Buffer.from([
            0xff, 0xd8, 0xff, 0xfb, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77,
        ]);
        const file = embedId3v2(source, {
            title: 'Ночь',
            artist: 'Анна',
            cover: { mime: 'image/jpeg', bytes: jpeg },
        });
        const parsed = readId3v2(file);
        expect(parsed?.texts.TIT2).toBe('Ночь');
        expect(parsed?.texts.TPE1).toBe('Анна');
        expect(parsed?.texts.TALB).toBeUndefined();
        expect(parsed?.cover).toEqual({ mime: 'image/jpeg', bytes: jpeg });
        expect(parsed?.audio.equals(mpeg)).toBe(true);
        const tag = file.subarray(0, file.length - mpeg.length);
        expect(tag.includes(Buffer.from([0xff, 0xfb]))).toBe(false);
        expect(file[5] & 0x80).toBe(0x80);
        expect(tag.includes(Buffer.from('Старое', 'utf16le'))).toBe(false);
        expect(parsed?.audio.includes(Buffer.from('TAG'))).toBe(false);
    });

    it('не принимает битый заголовок ID3 за тег и не съедает звук', () => {
        const fake = Buffer.concat([
            Buffer.from('ID3'),
            Buffer.from([0x01, 0x01, 0x00, 0x80, 0x00, 0x00, 0x01]),
            mpeg,
        ]);
        expect(stripLegacyId3(fake).equals(fake)).toBe(true);
        const parsed = readId3v2(embedId3v2(fake, { title: 'A', artist: 'B' }));
        expect(parsed?.audio.equals(fake)).toBe(true);
    });

    it('снимает футер ID3v2.4', () => {
        const footer = Buffer.alloc(10, 0x22);
        const source = Buffer.concat([foreignHeader(0, 0x10, 4), footer, mpeg]);
        expect(stripLegacyId3(source).equals(mpeg)).toBe(true);
    });
});

describe('contentDispositionAttachment', () => {
    it('отдаёт ASCII fallback и filename* с кириллицей', () => {
        const value = contentDispositionAttachment('Ночь');
        expect(value).toBe(
            "attachment; filename=\"noch.mp3\"; filename*=UTF-8''%D0%9D%D0%BE%D1%87%D1%8C.mp3",
        );
        expect([...value].every((char) => char.charCodeAt(0) <= 0x7f)).toBe(true);
        expect(unicodeDownloadName('Ночь')).toBe('Ночь.mp3');
        expect(asciiDownloadName('Ночь')).toBe('noch.mp3');
    });

    it('оставляет латинское имя и убирает символы пути и перевод строки', () => {
        expect(contentDispositionAttachment('Night Session')).toBe(
            "attachment; filename=\"Night Session.mp3\"; filename*=UTF-8''Night%20Session.mp3",
        );
        const hostile = contentDispositionAttachment('A/B "Ночь"\r\nX: y');
        expect(hostile.includes('\r')).toBe(false);
        expect(hostile.includes('\n')).toBe(false);
        expect(unicodeDownloadName('A/B "Ночь"\r\nX: y')).toBe('A B Ночь X y.mp3');
        expect(asciiDownloadName('A/B "Ночь"')).toBe('a-b-noch.mp3');
    });
});
