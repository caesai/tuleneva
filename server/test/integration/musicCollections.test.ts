/**
 * @file Альбомы и плейлисты: пишет только super_admin, черновик гостю — 404.
 */
import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { forgetCoverThumb } from '../../music/coverImage';
import { noisyJpeg } from '../helpers/largeCover';
import {
    PublicCatalogSchema,
    PublicCollectionSchema,
} from '../../../shared/contracts/music';
import MusicCollection from '../../models/MusicCollection';
import { MemoryObjectStorage } from '../../storage/memoryStorage';
import {
    connectTestDb,
    disconnectTestDb,
    clearTestDb,
    createTestApp,
    seedUser,
    authHeader,
} from '../helpers/testApp';

const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(32, 1)]);
const jpeg = Buffer.alloc(16);
jpeg[0] = 0xff;
jpeg[1] = 0xd8;
jpeg[2] = 0xff;

describe('music collections', () => {
    let app;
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

    const upload = (user, title: string) => request(app)
        .post('/api/music/tracks')
        .set(authHeader(user))
        .field('title', title)
        .field('credits', 'Студия')
        .attach('audio', mp3, `${title}.mp3`);

    const publishTrack = (user, id: string) => request(app)
        .post(`/api/music/tracks/${id}/publish`)
        .set(authHeader(user));

    it('не пускает обычного админа и прячет черновик', async () => {
        const superAdmin = await seedUser({ role: 'super_admin', first_name: 'Olga' });
        const admin = await seedUser({ role: 'admin', first_name: 'Ada' });

        const denied = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(admin))
            .send({ type: 'album', title: 'Ночь' });
        expect(denied.status).toBe(403);
        expect((await request(app).post('/api/music/admin/collections').send({ type: 'album', title: 'Ночь' })).status).toBe(401);

        const created = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Ночь', description: 'Первый' });
        expect(created.status).toBe(201);
        expect(created.body.collection.status).toBe('draft');
        expect(created.body.collection.type).toBe('album');
        const id = created.body.collection.id as string;

        expect((await request(app).get(`/api/music/collections/${id}`)).status).toBe(404);
        expect((await request(app).get(`/api/music/collections/${id}`).set(authHeader(admin))).status).toBe(404);

        const owner = await request(app)
            .get(`/api/music/collections/${id}`)
            .set(authHeader(superAdmin));
        expect(owner.status).toBe(200);
        expect(owner.body.collection.status).toBe('draft');

        const catalog = PublicCatalogSchema.parse((await request(app).get('/api/music/catalog')).body);
        expect(catalog.collections).toEqual([]);
    });

    it('публикует альбом, держит порядок и оставляет запись только в одном альбоме', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const night = await upload(superAdmin, 'Ночь');
        const day = await upload(superAdmin, 'День');
        const draft = await upload(superAdmin, 'Черновик');
        expect(night.status).toBe(201);
        await publishTrack(superAdmin, night.body.track.id);
        await publishTrack(superAdmin, day.body.track.id);

        const album = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Север' });
        const other = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Юг' });
        const playlist = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'playlist', title: 'Вечер' });
        const albumId = album.body.collection.id as string;
        const otherId = other.body.collection.id as string;
        const playlistId = playlist.body.collection.id as string;

        const ordered = await request(app)
            .put(`/api/music/admin/collections/${albumId}/tracks`)
            .set(authHeader(superAdmin))
            .send({
                trackIds: [day.body.track.id, night.body.track.id, draft.body.track.id],
            });
        expect(ordered.status).toBe(200);
        expect(ordered.body.collection.tracks.map((track) => track.title)).toEqual(['День', 'Ночь', 'Черновик']);

        const moved = await request(app)
            .put(`/api/music/admin/collections/${otherId}/tracks`)
            .set(authHeader(superAdmin))
            .send({ trackIds: [night.body.track.id] });
        expect(moved.status).toBe(200);

        const first = await request(app)
            .get('/api/music/admin/collections')
            .set(authHeader(superAdmin));
        const north = first.body.collections.find((item) => item.id === albumId);
        expect(north.tracks.map((track) => track.title)).toEqual(['День', 'Черновик']);

        await request(app)
            .put(`/api/music/admin/collections/${playlistId}/tracks`)
            .set(authHeader(superAdmin))
            .send({ trackIds: [night.body.track.id, day.body.track.id] });

        await request(app).post(`/api/music/admin/collections/${albumId}/publish`).set(authHeader(superAdmin));
        await request(app).post(`/api/music/admin/collections/${playlistId}/publish`).set(authHeader(superAdmin));

        const hiddenOther = await request(app).get(`/api/music/collections/${otherId}`);
        expect(hiddenOther.status).toBe(404);

        const published = PublicCollectionSchema.parse(
            (await request(app).get(`/api/music/collections/${albumId}`)).body.collection,
        );
        expect(published.tracks.map((track) => track.title)).toEqual(['День']);
        expect(published.tracks[0].albumId).toBe(albumId);
        expect(published.trackCount).toBe(1);

        const playlistView = PublicCollectionSchema.parse(
            (await request(app).get(`/api/music/collections/${playlistId}`)).body.collection,
        );
        expect(playlistView.tracks.map((track) => track.title)).toEqual(['Ночь', 'День']);

        const catalog = PublicCatalogSchema.parse((await request(app).get('/api/music/catalog')).body);
        expect(catalog.collections.map((item) => item.title).sort()).toEqual(['Вечер', 'Север']);
        expect(catalog.singles).toEqual([]);

        const loose = await upload(superAdmin, 'Одна');
        await publishTrack(superAdmin, loose.body.track.id);
        const withSingle = PublicCatalogSchema.parse((await request(app).get('/api/music/catalog')).body);
        expect(withSingle.singles.map((track) => track.title)).toEqual(['Одна']);

        await request(app)
            .delete(`/api/music/tracks/${day.body.track.id}`)
            .set(authHeader(superAdmin));
        const afterDelete = await request(app)
            .get(`/api/music/collections/${albumId}`);
        expect(afterDelete.body.collection.tracks).toEqual([]);
    });

    it('принимает обложку JPEG и отклоняет HEIC', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const created = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'playlist', title: 'Дорога' });
        const id = created.body.collection.id as string;

        const heic = await request(app)
            .patch(`/api/music/admin/collections/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Дорога')
            .attach('cover', Buffer.from('not-a-jpeg'), { filename: 'IMG.HEIC', contentType: 'image/heic' });
        expect(heic.status).toBe(400);
        expect(heic.body.message).toMatch(/JPEG, PNG или WebP/);

        const saved = await request(app)
            .patch(`/api/music/admin/collections/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Дорога')
            .attach('cover', jpeg, { filename: 'cover.jpg', contentType: 'image/jpeg' });
        expect(saved.status).toBe(200);
        expect(saved.body.collection.hasCover).toBe(true);

        await request(app).post(`/api/music/admin/collections/${id}/publish`).set(authHeader(superAdmin));
        const cover = await request(app).get(`/api/music/collections/${id}/cover`);
        expect(cover.status).toBe(200);
        expect(cover.headers['content-type']).toMatch(/image\/jpeg/);
        expect(cover.body[0]).toBe(0xff);
        expect(saved.body.collection.coverVersion).toBe(1);
    });

    it('поднимает coverVersion при повторной обложке и читает документ без поля', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const created = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Север' });
        const id = created.body.collection.id as string;
        expect(created.body.collection.coverVersion).toBe(0);

        const first = await request(app)
            .patch(`/api/music/admin/collections/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Север')
            .attach('cover', jpeg, { filename: 'cover.jpg', contentType: 'image/jpeg' });
        expect(first.status).toBe(200);
        expect(first.body.collection.id).toBe(id);
        expect(first.body.collection.coverVersion).toBe(1);

        await MusicCollection.updateOne({ _id: id }, { $unset: { coverVersion: '' } });
        await request(app).post(`/api/music/admin/collections/${id}/publish`).set(authHeader(superAdmin));
        const legacy = PublicCatalogSchema.parse((await request(app).get('/api/music/catalog')).body);
        const card = legacy.collections.find((item) => item.id === id);
        expect(card?.coverVersion).toBe(0);
        expect((await request(app).get(`/api/music/collections/${id}/cover`)).status).toBe(200);

        const again = Buffer.alloc(16);
        again[0] = 0xff;
        again[1] = 0xd8;
        again[2] = 0xff;
        again[8] = 9;
        const replaced = await request(app)
            .patch(`/api/music/admin/collections/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Север')
            .attach('cover', again, { filename: 'cover.jpg', contentType: 'image/jpeg' });
        expect(replaced.status).toBe(200);
        expect(replaced.body.collection.id).toBe(id);
        expect(replaced.body.collection.coverVersion).toBe(1);

        const versioned = await request(app).get(`/api/music/collections/${id}/cover?v=1`);
        const open = await request(app).get(`/api/music/collections/${id}/cover`);
        expect(versioned.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(versioned.body[8]).toBe(9);
        expect(open.headers['cache-control']).toBe('public, max-age=0, must-revalidate');
    });

    it('при ошибке сохранения оставляет прежнюю обложку на прежнем ?v=', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const created = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Север' });
        const id = created.body.collection.id as string;
        const first = await request(app)
            .patch(`/api/music/admin/collections/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Север')
            .attach('cover', jpeg, { filename: 'cover.jpg', contentType: 'image/jpeg' });
        expect(first.status).toBe(200);
        expect(first.body.collection.coverVersion).toBe(1);
        await request(app).post(`/api/music/admin/collections/${id}/publish`).set(authHeader(superAdmin));

        const previous = await request(app).get(`/api/music/collections/${id}/cover?v=1`);
        expect(previous.status).toBe(200);
        expect(previous.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(previous.body[0]).toBe(0xff);
        const storedBefore = await MusicCollection.findById(id);
        expect(storedBefore?.coverKey).toBe(`music/collections/${id}/cover.jpg`);

        const failedCover = Buffer.alloc(16);
        failedCover[0] = 0x89;
        failedCover[1] = 0x50;
        failedCover[2] = 0x4e;
        failedCover[3] = 0x47;
        failedCover[8] = 5;
        const originalSave = MusicCollection.prototype.save;
        MusicCollection.prototype.save = function saveFails(this: { _id?: { toString(): string } }, ...args) {
            if (String(this._id) === id) {
                return Promise.reject(new Error('simulated save failure'));
            }
            return originalSave.apply(this, args);
        } as typeof originalSave;
        try {
            const failed = await request(app)
                .patch(`/api/music/admin/collections/${id}`)
                .set(authHeader(superAdmin))
                .field('title', 'Сломанное')
                .attach('cover', failedCover, { filename: 'cover.png', contentType: 'image/png' });
            expect(failed.status).toBe(500);
        } finally {
            MusicCollection.prototype.save = originalSave;
        }

        const stored = await MusicCollection.findById(id);
        expect(String(stored?._id)).toBe(id);
        expect(stored?.title).toBe('Север');
        expect(stored?.coverVersion).toBe(1);
        expect(stored?.coverKey).toBe(`music/collections/${id}/cover.jpg`);
        expect(await storage.open(`music/collections/${id}/cover.2.png`)).toBeNull();
        const still = await request(app).get(`/api/music/collections/${id}/cover?v=1`);
        expect(still.status).toBe(200);
        expect(still.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(still.headers['content-type']).toMatch(/image\/jpeg/);
        expect(Buffer.from(still.body).equals(Buffer.from(previous.body))).toBe(true);

        const again = Buffer.alloc(16);
        again[0] = 0xff;
        again[1] = 0xd8;
        again[2] = 0xff;
        again[8] = 9;
        const replaced = await request(app)
            .patch(`/api/music/admin/collections/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Север')
            .attach('cover', again, { filename: 'cover.jpg', contentType: 'image/jpeg' });
        expect(replaced.status).toBe(200);
        expect(replaced.body.collection.id).toBe(id);
        expect(replaced.body.collection.coverVersion).toBe(2);
        const saved = await MusicCollection.findById(id);
        expect(saved?.coverKey).toBe(`music/collections/${id}/cover.2.jpg`);
        expect(await storage.open(`music/collections/${id}/cover.jpg`)).toBeNull();
        const versioned = await request(app).get(`/api/music/collections/${id}/cover?v=2`);
        expect(versioned.status).toBe(200);
        expect(versioned.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(versioned.body[8]).toBe(9);
    });

    it('ужимает обложку альбома и собирает превью из уже лежащего полного файла', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const large = await noisyJpeg(1500, 4);
        const created = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Север' });
        const id = created.body.collection.id as string;
        const saved = await request(app)
            .patch(`/api/music/admin/collections/${id}`)
            .set(authHeader(superAdmin))
            .field('title', 'Север')
            .attach('cover', large, { filename: 'cover.jpg', contentType: 'image/jpeg' });
        expect(saved.status).toBe(200);
        expect(saved.body.collection.coverVersion).toBe(1);
        const key = `music/collections/${id}/cover.jpg`;
        expect((await MusicCollection.findById(id))?.coverKey).toBe(key);

        const storedOpen = await storage.open(key);
        if (!storedOpen) {
            throw new Error('нет обложки');
        }
        const storedChunks: Buffer[] = [];
        for await (const chunk of storedOpen.stream) {
            storedChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const stored = Buffer.concat(storedChunks);
        const meta = await sharp(stored).metadata();
        expect(meta.width).toBeLessThanOrEqual(1200);
        expect(stored.length).toBeLessThan(large.length);

        await request(app).post(`/api/music/admin/collections/${id}/publish`).set(authHeader(superAdmin));
        await storage.put(key, large, 'image/jpeg');
        forgetCoverThumb(key, 1);
        const openedKeys: string[] = [];
        const originalOpen = storage.open.bind(storage);
        storage.open = async (objectKey: string, range?) => {
            openedKeys.push(objectKey);
            return originalOpen(objectKey, range);
        };
        const thumb = await request(app).get(`/api/music/collections/${id}/thumb?v=1`);
        expect(thumb.status).toBe(200);
        expect(thumb.headers['cache-control']).toBe('public, max-age=31536000, immutable');
        const thumbMeta = await sharp(thumb.body).metadata();
        expect(thumbMeta.width).toBeLessThanOrEqual(128);
        expect(thumbMeta.height).toBeLessThanOrEqual(128);
        expect(thumb.body.length).toBeLessThan(large.length / 5);
        expect(Buffer.from(thumb.body).equals(large)).toBe(false);
        expect(openedKeys).toEqual([key]);

        const full = await request(app).get(`/api/music/collections/${id}/cover?v=1`);
        expect(Buffer.from(full.body).equals(large)).toBe(true);

        openedKeys.length = 0;
        const again = await request(app).get(`/api/music/collections/${id}/thumb?v=1`);
        expect(Buffer.from(again.body).equals(Buffer.from(thumb.body))).toBe(true);
        expect(openedKeys).toEqual([]);
        storage.open = originalOpen;
    });

    it('кладёт новую запись в выбранный альбом', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const album = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(superAdmin))
            .send({ type: 'album', title: 'Север' });
        const created = await upload(superAdmin, 'Ночь')
            .field('albumId', album.body.collection.id);
        expect(created.status).toBe(201);
        expect(created.body.track.albumId).toBe(album.body.collection.id);
        expect(created.body.track.albumTitle).toBe('Север');

        const missing = await upload(superAdmin, 'Пусто')
            .field('albumId', '507f1f77bcf86cd799439011');
        expect(missing.status).toBe(400);
        expect(missing.body.message).toMatch(/Альбом не найден/);
    });
});
