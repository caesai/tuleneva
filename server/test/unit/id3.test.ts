/**
 * @file ID3v2.3: кириллица, обложка, снятие старого тега, целые кадры MPEG.
 * Раскладка проверяется по байтам файла: флаг unsynchronisation выключен, размер кадра равен телу.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    embedId3v2,
    readId3v2,
    stripLegacyId3,
} from '../../music/id3';
import { readApicFrame, readStoredId3v23, readUtf16Frame } from '../helpers/id3Layout';
import {
    albumTrackZipName,
    asciiArchiveName,
    asciiDownloadName,
    contentDispositionArchive,
    contentDispositionAttachment,
    unicodeArchiveName,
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

    it('заменяет чужой ID3v2 и ID3v1 и сохраняет байты обложки, включая ложный синхр', () => {
        const oldFrame = foreignTextFrame('TIT2', 'Старое');
        const id3v1 = Buffer.concat([Buffer.from('TAG'), Buffer.alloc(125, 0x41)]);
        const source = Buffer.concat([
            foreignHeader(oldFrame.length, 0x80),
            oldFrame,
            mpeg,
            id3v1,
        ]);
        const jpeg = Buffer.from([
            0xff, 0xd8, 0xff, 0xfb, 0x00, 0x11, 0xff, 0xfe, 0x44, 0x55, 0xff, 0x00,
        ]);
        const file = embedId3v2(source, {
            title: 'Ночь',
            artist: 'Анна',
            cover: { mime: 'image/jpeg', bytes: jpeg },
        });
        const parsed = readId3v2(file);
        const stored = readStoredId3v23(file);
        expect(file[5]).toBe(0);
        expect(stored?.flags).toBe(0);
        expect(parsed?.texts.TIT2).toBe('Ночь');
        expect(parsed?.texts.TPE1).toBe('Анна');
        expect(parsed?.texts.TALB).toBeUndefined();
        expect(parsed?.cover).toEqual({ mime: 'image/jpeg', bytes: jpeg });
        expect(readApicFrame(stored?.frames.find((item) => item.id === 'APIC')?.payload ?? Buffer.alloc(0)))
            .toEqual({ mime: 'image/jpeg', bytes: jpeg });
        expect(parsed?.audio.equals(mpeg)).toBe(true);
        expect(stored?.audio.equals(mpeg)).toBe(true);
        const tag = file.subarray(0, file.length - mpeg.length);
        expect(tag.includes(jpeg)).toBe(true);
        expect(tag.includes(Buffer.from('Старое', 'utf16le'))).toBe(false);
        expect(parsed?.audio.includes(Buffer.from('TAG'))).toBe(false);
    });

    it('не ставит unsynchronisation: размер TIT2 для «7000» и «Космос» равен телу', () => {
        const jpeg = Buffer.from([
            0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xfe, 0xff, 0xfb, 0xff, 0x00, 0xd9,
        ]);
        const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00, 0x0d]);
        const file = embedId3v2(mpeg, {
            title: '7000',
            artist: 'Космос',
            album: 'Север',
            trackNumber: '2/10',
            cover: { mime: 'image/jpeg', bytes: jpeg },
        });
        const stored = readStoredId3v23(file);
        expect(stored?.flags).toBe(0);
        expect(stored?.padding.every((byte) => byte === 0)).toBe(true);
        expect(stored?.frames.map((item) => item.id)).toEqual(['TIT2', 'TPE1', 'TALB', 'TRCK', 'APIC']);
        const payloadOf = (id: string): Buffer => (
            stored?.frames.find((item) => item.id === id)?.payload ?? Buffer.alloc(0)
        );
        const title = payloadOf('TIT2');
        expect(title.equals(Buffer.from([
            0x01, 0xff, 0xfe,
            0x37, 0x00, 0x30, 0x00, 0x30, 0x00, 0x30, 0x00,
        ]))).toBe(true);
        expect(title.length).toBe(11);
        expect(readUtf16Frame(title)).toBe('7000');
        expect(readUtf16Frame(payloadOf('TPE1'))).toBe('Космос');
        expect(readUtf16Frame(payloadOf('TALB'))).toBe('Север');
        expect(readUtf16Frame(payloadOf('TRCK'))).toBe('2/10');
        expect(readApicFrame(payloadOf('APIC'))).toEqual({ mime: 'image/jpeg', bytes: jpeg });
        expect(readId3v2(file)?.texts).toEqual({
            TIT2: '7000',
            TPE1: 'Космос',
            TALB: 'Север',
            TRCK: '2/10',
        });
        expect(stored?.audio.equals(mpeg)).toBe(true);

        const withPng = readStoredId3v23(embedId3v2(mpeg, {
            title: 'А',
            artist: 'Б',
            cover: { mime: 'image/png', bytes: png },
        }));
        expect(withPng?.flags).toBe(0);
        expect(readApicFrame(withPng?.frames.find((item) => item.id === 'APIC')?.payload ?? Buffer.alloc(0)))
            .toEqual({ mime: 'image/png', bytes: png });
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

    const decoderOnPath = spawnSync('ffprobe', ['-version'], { stdio: 'ignore' }).status === 0
        && spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;

    it.skipIf(!decoderOnPath)('ffprobe читает название, исполнителя, альбом, номер и обложку', () => {
        const dir = mkdtempSync(join(tmpdir(), 'id3-ffprobe-'));
        try {
            const audioPath = join(dir, 'audio.mp3');
            const jpegPath = join(dir, 'cover.jpg');
            const outPath = join(dir, 'tagged.mp3');
            const encoded = spawnSync('ffmpeg', [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono',
                '-t', '0.05', '-c:a', 'libmp3lame', '-b:a', '64k',
                audioPath,
            ], { encoding: 'utf8' });
            expect(encoded.status === 0 ? '' : encoded.stderr).toBe('');
            const pictured = spawnSync('ffmpeg', [
                '-y', '-hide_banner', '-loglevel', 'error',
                '-f', 'lavfi', '-i', 'color=c=red:s=2x2',
                '-frames:v', '1',
                jpegPath,
            ], { encoding: 'utf8' });
            expect(pictured.status === 0 ? '' : pictured.stderr).toBe('');
            const jpeg = readFileSync(jpegPath);
            const file = embedId3v2(readFileSync(audioPath), {
                title: '7000',
                artist: 'Космос',
                album: 'Север',
                trackNumber: '2/10',
                cover: { mime: 'image/jpeg', bytes: jpeg },
            });
            const stored = readStoredId3v23(file);
            expect(stored?.flags).toBe(0);
            expect(readUtf16Frame(stored?.frames.find((item) => item.id === 'TIT2')?.payload ?? Buffer.alloc(0)))
                .toBe('7000');
            expect(readApicFrame(stored?.frames.find((item) => item.id === 'APIC')?.payload ?? Buffer.alloc(0))?.bytes
                .equals(jpeg)).toBe(true);
            writeFileSync(outPath, file);
            const probe = spawnSync('ffprobe', [
                '-v', 'error',
                '-show_entries',
                'format_tags=title,artist,album,track:stream=codec_name,codec_type:stream_disposition=attached_pic',
                '-of', 'json',
                outPath,
            ], { encoding: 'utf8' });
            expect(probe.status === 0 ? '' : probe.stderr).toBe('');
            expect(probe.stderr).toBe('');
            const report = JSON.parse(probe.stdout) as {
                streams?: Array<{
                    codec_name?: string;
                    codec_type?: string;
                    disposition?: { attached_pic?: number };
                }>;
                format?: { tags?: Record<string, string> };
            };
            expect(report.format?.tags).toEqual({
                title: '7000',
                artist: 'Космос',
                album: 'Север',
                track: '2/10',
            });
            expect(report.streams?.some((stream) => (
                stream.codec_type === 'audio' && stream.codec_name === 'mp3' && stream.disposition?.attached_pic === 0
            ))).toBe(true);
            expect(report.streams?.some((stream) => (
                stream.codec_name === 'mjpeg' && stream.disposition?.attached_pic === 1
            ))).toBe(true);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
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

    it('называет ZIP альбома и дорожки внутри без символов пути', () => {
        const value = contentDispositionArchive('Север');
        expect(value).toBe(
            "attachment; filename=\"sever.zip\"; filename*=UTF-8''%D0%A1%D0%B5%D0%B2%D0%B5%D1%80.zip",
        );
        expect([...value].every((char) => char.charCodeAt(0) <= 0x7f)).toBe(true);
        expect(unicodeArchiveName('Север')).toBe('Север.zip');
        expect(asciiArchiveName('Север')).toBe('sever.zip');
        expect(unicodeArchiveName('A/B "Север"\r\n')).toBe('A B Север.zip');
        expect(albumTrackZipName(1, 'Ночь')).toBe('01 - Ночь.mp3');
        expect(albumTrackZipName(2, 'A/B: День')).toBe('02 - A B День.mp3');
        expect(albumTrackZipName(12, 'Тишина')).toBe('12 - Тишина.mp3');
    });
});
