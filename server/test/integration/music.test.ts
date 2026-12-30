/**
 * @file Гости видят только опубликованное. Пишут admin и super_admin.
 */
import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { forgetCoverThumb } from '../../music/coverImage';
import { noisyJpeg } from '../helpers/largeCover';
import { PublicMusicListSchema, PublicMusicTrackSchema } from '../../../shared/contracts/music';
import MusicEvent from '../../models/MusicEvent';
import MusicTrack from '../../models/MusicTrack';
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

const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(32, 1)]);

/**
 * Читает объект теста целиком.
 * @param storage Память
 * @param key Ключ
 * @returns Байты
 */
const readObject = async (
    storage: { open: (key: string) => Promise<{ stream: AsyncIterable<Buffer | Uint8Array> } | null> },
    key: string,
): Promise<Buffer> => {
    const opened = await storage.open(key);
    if (!opened) {
        throw new Error(`нет объекта ${key}`);
    }
    const chunks: Buffer[] = [];
    for await (const chunk of opened.stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
};

describe('music API', () => {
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

    const upload = (user: AuthUser, fields: { title?: string; credits?: string } = {}) => request(app)
        .post('/api/music/tracks')
        .set(authHeader(user))
        .field('title', fields.title ?? 'Ночь')
        .field('credits', fields.credits ?? 'Север')
        .field('description', 'Тихий дубль')
        .attach('audio', mp3, 'night.mp3');

    it('прячет черновик от гостя и участника и отдаёт его админу', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Ada' });
        const guest = await seedUser({ role: 'guest', first_name: 'Gosha' });
        const member = await seedUser({ role: 'user', first_name: 'Anya' });

        expect((await upload(guest)).status).toBe(403);
        expect((await upload(member)).status).toBe(403);
        expect((await request(app).post('/api/music/tracks')).status).toBe(401);

        const created = await upload(admin);
        expect(created.status).toBe(201);
        expect(created.body.track.status).toBe('draft');
        const id = created.body.track.id as string;

        const hiddenList = await request(app).get('/api/music/tracks');
        expect(hiddenList.status).toBe(200);
        expect(PublicMusicListSchema.parse(hiddenList.body).tracks).toEqual([]);

        expect((await request(app).get(`/api/music/tracks/${id}`)).status).toBe(404);
        expect((await request(app).get(`/api/music/tracks/${id}/audio`)).status).toBe(404);
        expect((await request(app).get(`/api/music/tracks/${id}`).set(authHeader(guest))).status).toBe(404);
        expect((await request(app).get(`/api/music/tracks/${id}`).set(authHeader(member))).status).toBe(404);
        expect((await request(app).get(`/api/music/tracks/${id}/audio`).set(authHeader(member))).status).toBe(404);
        expect((await request(app).get('/api/music/admin/tracks').set(authHeader(member))).status).toBe(403);
        expect((await request(app).get('/api/music/admin/tracks').set(authHeader(guest))).status).toBe(403);

        const adminList = await request(app).get('/api/music/admin/tracks').set(authHeader(admin));
        expect(adminList.status).toBe(200);
        expect(adminList.body.tracks).toHaveLength(1);

        const adminAudio = await request(app)
            .get(`/api/music/tracks/${id}/audio`)
            .set(authHeader(admin));
        expect(adminAudio.status).toBe(200);

        const ownerView = await request(app)
            .get(`/api/music/tracks/${id}`)
            .set(authHeader(admin));
        expect(ownerView.status).toBe(200);
        expect(ownerView.body.track.status).toBe('draft');
        expect(ownerView.body.track.audioKey).toBeUndefined();

        const published = await request(app)
            .post(`/api/music/tracks/${id}/publish`)
            .set(authHeader(admin));
        expect(published.status).toBe(200);

        const list = await request(app).get('/api/music/tracks');
        const parsed = PublicMusicListSchema.parse(list.body);
        expect(parsed.tracks).toHaveLength(1);
        expect(PublicMusicTrackSchema.parse(parsed.tracks[0]).title).toBe('Ночь');
        expect(parsed.tracks[0]).not.toHaveProperty('status');

        const audio = await request(app)
            .get(`/api/music/tracks/${id}/audio`)
            .set('Range', 'bytes=0-3');
        expect(audio.status).toBe(206);
        expect(audio.headers['content-type']).toMatch(/audio\/mpeg/);
        expect(audio.headers['content-range']).toMatch(/^bytes 0-3\//);
        expect(audio.body.subarray(0, 3).toString()).toBe('ID3');

        const unpublished = await request(app)
            .post(`/api/music/tracks/${id}/unpublish`)
            .set(authHeader(member));
        expect(unpublished.status).toBe(403);
        expect((await request(app)
            .post(`/api/music/tracks/${id}/unpublish`)
            .set(authHeader(guest))).status).toBe(403);

        await request(app)
            .post(`/api/music/tracks/${id}/unpublish`)
            .set(authHeader(admin));
        expect((await request(app).get('/api/music/tracks')).body.tracks).toEqual([]);
    });

    it('отклоняет HEIC и обложку больше 2 МБ с понятным текстом', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const heic = Buffer.from('not-a-jpeg-heic-photo!!');
        const heicRes = await upload(superAdmin).attach('cover', heic, { filename: 'IMG.HEIC', contentType: 'image/heic' });
        expect(heicRes.status).toBe(400);
        expect(heicRes.body.message).toMatch(/JPEG, PNG или WebP/);

        const huge = Buffer.alloc(2 * 1024 * 1024 + 8);
        huge[0] = 0xff;
        huge[1] = 0xd8;
        huge[2] = 0xff;
        const hugeRes = await upload(superAdmin).attach('cover', huge, { filename: 'photo.jpg', contentType: 'image/jpeg' });
        expect(hugeRes.status).toBe(400);
        expect(hugeRes.body.message).toMatch(/больше 2 МБ/);

        const jpeg = Buffer.alloc(32);
        jpeg[0] = 0xff;
        jpeg[1] = 0xd8;
        jpeg[2] = 0xff;
        const ok = await upload(superAdmin).attach('cover', jpeg, { filename: 'photo.jpg', contentType: '' });
        expect(ok.status).toBe(201);
        expect(ok.body.track.hasCover).toBe(true);
    });

    it('отклоняет не-MP3', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const res = await request(app)
            .post('/api/music/tracks')
            .set(authHeader(superAdmin))
            .field('title', 'Шум')
            .field('credits', 'Студия')
            .attach('audio', Buffer.from('this is not audio!!!!'), 'note.txt');
        expect(res.status).toBe(400);
    });

    it('поднимает версию при замене файла и оставляет id', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const jpeg = Buffer.alloc(32);
        jpeg[0] = 0xff;
        jpeg[1] = 0xd8;
        jpeg[2] = 0xff;
        const created = await upload(superAdmin).attach('cover', jpeg, {
            filename: 'a.jpg',
            contentType: 'image/jpeg',
        });
        expect(created.status).toBe(201);
        const id = created.body.track.id as string;
        expect(created.body.track.audioVersion).toBe(1);
        expect(created.body.track.coverVersion).toBe(1);

        const renamed = await request(app)
            .patch(`/api/music/tracks/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Рассвет')
            .field('credits', 'Север');
        expect(renamed.status).toBe(200);
        expect(renamed.body.track.id).toBe(id);
        expect(renamed.body.track.title).toBe('Рассвет');
        expect(renamed.body.track.audioVersion).toBe(1);
        expect(renamed.body.track.coverVersion).toBe(1);

        await MusicTrack.updateOne({ _id: id }, { $unset: { audioVersion: '', coverVersion: '' } });
        const legacy = await request(app)
            .get(`/api/music/tracks/${id}`)
            .set(authHeader(superAdmin));
        expect(legacy.status).toBe(200);
        expect(legacy.body.track.audioVersion).toBe(0);
        expect(legacy.body.track.coverVersion).toBe(0);
        expect(legacy.body.track.hasCover).toBe(true);

        const nextAudio = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(32, 2)]);
        const nextCover = Buffer.alloc(32);
        nextCover[0] = 0xff;
        nextCover[1] = 0xd8;
        nextCover[2] = 0xff;
        nextCover[10] = 7;
        const replaced = await request(app)
            .patch(`/api/music/tracks/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Рассвет')
            .field('credits', 'Север')
            .attach('audio', nextAudio, 'night.mp3')
            .attach('cover', nextCover, { filename: 'b.jpg', contentType: 'image/jpeg' });
        expect(replaced.status).toBe(200);
        expect(replaced.body.track.id).toBe(id);
        expect(replaced.body.track.audioVersion).toBe(1);
        expect(replaced.body.track.coverVersion).toBe(1);

        const draftAudio = await request(app)
            .get(`/api/music/tracks/${id}/audio?v=1`)
            .set(authHeader(superAdmin));
        expect(draftAudio.headers['cache-control']).toBe('private, no-store');

        await request(app).post(`/api/music/tracks/${id}/publish`).set(authHeader(superAdmin));
        const freshAudio = await request(app).get(`/api/music/tracks/${id}/audio?v=1`);
        const openAudio = await request(app).get(`/api/music/tracks/${id}/audio`);
        const freshCover = await request(app).get(`/api/music/tracks/${id}/cover?v=1`);
        const openCover = await request(app).get(`/api/music/tracks/${id}/cover`);
        expect(freshAudio.status).toBe(200);
        expect(freshAudio.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(freshAudio.body[3]).toBe(2);
        expect(openAudio.headers['cache-control']).toBe('public, max-age=0, must-revalidate');
        expect(freshCover.status).toBe(200);
        expect(freshCover.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(freshCover.body[10]).toBe(7);
        expect(openCover.headers['cache-control']).toBe('public, max-age=0, must-revalidate');
    });

    it('при ошибке сохранения оставляет прежний файл на прежнем ?v= и затем поднимает версию', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const jpeg = Buffer.alloc(32);
        jpeg[0] = 0xff;
        jpeg[1] = 0xd8;
        jpeg[2] = 0xff;
        jpeg[10] = 1;
        const created = await upload(superAdmin).attach('cover', jpeg, {
            filename: 'a.jpg',
            contentType: 'image/jpeg',
        });
        expect(created.status).toBe(201);
        const id = created.body.track.id as string;
        await request(app).post(`/api/music/tracks/${id}/publish`).set(authHeader(superAdmin));
        await MusicEvent.create({
            type: 'play_start',
            trackId: id,
            sessionId: '11111111-1111-4111-8111-111111111111',
        });

        const before = await MusicTrack.findById(id);
        expect(before?.audioKey).toBe(`music/${id}/audio.mp3`);
        expect(before?.coverKey).toBe(`music/${id}/cover.jpg`);
        expect(before?.audioVersion).toBe(1);
        expect(before?.coverVersion).toBe(1);
        const previousAudio = await request(app).get(`/api/music/tracks/${id}/audio?v=1`);
        const previousCover = await request(app).get(`/api/music/tracks/${id}/cover?v=1`);
        expect(previousAudio.status).toBe(200);
        expect(previousAudio.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(previousAudio.body[3]).toBe(1);
        expect(previousCover.body[10]).toBe(1);

        const failedAudio = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(32, 9)]);
        const failedCover = Buffer.alloc(16);
        failedCover[0] = 0x89;
        failedCover[1] = 0x50;
        failedCover[2] = 0x4e;
        failedCover[3] = 0x47;
        failedCover[8] = 4;
        const originalSave = MusicTrack.prototype.save;
        MusicTrack.prototype.save = function saveFails(this: { _id?: { toString(): string } }, ...args: Parameters<typeof originalSave>) {
            if (String(this._id) === id) {
                return Promise.reject(new Error('simulated save failure'));
            }
            return originalSave.apply(this, args);
        } as typeof originalSave;
        try {
            const failed = await request(app)
                .patch(`/api/music/tracks/${id}`)
                .set(authHeader(superAdmin))
                .field('title', 'Сломанное')
                .field('credits', 'Север')
                .attach('audio', failedAudio, 'broken.mp3')
                .attach('cover', failedCover, { filename: 'b.png', contentType: 'image/png' });
            expect(failed.status).toBe(500);
        } finally {
            MusicTrack.prototype.save = originalSave;
        }

        const stored = await MusicTrack.findById(id);
        expect(String(stored?._id)).toBe(id);
        expect(stored?.title).toBe('Ночь');
        expect(stored?.audioVersion).toBe(1);
        expect(stored?.coverVersion).toBe(1);
        expect(stored?.audioKey).toBe(`music/${id}/audio.mp3`);
        expect(stored?.coverKey).toBe(`music/${id}/cover.jpg`);
        expect(await storage.open(`music/${id}/audio.2.mp3`)).toBeNull();
        expect(await storage.open(`music/${id}/cover.2.png`)).toBeNull();
        expect(await MusicEvent.countDocuments({ trackId: id })).toBe(1);

        const stillAudio = await request(app).get(`/api/music/tracks/${id}/audio?v=1`);
        const stillCover = await request(app).get(`/api/music/tracks/${id}/cover?v=1`);
        const stillOpen = await request(app).get(`/api/music/tracks/${id}/audio`);
        expect(stillAudio.status).toBe(200);
        expect(stillAudio.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(stillAudio.body[3]).toBe(1);
        expect(Buffer.from(stillAudio.body).equals(Buffer.from(previousAudio.body))).toBe(true);
        expect(stillCover.headers['content-type']).toMatch(/image\/jpeg/);
        expect(stillCover.body[10]).toBe(1);
        expect(stillOpen.body[3]).toBe(1);

        const nextAudio = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(32, 2)]);
        const nextCover = Buffer.alloc(32);
        nextCover[0] = 0xff;
        nextCover[1] = 0xd8;
        nextCover[2] = 0xff;
        nextCover[10] = 7;
        const replaced = await request(app)
            .patch(`/api/music/tracks/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Рассвет')
            .field('credits', 'Север')
            .attach('audio', nextAudio, 'night.mp3')
            .attach('cover', nextCover, { filename: 'c.jpg', contentType: 'image/jpeg' });
        expect(replaced.status).toBe(200);
        expect(replaced.body.track.id).toBe(id);
        expect(replaced.body.track.title).toBe('Рассвет');
        expect(replaced.body.track.audioVersion).toBe(2);
        expect(replaced.body.track.coverVersion).toBe(2);
        expect(await MusicEvent.countDocuments({ trackId: id })).toBe(1);

        const saved = await MusicTrack.findById(id);
        expect(saved?.audioKey).toBe(`music/${id}/audio.2.mp3`);
        expect(saved?.coverKey).toBe(`music/${id}/cover.2.jpg`);
        expect(await storage.open(`music/${id}/audio.mp3`)).toBeNull();
        expect(await storage.open(`music/${id}/cover.jpg`)).toBeNull();

        const freshAudio = await request(app).get(`/api/music/tracks/${id}/audio?v=2`);
        const freshCover = await request(app).get(`/api/music/tracks/${id}/cover?v=2`);
        expect(freshAudio.status).toBe(200);
        expect(freshAudio.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(freshAudio.body[3]).toBe(2);
        expect(freshCover.status).toBe(200);
        expect(freshCover.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(freshCover.body[10]).toBe(7);
    });

    it('хранит ужатую обложку и отдаёт списку превью, даже если в хранилище полный файл', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const large = await noisyJpeg(1500, 2);
        const created = await upload(superAdmin).attach('cover', large, {
            filename: 'wide.jpg',
            contentType: 'image/jpeg',
        });
        expect(created.status).toBe(201);
        const id = created.body.track.id as string;
        expect(created.body.track.coverVersion).toBe(1);

        const storedKey = `music/${id}/cover.jpg`;
        const stored = await readObject(storage, storedKey);
        const storedMeta = await sharp(stored).metadata();
        expect(storedMeta.width).toBeLessThanOrEqual(1200);
        expect(storedMeta.height).toBeLessThanOrEqual(1200);
        expect(stored.length).toBeLessThan(large.length);

        expect((await request(app).get(`/api/music/tracks/${id}/thumb?v=1`)).status).toBe(404);

        await request(app).post(`/api/music/tracks/${id}/publish`).set(authHeader(superAdmin));
        const cover = await request(app).get(`/api/music/tracks/${id}/cover?v=1`);
        expect(cover.status).toBe(200);
        expect(cover.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(cover.headers['content-type']).toMatch(/image\/jpeg/);
        expect(cover.headers['content-disposition']).toBe('inline; filename="cover.jpg"');
        expect(Buffer.from(cover.body).equals(stored)).toBe(true);

        const replacement = await noisyJpeg(1500, 9);
        const replaced = await request(app)
            .patch(`/api/music/tracks/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Ночь')
            .field('credits', 'Север')
            .attach('cover', replacement, { filename: 'next.jpg', contentType: 'image/jpeg' });
        expect(replaced.status).toBe(200);
        expect(replaced.body.track.id).toBe(id);
        expect(replaced.body.track.coverVersion).toBe(2);
        const nextKey = `music/${id}/cover.2.jpg`;
        expect((await MusicTrack.findById(id))?.coverKey).toBe(nextKey);
        expect(await storage.open(storedKey)).toBeNull();
        const nextStored = await readObject(storage, nextKey);
        const nextMeta = await sharp(nextStored).metadata();
        expect(nextMeta.width).toBeLessThanOrEqual(1200);
        expect(nextStored.length).toBeLessThan(replacement.length);
        const versioned = await request(app).get(`/api/music/tracks/${id}/cover?v=2`);
        expect(versioned.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(Buffer.from(versioned.body).equals(nextStored)).toBe(true);

        await storage.put(nextKey, large, 'image/jpeg');
        forgetCoverThumb(nextKey, 2);
        const openedKeys: string[] = [];
        const originalOpen = storage.open.bind(storage);
        storage.open = async (key: string, range?) => {
            openedKeys.push(key);
            return originalOpen(key, range);
        };
        const thumb = await request(app).get(`/api/music/tracks/${id}/thumb?v=2`);
        expect(thumb.status).toBe(200);
        expect(thumb.headers['content-type']).toMatch(/image\/jpeg/);
        expect(thumb.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        const thumbMeta = await sharp(thumb.body).metadata();
        expect(thumbMeta.width).toBeLessThanOrEqual(128);
        expect(thumbMeta.height).toBeLessThanOrEqual(128);
        expect(thumb.body.length).toBeLessThan(large.length / 5);
        expect(Buffer.from(thumb.body).equals(large)).toBe(false);
        expect(openedKeys).toEqual([nextKey]);
        expect((await readObject(storage, nextKey)).equals(large)).toBe(true);

        openedKeys.length = 0;
        const again = await request(app).get(`/api/music/tracks/${id}/thumb?v=2`);
        expect(again.status).toBe(200);
        expect(Buffer.from(again.body).equals(Buffer.from(thumb.body))).toBe(true);
        expect(openedKeys).toEqual([]);
        storage.open = originalOpen;
    });

    it('без хранилища загрузка отвечает 503', async () => {
        const bare = createTestApp();
        const superAdmin = await seedUser({ role: 'super_admin' });
        const res = await request(bare)
            .post('/api/music/tracks')
            .set(authHeader(superAdmin))
            .field('title', 'Ночь')
            .field('credits', 'Север')
            .attach('audio', mp3, 'night.mp3');
        expect(res.status).toBe(503);
    });
});
