/**
 * @file Скачивание MP3: заголовки, ID3v2, прежний поток /audio и событие download.
 */
import { describe, it, beforeAll, afterAll, beforeEach, expect, vi } from 'vitest';
import request from 'supertest';
import { MusicStatsResponseSchema } from '../../../shared/contracts/music';
import { readId3v2, stripLegacyId3 } from '../../music/id3';
import { readApicFrame, readStoredId3v23, readUtf16Frame } from '../helpers/id3Layout';
import MusicEvent from '../../models/MusicEvent';
import { audioObjectKey } from '../../storage/objectKey';
import { MemoryObjectStorage } from '../../storage/memoryStorage';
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
    Buffer.from([0xff, 0xfb, 0x90, 0x64, 0xde, 0xad, 0xbe, 0xef]),
    Buffer.alloc(16, 0x5a),
]);

/**
 * Чужой тег «Старое» и ID3v1 вокруг кадра MPEG.
 * @returns Исходный MP3, который кладётся в хранилище
 */
const taggedSource = (): Buffer => {
    const payload = Buffer.concat([
        Buffer.from([0x01, 0xff, 0xfe]),
        Buffer.from('Старое', 'utf16le'),
    ]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(payload.length, 0);
    const frame = Buffer.concat([
        Buffer.from('TIT2', 'ascii'),
        size,
        Buffer.from([0x00, 0x00]),
        payload,
    ]);
    const header = Buffer.alloc(10);
    header.write('ID3', 0, 'ascii');
    header[3] = 3;
    header[9] = frame.length;
    const id3v1 = Buffer.concat([Buffer.from('TAG'), Buffer.alloc(125, 0x41)]);
    return Buffer.concat([header, frame, mpeg, id3v1]);
};

/**
 * Крошечный JPEG, который загрузка сохраняет как есть.
 * @param fill Байт-заполнитель, чтобы два кадра отличались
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
 * Проверяет ID3v2.3 в ответе download: флаг 0, UTF-16 без дырки в BOM, APIC целиком.
 * @param file Тело ответа
 * @param texts Текстовые кадры в порядке записи
 * @param cover JPEG обложки или null, если кадра нет
 */
const expectDownloadLayout = (
    file: Buffer,
    texts: Record<string, string>,
    cover: Buffer | null,
): void => {
    const stored = readStoredId3v23(file);
    expect(stored?.flags).toBe(0);
    expect(stored?.padding.every((byte) => byte === 0)).toBe(true);
    const frames = stored?.frames ?? [];
    const textIds = Object.keys(texts);
    expect(frames.map((item) => item.id)).toEqual(cover ? [...textIds, 'APIC'] : textIds);
    textIds.forEach((id, index) => {
        expect(readUtf16Frame(frames[index]?.payload ?? Buffer.alloc(0))).toBe(texts[id]);
    });
    if (!cover) {
        return;
    }
    const apic = readApicFrame(frames[frames.length - 1]?.payload ?? Buffer.alloc(0));
    expect(apic?.mime).toBe('image/jpeg');
    expect(apic?.bytes.equals(cover)).toBe(true);
};

describe('music download', () => {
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
        storage = new MemoryObjectStorage();
        app = createTestApp({ objectStorage: storage });
    });

    const upload = (
        user: AuthUser,
        fields: { title?: string; credits?: string } = {},
        audio: Buffer = taggedSource(),
    ) => request(app)
        .post('/api/music/tracks')
        .set(authHeader(user))
        .field('title', fields.title ?? 'Ночь')
        .field('credits', fields.credits ?? 'Анна Петрова')
        .attach('audio', audio, 'night.mp3');

    const publish = (user: AuthUser, id: string) => request(app)
        .post(`/api/music/tracks/${id}/publish`)
        .set(authHeader(user));

    it('отдаёт свежие теги, кириллическое имя и не пишет событие', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const source = taggedSource();
        const cover = tinyJpeg(0x21);
        const created = await upload(superAdmin, {
            title: 'Ночь',
            credits: 'Анна Петрова',
        }).attach('cover', cover, { filename: 'cover.jpg', contentType: 'image/jpeg' });
        expect(created.status).toBe(201);
        const id = created.body.track.id as string;
        expect((await request(app).get(`/api/music/tracks/${id}/download`)).status).toBe(404);
        expect(await MusicEvent.countDocuments()).toBe(0);

        await publish(superAdmin, id);
        const storedCover = await request(app).get(`/api/music/tracks/${id}/cover`);
        expect(storedCover.status).toBe(200);

        const downloaded = await request(app)
            .get(`/api/music/tracks/${id}/download`)
            .set('Range', 'bytes=0-3');
        expect(downloaded.status).toBe(200);
        expect(downloaded.headers['content-type']).toMatch(/audio\/mpeg/);
        expect(downloaded.headers['content-range']).toBeUndefined();
        expect(downloaded.headers['cache-control']).toBe('private, no-store');
        expect(downloaded.headers['x-content-type-options']).toBe('nosniff');
        const disposition = String(downloaded.headers['content-disposition']);
        expect(disposition).toBe(
            "attachment; filename=\"noch.mp3\"; filename*=UTF-8''%D0%9D%D0%BE%D1%87%D1%8C.mp3",
        );
        expect([...disposition].every((char) => char.charCodeAt(0) <= 0x7f)).toBe(true);

        const parsed = readId3v2(downloaded.body);
        expect(parsed?.texts).toMatchObject({
            TIT2: 'Ночь',
            TPE1: 'Анна Петрова',
        });
        expect(parsed?.texts.TALB).toBeUndefined();
        expect(parsed?.cover?.mime).toBe('image/jpeg');
        expect(parsed?.cover?.bytes.equals(storedCover.body)).toBe(true);
        expectDownloadLayout(downloaded.body, {
            TIT2: 'Ночь',
            TPE1: 'Анна Петрова',
        }, storedCover.body);
        expect(parsed?.audio.equals(mpeg)).toBe(true);
        expect(parsed?.audio.equals(stripLegacyId3(source))).toBe(true);
        expect(await MusicEvent.countDocuments({ type: 'download', trackId: id })).toBe(1);

        const streamed = await request(app).get(`/api/music/tracks/${id}/audio`);
        expect(streamed.status).toBe(200);
        expect(streamed.body.equals(source)).toBe(true);
        expect(streamed.body.equals(downloaded.body)).toBe(false);
        expect(streamed.body.includes(Buffer.from('Старое', 'utf16le'))).toBe(true);
        expect(parsed?.texts.TIT2).not.toBe('Старое');
        expect(await MusicEvent.countDocuments({ type: 'download', trackId: id })).toBe(1);
    });

    it('после правки названия и обложки отдаёт новые теги, а поток — прежний MP3', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const source = taggedSource();
        const created = await upload(superAdmin).attach('cover', tinyJpeg(0x11), {
            filename: 'a.jpg',
            contentType: 'image/jpeg',
        });
        const id = created.body.track.id as string;
        await publish(superAdmin, id);
        const firstCover = (await request(app).get(`/api/music/tracks/${id}/cover`)).body as Buffer;

        const renamed = await request(app)
            .patch(`/api/music/tracks/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Рассвет')
            .field('credits', 'Мария')
            .attach('cover', tinyJpeg(0x44), { filename: 'b.jpg', contentType: 'image/jpeg' });
        expect(renamed.status).toBe(200);

        const downloaded = await request(app).get(`/api/music/tracks/${id}/download`);
        expect(downloaded.status).toBe(200);
        const disposition = String(downloaded.headers['content-disposition']);
        expect(disposition).toContain('filename="rassvet.mp3"');
        expect(disposition).toContain("filename*=UTF-8''");
        expect(disposition).toContain(encodeURIComponent('Рассвет.mp3').replace(/['()*]/g, (char) => (
            `%${char.charCodeAt(0).toString(16).toUpperCase()}`
        )));
        const parsed = readId3v2(downloaded.body);
        expect(parsed?.texts.TIT2).toBe('Рассвет');
        expect(parsed?.texts.TPE1).toBe('Мария');
        const nextCover = (await request(app).get(`/api/music/tracks/${id}/cover`)).body as Buffer;
        expect(parsed?.cover?.bytes.equals(nextCover)).toBe(true);
        expect(parsed?.cover?.bytes.equals(firstCover)).toBe(false);
        expect(parsed?.audio.equals(mpeg)).toBe(true);

        const streamed = await request(app).get(`/api/music/tracks/${id}/audio`);
        expect(streamed.body.equals(source)).toBe(true);
        expect(await MusicEvent.countDocuments({ type: 'download', trackId: id })).toBe(1);
    });

    it('без обложки всё равно отдаёт название и исполнителя', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const created = await upload(superAdmin, { title: 'Тишина', credits: 'Студия' }, mpeg);
        const id = created.body.track.id as string;
        await publish(superAdmin, id);
        const downloaded = await request(app).get(`/api/music/tracks/${id}/download`);
        expect(downloaded.status).toBe(200);
        const parsed = readId3v2(downloaded.body);
        expect(parsed?.texts).toMatchObject({ TIT2: 'Тишина', TPE1: 'Студия' });
        expect(parsed?.cover).toBeNull();
        expectDownloadLayout(downloaded.body, { TIT2: 'Тишина', TPE1: 'Студия' }, null);
        expect(parsed?.audio.equals(mpeg)).toBe(true);
    });

    it('пишет альбом и номер и берёт обложку альбома, а у плейлиста — его кадр', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const night = await upload(superAdmin, { title: 'Ночь', credits: 'Анна' }, mpeg);
        const draft = await upload(superAdmin, { title: 'Черновик', credits: 'Анна' }, mpeg);
        const day = await upload(superAdmin, { title: 'День', credits: 'Анна' }, mpeg);
        const nightId = night.body.track.id as string;
        const draftId = draft.body.track.id as string;
        const dayId = day.body.track.id as string;
        await publish(superAdmin, nightId);
        await publish(superAdmin, dayId);

        const album = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Север' });
        const playlist = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'playlist', title: 'Вечер' });
        const albumId = album.body.collection.id as string;
        const playlistId = playlist.body.collection.id as string;
        expect((await request(app)
            .put(`/api/music/admin/collections/${albumId}/tracks`)
            .set(authHeader(superAdmin))
            .send({ trackIds: [nightId, draftId, dayId] })).status).toBe(200);
        expect((await request(app)
            .put(`/api/music/admin/collections/${playlistId}/tracks`)
            .set(authHeader(superAdmin))
            .send({ trackIds: [dayId] })).status).toBe(200);
        expect((await request(app)
            .patch(`/api/music/admin/collections/${albumId}`)
            .set(authHeader(superAdmin))
            .attach('cover', tinyJpeg(0x31), { filename: 'album.jpg', contentType: 'image/jpeg' })).status).toBe(200);
        expect((await request(app)
            .patch(`/api/music/admin/collections/${playlistId}`)
            .set(authHeader(superAdmin))
            .attach('cover', tinyJpeg(0x32), { filename: 'list.jpg', contentType: 'image/jpeg' })).status).toBe(200);
        await request(app).post(`/api/music/admin/collections/${albumId}/publish`).set(authHeader(superAdmin));
        await request(app).post(`/api/music/admin/collections/${playlistId}/publish`).set(authHeader(superAdmin));

        const albumCover = (await request(app).get(`/api/music/collections/${albumId}/cover`)).body as Buffer;
        const playlistCover = (await request(app).get(`/api/music/collections/${playlistId}/cover`)).body as Buffer;
        expect(albumCover.equals(playlistCover)).toBe(false);

        const albumDownload = await request(app).get(`/api/music/tracks/${dayId}/download`);
        expect(albumDownload.headers['content-type']).toMatch(/audio\/mpeg/);
        expect(albumDownload.headers['cache-control']).toBe('private, no-store');
        expect(String(albumDownload.headers['content-disposition'])).toContain('filename="den.mp3"');
        const fromAlbum = readId3v2(albumDownload.body);
        expect(fromAlbum?.texts).toMatchObject({
            TIT2: 'День',
            TPE1: 'Анна',
            TALB: 'Север',
            TRCK: '2/2',
        });
        expect(fromAlbum?.cover?.bytes.equals(albumCover)).toBe(true);
        expectDownloadLayout(albumDownload.body, {
            TIT2: 'День',
            TPE1: 'Анна',
            TALB: 'Север',
            TRCK: '2/2',
        }, albumCover);

        const fromPlaylist = readId3v2((await request(app)
            .get(`/api/music/tracks/${dayId}/download?from=${playlistId}`)).body);
        expect(fromPlaylist?.texts.TALB).toBe('Север');
        expect(fromPlaylist?.texts.TRCK).toBe('2/2');
        expect(fromPlaylist?.cover?.bytes.equals(playlistCover)).toBe(true);

        const stranger = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'playlist', title: 'Чужой' });
        const strangerId = stranger.body.collection.id as string;
        await request(app)
            .patch(`/api/music/admin/collections/${strangerId}`)
            .set(authHeader(superAdmin))
            .attach('cover', tinyJpeg(0x33), { filename: 'x.jpg', contentType: 'image/jpeg' });
        await request(app)
            .post(`/api/music/admin/collections/${strangerId}/publish`)
            .set(authHeader(superAdmin));
        const ignored = readId3v2((await request(app)
            .get(`/api/music/tracks/${dayId}/download?from=${strangerId}`)).body);
        expect(ignored?.cover?.bytes.equals(albumCover)).toBe(true);

        const draftFile = readId3v2((await request(app)
            .get(`/api/music/tracks/${draftId}/download`)
            .set(authHeader(superAdmin))).body);
        expect((await request(app).get(`/api/music/tracks/${draftId}/download`)).status).toBe(404);
        expect(draftFile?.texts).toMatchObject({
            TIT2: 'Черновик',
            TALB: 'Север',
            TRCK: '2/3',
        });
    });

    it('не показывает гостю черновик альбома и отвечает 503 без хранилища', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const created = await upload(superAdmin, { title: 'Ночь', credits: 'Анна' }, mpeg);
        const id = created.body.track.id as string;
        await publish(superAdmin, id);
        const album = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Секрет' });
        const albumId = album.body.collection.id as string;
        await request(app)
            .put(`/api/music/admin/collections/${albumId}/tracks`)
            .set(authHeader(superAdmin))
            .send({ trackIds: [id] });
        await request(app)
            .patch(`/api/music/admin/collections/${albumId}`)
            .set(authHeader(superAdmin))
            .attach('cover', tinyJpeg(0x55), { filename: 'secret.jpg', contentType: 'image/jpeg' });

        const guest = readId3v2((await request(app).get(`/api/music/tracks/${id}/download`)).body);
        expect(guest?.texts.TIT2).toBe('Ночь');
        expect(guest?.texts.TALB).toBeUndefined();
        expect(guest?.cover).toBeNull();

        const member = await seedUser({ role: 'user' });
        const roleGuest = await seedUser({ role: 'guest' });
        const admin = await seedUser({ role: 'admin' });
        const memberFile = readId3v2((await request(app)
            .get(`/api/music/tracks/${id}/download`)
            .set(authHeader(member))).body);
        const roleGuestFile = readId3v2((await request(app)
            .get(`/api/music/tracks/${id}/download`)
            .set(authHeader(roleGuest))).body);
        expect(memberFile?.texts.TALB).toBeUndefined();
        expect(roleGuestFile?.texts.TALB).toBeUndefined();
        expect((await request(app)
            .get(`/api/music/collections/${albumId}`)
            .set(authHeader(member))).status).toBe(404);
        expect((await request(app)
            .get(`/api/music/collections/${albumId}`)
            .set(authHeader(roleGuest))).status).toBe(404);

        const adminFile = readId3v2((await request(app)
            .get(`/api/music/tracks/${id}/download`)
            .set(authHeader(admin))).body);
        expect(adminFile?.texts.TALB).toBe('Секрет');

        const owner = readId3v2((await request(app)
            .get(`/api/music/tracks/${id}/download`)
            .set(authHeader(superAdmin))).body);
        const secretCover = (await request(app)
            .get(`/api/music/collections/${albumId}/cover`)
            .set(authHeader(superAdmin))).body as Buffer;
        expect(owner?.texts.TALB).toBe('Секрет');
        expect(owner?.texts.TRCK).toBe('1/1');
        expect(owner?.cover?.bytes.equals(secretCover)).toBe(true);

        const bare = createTestApp();
        const before = await MusicEvent.countDocuments({ type: 'download', trackId: id });
        expect(before).toBe(5);
        const unavailable = await request(bare).get(`/api/music/tracks/${id}/download`);
        expect(unavailable.status).toBe(503);
        expect(await MusicEvent.countDocuments({ type: 'download', trackId: id })).toBe(before);
    });

    it('пишет скачивание опубликованной записи и не считает черновик, 404 и сбой', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const member = await seedUser({ role: 'user', first_name: 'Anya' });
        const night = await upload(superAdmin, { title: 'Ночь', credits: 'Анна' }, mpeg);
        const dawn = await upload(superAdmin, { title: 'Рассвет', credits: 'Анна' }, mpeg);
        const draft = await upload(superAdmin, { title: 'Черновик', credits: 'Анна' }, mpeg);
        const broken = await upload(superAdmin, { title: 'Пусто', credits: 'Анна' }, mpeg);
        const nightId = night.body.track.id as string;
        const dawnId = dawn.body.track.id as string;
        const draftId = draft.body.track.id as string;
        const brokenId = broken.body.track.id as string;
        await publish(superAdmin, nightId);
        await publish(superAdmin, dawnId);
        await publish(superAdmin, brokenId);
        await storage.delete(audioObjectKey(brokenId));

        expect((await request(app).get('/api/music/tracks/aaaaaaaaaaaaaaaaaaaaaaaa/download')).status).toBe(404);
        expect((await request(app).get(`/api/music/tracks/${brokenId}/download`)).status).toBe(404);
        expect((await request(app).get(`/api/music/tracks/${draftId}/download`)).status).toBe(404);
        const guest = await seedUser({ role: 'guest' });
        expect((await request(app)
            .get(`/api/music/tracks/${draftId}/download`)
            .set(authHeader(member))).status).toBe(404);
        expect((await request(app)
            .get(`/api/music/tracks/${draftId}/download`)
            .set(authHeader(guest))).status).toBe(404);
        const draftFile = await request(app)
            .get(`/api/music/tracks/${draftId}/download`)
            .set(authHeader(superAdmin));
        expect(draftFile.status).toBe(200);
        const admin = await seedUser({ role: 'admin' });
        expect((await request(app)
            .get(`/api/music/tracks/${draftId}/download`)
            .set(authHeader(admin))).status).toBe(200);
        expect(await MusicEvent.countDocuments()).toBe(0);

        const anon = await request(app).get(`/api/music/tracks/${nightId}/download`);
        const signed = await request(app)
            .get(`/api/music/tracks/${nightId}/download`)
            .set(authHeader(member));
        const other = await request(app).get(`/api/music/tracks/${dawnId}/download`);
        expect(anon.status).toBe(200);
        expect(signed.status).toBe(200);
        expect(other.status).toBe(200);

        const docs = await MusicEvent.find({ type: 'download' }).sort({ createdAt: 1 }).lean();
        expect(docs).toHaveLength(3);
        expect(docs.filter((doc) => doc.trackId === nightId)).toHaveLength(2);
        expect(docs.filter((doc) => doc.trackId === dawnId)).toHaveLength(1);
        const signedDoc = docs.find((doc) => doc.userId != null);
        expect(signedDoc?.trackId).toBe(nightId);
        expect(signedDoc?.userId?.toString()).toBe(String(member._id));
        expect(docs.filter((doc) => doc.userId == null)).toHaveLength(2);
        expect(new Set(docs.map((doc) => doc.sessionId)).size).toBe(3);
        for (const doc of docs) {
            expect(doc.albumId).toBeNull();
            expect(doc.playlistId).toBeNull();
            expect(doc.source).toBeNull();
            expect(doc.sessionId).toMatch(
                /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
            );
            expect(doc).not.toHaveProperty('ip');
            expect(JSON.stringify(doc)).not.toMatch(/127\.0\.0\.1|::ffff/);
        }

        const oldAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
        await MusicEvent.collection.insertOne({
            type: 'download',
            trackId: nightId,
            albumId: null,
            playlistId: null,
            source: null,
            sessionId: '55555555-5555-4555-8555-555555555555',
            userId: null,
            createdAt: oldAt,
            updatedAt: oldAt,
        });

        const stats = await request(app)
            .get('/api/music/admin/stats')
            .set(authHeader(superAdmin));
        expect(stats.status).toBe(200);
        const body = MusicStatsResponseSchema.parse(stats.body);
        expect(body.period.kind).toBe('7d');
        expect(body.summary.downloads).toBe(3);
        expect(body.summary.plays).toBe(0);
        expect(body.summary.completes).toBe(0);
        expect(body.summary.shares).toBe(0);
        expect(body.tracks.find((row) => row.trackId === nightId)).toMatchObject({
            plays: 0,
            completes: 0,
            downloads: 2,
            shares: 0,
            published: true,
        });
        expect(body.tracks.find((row) => row.trackId === dawnId)).toMatchObject({
            downloads: 1,
            plays: 0,
        });
        expect(body.tracks.find((row) => row.trackId === draftId)).toBeUndefined();
        expect(body.tracks.find((row) => row.trackId === brokenId)).toBeUndefined();
        expect(body).not.toHaveProperty('albums');
        expect(body).not.toHaveProperty('playlists');
        expect(JSON.stringify(body)).not.toContain(docs[0]?.sessionId);

        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const failed = vi.spyOn(MusicEvent, 'create').mockRejectedValueOnce(new Error('mongo down'));
        try {
            const still = await request(app).get(`/api/music/tracks/${dawnId}/download`);
            expect(still.status).toBe(200);
            expect(still.headers['content-type']).toMatch(/audio\/mpeg/);
            expect(await MusicEvent.countDocuments({ type: 'download', trackId: dawnId })).toBe(1);
            expect(errorLog).toHaveBeenCalled();
        } finally {
            failed.mockRestore();
            errorLog.mockRestore();
        }
    });
});
