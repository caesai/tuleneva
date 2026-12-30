/**
 * @file ZIP store: метод 0, UTF-8 имена, одинаковые байты у сборки в памяти и с диска.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildStoredZip, pipeStoredZip, storedZipByteLength } from '../../music/zipStore';
import { readStoredZip } from '../helpers/storedZip';

describe('stored zip', () => {
    it('кладёт файлы без сжатия и читает кириллическое имя', () => {
        const night = Buffer.from('night-mp3');
        const day = Buffer.from('day-mp3');
        const now = new Date(2026, 5, 1, 12, 0, 0);
        const zip = buildStoredZip([
            { name: '01 - Ночь.mp3', data: night },
            { name: '02 - День.mp3', data: day },
        ], now);
        expect(zip.length).toBe(storedZipByteLength([
            { name: '01 - Ночь.mp3', bytes: night.length },
            { name: '02 - День.mp3', bytes: day.length },
        ]));
        const files = readStoredZip(zip);
        expect(files.map((file) => file.name)).toEqual(['01 - Ночь.mp3', '02 - День.mp3']);
        expect(files.every((file) => file.method === 0)).toBe(true);
        expect(files.every((file) => (file.flags & 0x0800) !== 0)).toBe(true);
        expect(files[0]?.data.equals(night)).toBe(true);
        expect(files[1]?.data.equals(day)).toBe(true);
        expect(files[0]?.crc).toBe(crc32(night) >>> 0);
        expect(files[1]?.crc).toBe(crc32(day) >>> 0);
    });

    it('заменяет слеши в имени и пишет с диска те же байты', async () => {
        const now = new Date(2026, 5, 1, 12, 0, 0);
        const data = Buffer.from('audio');
        const built = buildStoredZip([{ name: 'a/b.mp3', data }], now);
        expect(readStoredZip(built)[0]?.name).toBe('a b.mp3');

        const dir = await mkdtemp(path.join(tmpdir(), 'tuleneva-zip-'));
        try {
            const sourcePath = path.join(dir, 'track.mp3');
            await writeFile(sourcePath, data);
            const chunks: Buffer[] = [];
            const written = await pipeStoredZip(
                [{ name: 'a/b.mp3', sourcePath }],
                async (chunk) => {
                    chunks.push(chunk);
                },
                () => false,
                now,
            );
            const zipped = Buffer.concat(chunks);
            expect(written).toBe(zipped.length);
            expect(zipped.equals(built)).toBe(true);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });

    it('обрывает запись, если клиент уже ушёл', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'tuleneva-zip-'));
        try {
            const sourcePath = path.join(dir, 'track.mp3');
            await writeFile(sourcePath, Buffer.from('audio'));
            await expect(pipeStoredZip(
                [{ name: '01 - Ночь.mp3', sourcePath }],
                async () => {},
                () => true,
            )).rejects.toThrow('ALBUM_ZIP_ABORTED');
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});
