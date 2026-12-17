/**
 * @file ZIP альбома: заголовки, записи store, 404, очистка временных файлов и событие download.
 */
import { spawnSync } from 'node:child_process';
import http, { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readdir as readDir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import request from 'supertest';
import { MusicStatsResponseSchema } from '../../../shared/contracts/music';
import { albumTrackZipName, contentDispositionArchive } from '../../../shared/musicDownload';
import { RATE_LIMIT_PRESETS } from '../../auth/rateLimit';
import { resetAlbumZipGateForTests } from '../../music/albumDownload';
import { readId3v2 } from '../../music/id3';
import MusicCollection from '../../models/MusicCollection';
import MusicEvent from '../../models/MusicEvent';
import MusicTrack from '../../models/MusicTrack';
import type { ByteRange } from '../../storage/objectStorage';
import { MemoryObjectStorage } from '../../storage/memoryStorage';
import { readStoredZip } from '../helpers/storedZip';
import {
    connectTestDb,
    disconnectTestDb,
    clearTestDb,
    createTestApp,
    seedUser,
    authHeader,
    type AuthUser,
    type TestApp,
} from '../helpers/testApp';

const mpeg = Buffer.concat([
    Buffer.from([0xff, 0xfb, 0x90, 0x64]),
    Buffer.alloc(24, 0x11),
]);

/**
 * Короткий JPEG, который загрузка сохраняет как есть.
 * @param fill Байт-заполнитель
 * @returns Байты
 */
const tinyJpeg = (fill: number): Buffer => {
    const body = Buffer.alloc(24, fill);
    body[0] = 0xff;
    body[1] = 0xd8;
    body[2] = 0xff;
    return body;
};

/**
 * Каталоги сборки архива, которые ещё лежат в temp.
 * @returns Имена
 */
const albumTempDirs = async (): Promise<string[]> => {
    const names = await readDir(tmpdir());
    return names.filter((name) => name.startsWith('tuleneva-album-'));
};

/**
 * Ждёт, пока каталоги сборки совпадут со снимком.
 * Конец ответа иногда приходит на тик раньше, чем `finally` заканчивает `fs.rm`.
 * Если каталог правда остался, проверка падает и показывает его имя.
 * @param expected Снимок `albumTempDirs` до запроса
 */
const expectAlbumTempDirs = async (expected: string[]): Promise<void> => {
    const stepMs = 20;
    const attempts = 50;
    const sorted = (names: string[]): string[] => [...names].sort();
    const wanted = sorted(expected);
    let current = sorted(await albumTempDirs());
    const same = (names: string[]): boolean => (
        names.length === wanted.length && names.every((name, index) => name === wanted[index])
    );
    for (let attempt = 0; attempt < attempts && !same(current); attempt += 1) {
        await new Promise((resolve) => {
            setTimeout(resolve, stepMs);
        });
        current = sorted(await albumTempDirs());
    }
    expect(current).toEqual(wanted);
};

/**
 * Ждёт условие. Нужно, чтобы параллельный запрос застал занятый слот.
 * @param ready Уже можно продолжать
 */
const waitFor = async (ready: () => boolean | Promise<boolean>): Promise<void> => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
        if (await ready()) {
            return;
        }
        await new Promise((resolve) => {
            setTimeout(resolve, 20);
        });
    }
    throw new Error('Условие не наступило.');
};

/**
 * GET архива с бинарным телом. Superagent иначе читает `application/zip` как текст.
 * @param target Приложение теста. Своё у каждого кейса, если хранилище подменено
 * @param url Путь
 * @returns Запрос supertest
 */
const downloadZip = (target: Parameters<typeof request>[0], url: string) => request(target)
    .get(url)
    .buffer(true)
    .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on('end', () => {
            callback(null, Buffer.concat(chunks));
        });
    });

/**
 * Проверяет архив чужим unzip: CRC и метод store.
 * @param body Ответ сервера
 * @returns Имена записей
 */
const pythonZipNames = (body: Buffer): string[] => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tuleneva-zip-check-'));
    const zipPath = path.join(dir, 'album.zip');
    writeFileSync(zipPath, body);
    try {
        const result = spawnSync('python3', ['-c', `
import sys, zipfile
archive = zipfile.ZipFile(sys.argv[1])
bad = archive.testzip()
if bad:
    raise SystemExit('crc ' + bad)
for info in archive.infolist():
    if info.compress_type != zipfile.ZIP_STORED:
        raise SystemExit('compressed ' + info.filename)
print('\\n'.join(archive.namelist()))
`, zipPath], { encoding: 'utf8' });
        expect(result.status, result.stderr || result.error?.message).toBe(0);
        return result.stdout.trim().split('\n').filter(Boolean);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
};

/**
 * Хранилище, которое один раз ждёт, пока тест отпустит чтение.
 * Так второй запрос застаёт занятый слот сборки.
 */
class BlockingStorage extends MemoryObjectStorage {
    /** Первый open уже дошёл до ожидания. */
    entered = false;

    private gate: Promise<void>;

    private openGate: () => void = () => {};

    constructor() {
        super();
        this.gate = new Promise((resolve) => {
            this.openGate = resolve;
        });
    }

    /**
     * Пускает заблокированное чтение дальше.
     */
    release(): void {
        this.openGate();
    }

    /**
     * @param key Ключ
     * @param range Диапазон
     * @returns Объект хранилища
     */
    override async open(key: string, range?: ByteRange) {
        if (!this.entered) {
            this.entered = true;
            await this.gate;
        }
        return super.open(key, range);
    }
}

/**
 * Хранилище, которое по флагу роняет чтение.
 */
class ExplodingStorage extends MemoryObjectStorage {
    /** Бросать на open. */
    explode = false;

    /**
     * @param key Ключ
     * @param range Диапазон
     * @returns Объект или ошибка
     */
    override async open(key: string, range?: ByteRange) {
        if (this.explode) {
            throw new Error('read failed');
        }
        return super.open(key, range);
    }
}

describe('album zip download', () => {
    let app: TestApp;
    let storage: MemoryObjectStorage;

    beforeAll(async () => {
        await connectTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
        resetAlbumZipGateForTests();
        storage = new MemoryObjectStorage();
        app = createTestApp({ objectStorage: storage });
    });

    const upload = (
        user: AuthUser,
        fields: { title: string; credits?: string },
        audio: Buffer = mpeg,
    ) => request(app)
        .post('/api/music/tracks')
        .set(authHeader(user))
        .field('title', fields.title)
        .field('credits', fields.credits ?? 'Анна')
        .attach('audio', audio, 'track.mp3');

    const publishTrack = (user: AuthUser, id: string) => request(app)
        .post(`/api/music/tracks/${id}/publish`)
        .set(authHeader(user));

    /**
     * Альбом «Север»: Ночь со своей обложкой, черновик, День без обложки.
     * @returns Идентификаторы и slug
     */
    const publishNorth = async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const night = await upload(superAdmin, { title: 'Ночь' })
            .attach('cover', tinyJpeg(0x11), { filename: 'night.jpg', contentType: 'image/jpeg' });
        const day = await upload(superAdmin, { title: 'День' });
        const draft = await upload(superAdmin, { title: 'Черновик' });
        expect(night.status).toBe(201);
        const nightId = night.body.track.id as string;
        const dayId = day.body.track.id as string;
        const draftId = draft.body.track.id as string;
        await publishTrack(superAdmin, nightId);
        await publishTrack(superAdmin, dayId);

        const created = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Север' });
        const albumId = created.body.collection.id as string;
        expect((await request(app)
            .put(`/api/music/admin/collections/${albumId}/tracks`)
            .set(authHeader(superAdmin))
            .send({ trackIds: [nightId, draftId, dayId] })).status).toBe(200);
        expect((await request(app)
            .patch(`/api/music/admin/collections/${albumId}`)
            .set(authHeader(superAdmin))
            .attach('cover', tinyJpeg(0x31), { filename: 'album.jpg', contentType: 'image/jpeg' })).status).toBe(200);
        const published = await request(app)
            .post(`/api/music/admin/collections/${albumId}/publish`)
            .set(authHeader(superAdmin));
        expect(published.status).toBe(200);
        return {
            superAdmin,
            albumId,
            slug: published.body.collection.slug as string,
            nightId,
            dayId,
            draftId,
        };
    };

    it('отдаёт ZIP опубликованного альбома с теми же MP3, что одиночное скачивание', async () => {
        const before = await albumTempDirs();
        const {
            superAdmin,
            albumId,
            slug,
            nightId,
            dayId,
            draftId,
        } = await publishNorth();

        const downloaded = await downloadZip(app, `/api/music/collections/${albumId}/download`);
        expect(downloaded.status).toBe(200);
        expect(Buffer.isBuffer(downloaded.body)).toBe(true);
        expect(downloaded.headers['content-type']).toBe('application/zip');
        expect(downloaded.headers['content-length']).toBe(String(downloaded.body.length));
        expect(downloaded.headers['cache-control']).toBe('private, no-store');
        expect(downloaded.headers['x-content-type-options']).toBe('nosniff');
        expect(downloaded.headers['content-disposition']).toBe(contentDispositionArchive('Север'));
        expect([...String(downloaded.headers['content-disposition'])].every((char) => char.charCodeAt(0) <= 0x7f)).toBe(true);

        const entries = readStoredZip(downloaded.body);
        expect(entries.map((entry) => entry.name)).toEqual([
            albumTrackZipName(1, 'Ночь'),
            albumTrackZipName(2, 'День'),
        ]);
        expect(entries.every((entry) => entry.method === 0 && (entry.flags & 0x0800) !== 0)).toBe(true);
        expect(pythonZipNames(downloaded.body)).toEqual(entries.map((entry) => entry.name));
        const afterArchive = await MusicEvent.find({ type: 'download' }).lean();
        expect(afterArchive.map((doc) => doc.trackId).sort()).toEqual([dayId, nightId].sort());
        for (const doc of afterArchive) {
            expect(doc.albumId ?? null).toBeNull();
            expect(doc.playlistId ?? null).toBeNull();
            expect(doc.source ?? null).toBeNull();
            expect(doc.userId ?? null).toBeNull();
            expect(typeof doc.sessionId).toBe('string');
            expect(doc.sessionId.length).toBeGreaterThan(0);
        }

        const nightSolo = await request(app).get(`/api/music/tracks/${nightId}/download`);
        const daySolo = await request(app).get(`/api/music/tracks/${dayId}/download`);
        expect(entries[0]?.data.equals(nightSolo.body)).toBe(true);
        expect(entries[1]?.data.equals(daySolo.body)).toBe(true);
        expect(readId3v2(entries[0]?.data ?? Buffer.alloc(0))?.texts).toMatchObject({
            TIT2: 'Ночь',
            TPE1: 'Анна',
            TALB: 'Север',
            TRCK: '1/2',
        });
        expect(readId3v2(entries[0]?.data ?? Buffer.alloc(0))?.cover?.mime).toBe('image/jpeg');
        expect(readId3v2(entries[1]?.data ?? Buffer.alloc(0))?.texts).toMatchObject({
            TIT2: 'День',
            TPE1: 'Анна',
            TALB: 'Север',
            TRCK: '2/2',
        });
        expect(readId3v2(entries[1]?.data ?? Buffer.alloc(0))?.cover?.bytes.equals(
            readId3v2(entries[0]?.data ?? Buffer.alloc(0))?.cover?.bytes ?? Buffer.alloc(0),
        )).toBe(false);

        const bySlug = await downloadZip(app, `/api/music/collections/${slug}/download`);
        expect(bySlug.status).toBe(200);
        expect(readStoredZip(bySlug.body).map((entry) => entry.name)).toEqual([
            '01 - Ночь.mp3',
            '02 - День.mp3',
        ]);

        const docs = await MusicEvent.find({ type: 'download' }).lean();
        expect(docs.some((doc) => doc.trackId === draftId)).toBe(false);
        const stats = MusicStatsResponseSchema.parse((await request(app)
            .get('/api/music/admin/stats')
            .set(authHeader(superAdmin))).body);
        expect(stats.summary.downloads).toBe(docs.length);
        const downloads = new Map(stats.tracks.map((track) => [track.trackId, track.downloads]));
        expect(downloads.get(nightId)).toBe(docs.filter((doc) => doc.trackId === nightId).length);
        expect(downloads.get(dayId)).toBe(docs.filter((doc) => doc.trackId === dayId).length);
        expect(downloads.has(draftId)).toBe(false);
        await expectAlbumTempDirs(before);
    });

    it('не отдаёт черновик, плейлист и альбом без опубликованных записей', async () => {
        const admin = await seedUser({ role: 'admin' });
        const draftAlbum = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(admin))
            .send({ type: 'album', title: 'Черновик альбома' });
        const draftId = draftAlbum.body.collection.id as string;
        expect((await request(app).get(`/api/music/collections/${draftId}/download`)).status).toBe(404);
        expect((await request(app)
            .get(`/api/music/collections/${draftId}/download`)
            .set(authHeader(admin))).status).toBe(404);
        expect((await request(app).get('/api/music/collections/missing-album/download')).body.message).toBe('Альбом не найден.');

        const empty = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(admin))
            .send({ type: 'album', title: 'Пустой' });
        const emptyId = empty.body.collection.id as string;
        await request(app).post(`/api/music/admin/collections/${emptyId}/publish`).set(authHeader(admin));
        const emptyDownload = await request(app).get(`/api/music/collections/${emptyId}/download`);
        expect(emptyDownload.status).toBe(404);
        expect(emptyDownload.body.message).toBe('В альбоме нет записей для скачивания.');

        const onlyDraft = await upload(admin, { title: 'Ещё черновик' });
        const withDraft = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(admin))
            .send({ type: 'album', title: 'Только черновик' });
        const withDraftId = withDraft.body.collection.id as string;
        await request(app)
            .put(`/api/music/admin/collections/${withDraftId}/tracks`)
            .set(authHeader(admin))
            .send({ trackIds: [onlyDraft.body.track.id] });
        await request(app).post(`/api/music/admin/collections/${withDraftId}/publish`).set(authHeader(admin));
        expect((await request(app).get(`/api/music/collections/${withDraftId}/download`)).status).toBe(404);

        const track = await upload(admin, { title: 'Ночь' });
        await publishTrack(admin, track.body.track.id);
        const playlist = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(admin))
            .send({ type: 'playlist', title: 'Вечер' });
        const playlistId = playlist.body.collection.id as string;
        await request(app)
            .put(`/api/music/admin/collections/${playlistId}/tracks`)
            .set(authHeader(admin))
            .send({ trackIds: [track.body.track.id] });
        await request(app).post(`/api/music/admin/collections/${playlistId}/publish`).set(authHeader(admin));
        expect((await request(app).get(`/api/music/collections/${playlistId}/download`)).status).toBe(404);
        expect(await MusicEvent.countDocuments({ type: 'download' })).toBe(0);
    });

    it('пишет userId участника и после снятия с публикации отвечает 404', async () => {
        const member = await seedUser({ role: 'user' });
        const { superAdmin, albumId, nightId } = await publishNorth();
        const asMember = await downloadZip(app, `/api/music/collections/${albumId}/download`)
            .set(authHeader(member));
        expect(asMember.status).toBe(200);
        const memberEvents = await MusicEvent.find({ type: 'download', trackId: nightId, userId: member._id });
        expect(memberEvents).toHaveLength(1);

        await request(app).post(`/api/music/admin/collections/${albumId}/unpublish`).set(authHeader(superAdmin));
        expect((await request(app)
            .get(`/api/music/collections/${albumId}/download`)
            .set(authHeader(superAdmin))).status).toBe(404);
        expect(await MusicEvent.countDocuments({ type: 'download', trackId: nightId })).toBe(1);
    });

    it('отвечает 404, если у опубликованных записей нет файла, и оставляет одну, если файл есть не у всех', async () => {
        const before = await albumTempDirs();
        const { albumId, nightId, dayId } = await publishNorth();
        const night = await MusicTrack.findById(nightId);
        expect(night?.audioKey).toBeTruthy();
        await storage.delete(night!.audioKey);

        const partial = await downloadZip(app, `/api/music/collections/${albumId}/download`);
        expect(partial.status).toBe(200);
        const entries = readStoredZip(partial.body);
        expect(entries.map((entry) => entry.name)).toEqual([albumTrackZipName(2, 'День')]);
        expect(await MusicEvent.countDocuments({ type: 'download', trackId: dayId })).toBe(1);
        expect(await MusicEvent.countDocuments({ type: 'download', trackId: nightId })).toBe(0);
        const daySolo = await request(app).get(`/api/music/tracks/${dayId}/download`);
        expect(entries[0]?.data.equals(daySolo.body)).toBe(true);

        const day = await MusicTrack.findById(dayId);
        await storage.delete(day!.audioKey);
        const none = await request(app).get(`/api/music/collections/${albumId}/download`);
        expect(none.status).toBe(404);
        expect(none.body.message).toBe('В альбоме нет записей для скачивания.');
        expect(await MusicEvent.countDocuments({ type: 'download', trackId: nightId })).toBe(0);
        await expectAlbumTempDirs(before);
    });

    it('без хранилища отвечает 503 и не пишет событие', async () => {
        const owner = await seedUser({ role: 'super_admin' });
        const track = await MusicTrack.create({
            title: 'Ночь',
            credits: 'Анна',
            status: 'published',
            slug: 'noch',
            audioKey: 'audio.mp3',
            audioBytes: mpeg.length,
            createdBy: owner._id,
            updatedBy: owner._id,
        });
        const album = await MusicCollection.create({
            type: 'album',
            title: 'Север',
            status: 'published',
            slug: 'sever',
            trackIds: [track._id],
            createdBy: owner._id,
            updatedBy: owner._id,
        });
        const bare = createTestApp({ objectStorage: null });
        const downloaded = await request(bare).get(`/api/music/collections/${album._id}/download`);
        expect(downloaded.status).toBe(503);
        expect(await MusicEvent.countDocuments({ type: 'download' })).toBe(0);
    });

    it('ошибка чтения удаляет временные файлы и не пишет download', async () => {
        const exploding = new ExplodingStorage();
        storage = exploding;
        app = createTestApp({ objectStorage: exploding });
        const before = await albumTempDirs();
        const { albumId } = await publishNorth();
        exploding.explode = true;
        const failed = await request(app).get(`/api/music/collections/${albumId}/download`);
        expect(failed.status).toBe(500);
        expect(failed.body.message).toBe('Не удалось собрать архив.');
        expect(await MusicEvent.countDocuments({ type: 'download' })).toBe(0);
        await expectAlbumTempDirs(before);
    });

    it('не собирает второй архив, пока первый ещё читает файлы', async () => {
        const blocking = new BlockingStorage();
        storage = blocking;
        app = createTestApp({ objectStorage: blocking });
        const before = await albumTempDirs();
        const { albumId } = await publishNorth();
        const first = downloadZip(app, `/api/music/collections/${albumId}/download`).then((res) => res);
        try {
            await waitFor(() => blocking.entered);
            const second = await request(app).get(`/api/music/collections/${albumId}/download`);
            expect(second.status).toBe(429);
            expect(second.body.message).toBe('Архив уже собирается. Подождите немного.');
            blocking.release();
            const done = await first;
            expect(done.status).toBe(200);
            await expectAlbumTempDirs(before);
        } finally {
            blocking.release();
            await first;
        }
    });

    it('обрыв клиента удаляет временные файлы и не пишет download', async () => {
        const blocking = new BlockingStorage();
        storage = blocking;
        app = createTestApp({ objectStorage: blocking });
        const before = await albumTempDirs();
        const { albumId } = await publishNorth();
        const server = createServer(app);
        await new Promise<void>((resolve) => {
            server.listen(0, '127.0.0.1', () => resolve());
        });
        try {
            const address = server.address() as AddressInfo;
            const client = http.get(
                `http://127.0.0.1:${address.port}/api/music/collections/${albumId}/download`,
                (res) => {
                    res.resume();
                },
            );
            client.on('error', () => {});
            await waitFor(() => blocking.entered);
            client.destroy();
            await new Promise((resolve) => {
                setTimeout(resolve, 30);
            });
            blocking.release();
            await expectAlbumTempDirs(before);
            expect(await MusicEvent.countDocuments({ type: 'download' })).toBe(0);
        } finally {
            blocking.release();
            await new Promise<void>((resolve) => {
                server.close(() => resolve());
            });
        }
    });

    it('ограничивает частоту архива по IP', async () => {
        const { max, message } = RATE_LIMIT_PRESETS.albumDownload;
        for (let index = 0; index < max; index += 1) {
            const res = await request(app).get('/api/music/collections/missing-album/download');
            expect(res.status, `request ${index + 1}`).toBe(404);
        }
        const denied = await request(app).get('/api/music/collections/missing-album/download');
        expect(denied.status).toBe(429);
        expect(denied.body).toEqual({ message });
    });
});
