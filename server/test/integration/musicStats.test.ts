/**
 * @file GET /api/music/admin/stats: периоды, полночь Москвы и пустая шкала.
 */
import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MusicStatsResponseSchema } from '../../../shared/contracts/music';
import {
    moscowDayKey,
    moscowDayStartFromKey,
    shiftDayKey,
} from '../../../shared/musicStats';
import MusicCollection from '../../models/MusicCollection';
import MusicEvent from '../../models/MusicEvent';
import MusicTrack from '../../models/MusicTrack';
import {
    connectTestDb,
    disconnectTestDb,
    clearTestDb,
    createTestApp,
    seedUser,
    authHeader,
    type TestApp,
} from '../helpers/testApp';

const session = '33333333-3333-4333-8333-333333333333';

describe('music admin stats periods', () => {
    let app: TestApp;

    beforeAll(async () => {
        await connectTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
        app = createTestApp();
    });

    /**
     * Пишет событие с заданным временем, мимо дедупликации маршрута.
     * @param doc Поля события
     */
    const insert = async (doc: {
        type: string;
        createdAt: Date;
        trackId?: string | null;
        source?: string | null;
    }) => {
        await MusicEvent.collection.insertOne({
            albumId: null,
            playlistId: null,
            source: null,
            sessionId: session,
            userId: null,
            trackId: doc.trackId ?? null,
            updatedAt: doc.createdAt,
            ...doc,
        });
    };

    it('пустая база: семь нулевых суток и пустые списки', async () => {
        const owner = await seedUser({ role: 'super_admin' });
        const stats = await request(app).get('/api/music/admin/stats').set(authHeader(owner));
        expect(stats.status).toBe(200);
        const body = MusicStatsResponseSchema.parse(stats.body);
        expect(body.period.kind).toBe('7d');
        expect(body.period.from).not.toBeNull();
        expect(body.summary).toEqual({ plays: 0, completes: 0, downloads: 0, shares: 0 });
        expect(body.timeline).toHaveLength(7);
        expect(body.timeline.every((bucket) => (
            bucket.plays === 0
            && bucket.completes === 0
            && bucket.downloads === 0
            && bucket.shares === 0
        ))).toBe(true);
        const last = body.timeline[6]?.bucket ?? '';
        expect(last).toBe(moscowDayKey(new Date(new Date(body.period.to).getTime() - 1)));
        expect(body.timeline[0]?.bucket).toBe(shiftDayKey(last, -6));
        expect(body.period.from).toBe(moscowDayStartFromKey(body.timeline[0]?.bucket ?? '')?.toISOString());
        expect(body.sources).toEqual([]);
        expect(body.tracks).toEqual([]);

        const all = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: 'all' })
            .set(authHeader(owner));
        const allBody = MusicStatsResponseSchema.parse(all.body);
        expect(allBody.period.from).toBeNull();
        expect(allBody.period.granularity).toBe('month');
        expect(allBody.timeline).toEqual([]);
        expect(Math.abs(new Date(allBody.period.to).getTime() - Date.now())).toBeLessThan(60_000);
    });

    it('30 дней включают сегодня и отбрасывают событие на сутки раньше окна', async () => {
        const owner = await seedUser({ role: 'super_admin' });
        const track = await MusicTrack.create({
            title: 'Ночь',
            credits: 'Север',
            status: 'published',
            audioKey: 'audio/night',
            audioBytes: 8,
            publishedAt: new Date(),
            createdBy: owner._id,
            updatedBy: owner._id,
        });
        const trackId = String(track._id);
        const today = moscowDayKey(new Date());
        const first = shiftDayKey(today, -29);
        const outside = shiftDayKey(today, -30);
        expect(first && outside).toBeTruthy();
        const firstStart = moscowDayStartFromKey(first!);
        const outsideStart = moscowDayStartFromKey(outside!);
        await insert({ type: 'play_start', createdAt: firstStart!, trackId, source: 'vk' });
        await insert({
            type: 'download',
            createdAt: new Date(firstStart!.getTime() - 1),
            trackId,
        });
        await insert({ type: 'play_complete', createdAt: new Date(), trackId });

        const stats = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: '30d' })
            .set(authHeader(owner));
        const body = MusicStatsResponseSchema.parse(stats.body);
        expect(body.timeline).toHaveLength(30);
        expect(body.timeline[0]).toMatchObject({ bucket: first, plays: 1, completes: 0 });
        expect(body.timeline.at(-1)?.bucket).toBe(today);
        expect(body.summary).toMatchObject({ plays: 1, completes: 1, downloads: 0 });
        expect(body.timeline.reduce((sum, bucket) => sum + bucket.downloads, 0)).toBe(0);
        expect(body.sources).toEqual([{ source: 'vk', count: 1 }]);
        expect(outsideStart).not.toBeNull();
    });

    it('месяц режет полночь UTC+3 и заполняет пустые сутки нулями', async () => {
        const owner = await seedUser({ role: 'super_admin' });
        const track = await MusicTrack.create({
            title: 'Рассвет',
            credits: 'Север',
            status: 'published',
            audioKey: 'audio/dawn',
            audioBytes: 8,
            publishedAt: new Date(),
            createdBy: owner._id,
            updatedBy: owner._id,
        });
        const trackId = String(track._id);
        await insert({
            type: 'play_start',
            createdAt: new Date('2026-05-31T20:59:59.999Z'),
            trackId,
            source: 'may',
        });
        await insert({
            type: 'play_start',
            createdAt: new Date('2026-05-31T21:00:00.000Z'),
            trackId,
            source: 'june-open',
        });
        await insert({
            type: 'download',
            createdAt: new Date('2026-06-15T12:00:00.000Z'),
            trackId,
        });
        await insert({
            type: 'share',
            createdAt: new Date('2026-06-30T20:59:59.999Z'),
            trackId,
            source: 'june-close',
        });
        await insert({
            type: 'play_start',
            createdAt: new Date('2026-06-30T21:00:00.000Z'),
            trackId,
            source: 'july',
        });

        const june = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: 'month', month: '2026-06' })
            .set(authHeader(owner));
        expect(june.status).toBe(200);
        const body = MusicStatsResponseSchema.parse(june.body);
        expect(body.period).toMatchObject({
            kind: 'month',
            month: '2026-06',
            granularity: 'day',
            from: '2026-05-31T21:00:00.000Z',
            to: '2026-06-30T21:00:00.000Z',
        });
        expect(body.timeline).toHaveLength(30);
        expect(body.timeline[0]).toMatchObject({
            bucket: '2026-06-01',
            label: '1 июн',
            plays: 1,
            downloads: 0,
            shares: 0,
        });
        expect(body.timeline[14]).toMatchObject({
            bucket: '2026-06-15',
            plays: 0,
            downloads: 1,
            shares: 0,
        });
        expect(body.timeline[29]).toMatchObject({
            bucket: '2026-06-30',
            plays: 0,
            shares: 1,
        });
        expect(body.timeline.filter((bucket) => bucket.bucket === '2026-06-02')[0]?.plays).toBe(0);
        expect(body.summary).toEqual({ plays: 1, completes: 0, downloads: 1, shares: 1 });
        expect(body.sources).toEqual([{ source: 'june-open', count: 1 }]);

        const may = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: 'month', month: '2026-05' })
            .set(authHeader(owner));
        const mayBody = MusicStatsResponseSchema.parse(may.body);
        expect(mayBody.timeline).toHaveLength(31);
        expect(mayBody.timeline.at(-1)).toMatchObject({ bucket: '2026-05-31', plays: 1 });
        expect(mayBody.summary.plays).toBe(1);
        expect(mayBody.sources).toEqual([{ source: 'may', count: 1 }]);

        const open = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: 'month' })
            .set(authHeader(owner));
        const openBody = MusicStatsResponseSchema.parse(open.body);
        expect(openBody.period.month).toMatch(/^\d{4}-\d{2}$/);
        expect(openBody.timeline[0]?.bucket).toBe(`${openBody.period.month}-01`);
    });

    it('всё время тянет шкалу от первого месяца до текущего и оставляет дырку нулём', async () => {
        const owner = await seedUser({ role: 'super_admin' });
        const trackId = new mongoose.Types.ObjectId().toString();
        await insert({
            type: 'play_start',
            createdAt: new Date('2026-01-15T12:00:00.000Z'),
            trackId,
            source: 'jan',
        });
        await insert({
            type: 'play_start',
            createdAt: new Date('2026-03-15T12:00:00.000Z'),
            trackId,
            source: 'mar',
        });
        const stats = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: 'all' })
            .set(authHeader(owner));
        const body = MusicStatsResponseSchema.parse(stats.body);
        expect(body.period.from).toBeNull();
        expect(body.period.granularity).toBe('month');
        expect(body.timeline[0]).toMatchObject({ bucket: '2026-01', label: 'янв 2026', plays: 1 });
        const february = body.timeline.find((bucket) => bucket.bucket === '2026-02');
        expect(february).toMatchObject({ plays: 0, completes: 0, downloads: 0, shares: 0, label: 'фев 2026' });
        expect(body.timeline.find((bucket) => bucket.bucket === '2026-03')?.plays).toBe(1);
        expect(body.timeline.at(-1)?.bucket).toBe(moscowDayKey(new Date()).slice(0, 7));
        expect(body.summary.plays).toBe(2);
        expect(body.tracks[0]).toMatchObject({
            trackId,
            title: 'Запись удалена',
            credits: '',
            albumTitle: null,
            published: false,
            plays: 2,
        });
    });

    it('неизвестный период и месяц отвечают 400', async () => {
        const owner = await seedUser({ role: 'super_admin' });
        const cases = [
            '/api/music/admin/stats?period=week',
            '/api/music/admin/stats?period=7d&period=30d',
            '/api/music/admin/stats?period=month&month=2026-13',
            '/api/music/admin/stats?period=month&month=2026-1',
            '/api/music/admin/stats?period=month&month=foo',
        ];
        for (const url of cases) {
            const res = await request(app).get(url).set(authHeader(owner));
            expect(res.status, url).toBe(400);
            expect(res.body.message).toMatch(/Неизвестный период|Некорректный месяц/);
        }
        const monthMessage = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: 'month', month: '2026-13' })
            .set(authHeader(owner));
        expect(monthMessage.body.message).toBe('Некорректный месяц.');
        const periodMessage = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: 'year' })
            .set(authHeader(owner));
        expect(periodMessage.status).toBe(400);
        expect(periodMessage.body.message).toBe('Неизвестный период.');
        const ignored = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: '7d', month: 'нет' })
            .set(authHeader(owner));
        expect(ignored.status).toBe(200);
        expect(ignored.body.period.kind).toBe('7d');
    });

    it('строки записей несут альбом и статус и сортируются по прослушиваниям', async () => {
        const owner = await seedUser({ role: 'super_admin' });
        const night = await MusicTrack.create({
            title: 'Ночь',
            credits: 'Север',
            status: 'published',
            audioKey: 'audio/night',
            audioBytes: 8,
            publishedAt: new Date(),
            createdBy: owner._id,
            updatedBy: owner._id,
        });
        const draft = await MusicTrack.create({
            title: 'Черновик',
            credits: 'Юг',
            status: 'draft',
            audioKey: 'audio/draft',
            audioBytes: 8,
            createdBy: owner._id,
            updatedBy: owner._id,
        });
        await MusicCollection.create({
            type: 'album',
            title: 'Тишина',
            status: 'published',
            trackIds: [night._id],
            publishedAt: new Date(),
            createdBy: owner._id,
            updatedBy: owner._id,
        });
        const gone = new mongoose.Types.ObjectId().toString();
        const at = new Date('2026-06-10T12:00:00.000Z');
        await insert({ type: 'play_start', createdAt: at, trackId: String(night._id), source: 'instagram' });
        await insert({
            type: 'play_start',
            createdAt: new Date(at.getTime() + 1000),
            trackId: String(night._id),
            source: '',
        });
        await insert({
            type: 'play_complete',
            createdAt: new Date(at.getTime() + 2000),
            trackId: String(night._id),
        });
        await insert({
            type: 'share',
            createdAt: new Date(at.getTime() + 3000),
            trackId: String(night._id),
            source: 'instagram',
        });
        await insert({
            type: 'play_start',
            createdAt: new Date(at.getTime() + 4000),
            trackId: String(draft._id),
            source: 'share',
        });
        await insert({
            type: 'play_start',
            createdAt: new Date(at.getTime() + 5000),
            trackId: String(draft._id),
            source: 'vk',
        });
        await insert({
            type: 'download',
            createdAt: new Date(at.getTime() + 6000),
            trackId: String(draft._id),
        });
        await insert({
            type: 'download',
            createdAt: new Date(at.getTime() + 7000),
            trackId: String(draft._id),
        });
        await insert({
            type: 'download',
            createdAt: new Date(at.getTime() + 8000),
            trackId: String(draft._id),
        });
        await insert({ type: 'play_start', createdAt: new Date(at.getTime() + 9000), trackId: gone, source: 'vk' });
        await insert({
            type: 'share',
            createdAt: new Date(at.getTime() + 10000),
            trackId: null,
            source: 'instagram',
        });

        const stats = await request(app)
            .get('/api/music/admin/stats')
            .query({ period: 'month', month: '2026-06' })
            .set(authHeader(owner));
        const body = MusicStatsResponseSchema.parse(stats.body);
        expect(body.summary).toEqual({ plays: 5, completes: 1, downloads: 3, shares: 2 });
        expect(body.tracks.map((row) => row.trackId)).toEqual([
            String(draft._id),
            String(night._id),
            gone,
        ]);
        expect(body.tracks[0]).toMatchObject({
            title: 'Черновик',
            credits: 'Юг',
            albumTitle: null,
            published: false,
            plays: 2,
            downloads: 3,
            shares: 0,
        });
        expect(body.tracks[1]).toMatchObject({
            title: 'Ночь',
            credits: 'Север',
            albumTitle: 'Тишина',
            published: true,
            plays: 2,
            completes: 1,
            downloads: 0,
            shares: 1,
        });
        expect(body.tracks[2]).toMatchObject({
            title: 'Запись удалена',
            published: false,
            plays: 1,
        });
        expect(body.sources).toEqual([
            { source: 'vk', count: 2 },
            { source: '', count: 1 },
            { source: 'instagram', count: 1 },
            { source: 'share', count: 1 },
        ]);
        expect(JSON.stringify(body)).not.toContain(session);
    });
});
