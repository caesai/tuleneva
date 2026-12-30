/**
 * @file Стабильные slug, 301 со старых id, канонический адрес и карта сайта.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import MusicCollection from '../../models/MusicCollection';
import MusicTrack from '../../models/MusicTrack';
import { backfillMusicSlugs } from '../../music/musicSlugs';
import {
    authHeader,
    clearTestDb,
    connectTestDb,
    createTestApp,
    disconnectTestDb,
    seedUser,
    type TestApp,
} from '../helpers/testApp';

const INDEX_HTML = [
    '<!doctype html><html><head>',
    '<!-- tuleneva:page-meta -->',
    '<title>old</title>',
    '<!-- /tuleneva:page-meta -->',
    '</head><body><div id="root"></div></body></html>',
].join('');

const trackFields = (userId: unknown, title: string, publishedAt: string) => ({
    title,
    credits: 'Студия',
    description: '',
    status: 'published' as const,
    publishedAt: new Date(publishedAt),
    audioKey: `music/${title.length}/audio.mp3`,
    audioBytes: 8,
    createdBy: userId,
    updatedBy: userId,
});

describe('music slugs', () => {
    let app: TestApp;

    beforeAll(async () => {
        await connectTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
        app = createTestApp({ indexHtml: INDEX_HTML });
    });

    it('назначает slug один раз, различает дубли и не трогает черновик', async () => {
        const user = await seedUser({ role: 'super_admin' });
        const kosmos = await MusicTrack.create(trackFields(user._id, 'Космос', '2020-01-01'));
        const duplicate = await MusicTrack.create(trackFields(user._id, 'Космос', '2021-01-01'));
        const digits = await MusicTrack.create(trackFields(user._id, '7000', '2022-01-01'));
        const album = await MusicCollection.create({
            type: 'album',
            title: 'Тюленьй Жыр',
            description: 'Жыр',
            status: 'published',
            publishedAt: new Date('2020-06-01'),
            trackIds: [],
            createdBy: user._id,
            updatedBy: user._id,
        });
        const playlist = await MusicCollection.create({
            type: 'playlist',
            title: 'Тюленьй Жыр',
            description: '',
            status: 'published',
            publishedAt: new Date('2020-07-01'),
            trackIds: [],
            createdBy: user._id,
            updatedBy: user._id,
        });
        const draft = await MusicCollection.create({
            type: 'album',
            title: 'Скрытый черновик',
            description: 'не для поиска',
            status: 'draft',
            trackIds: [],
            createdBy: user._id,
            updatedBy: user._id,
        });

        expect(await backfillMusicSlugs()).toBe(5);
        expect((await MusicTrack.findById(kosmos._id))?.slug).toBe('kosmos');
        expect((await MusicTrack.findById(duplicate._id))?.slug).toBe('kosmos-2');
        expect((await MusicTrack.findById(digits._id))?.slug).toBe('7000');
        expect((await MusicCollection.findById(album._id))?.slug).toBe('tyuleniy-zhyr');
        expect((await MusicCollection.findById(playlist._id))?.slug).toBe('tyuleniy-zhyr');
        expect((await MusicCollection.findById(draft._id))?.slug ?? null).toBeNull();

        const stored = await MusicTrack.findById(kosmos._id);
        stored!.title = 'Галактика';
        await stored!.save();
        expect(await backfillMusicSlugs()).toBe(0);
        const renamed = await MusicTrack.findById(kosmos._id);
        expect(renamed?.title).toBe('Галактика');
        expect(renamed?.slug).toBe('kosmos');

        const created = await request(app)
            .post('/api/music/admin/collections')
            .set(authHeader(user))
            .send({ type: 'album', title: 'Тюленьй Жыр', description: '' });
        const published = await request(app)
            .post(`/api/music/admin/collections/${created.body.collection.id}/publish`)
            .set(authHeader(user));
        expect(published.status).toBe(200);
        expect(published.body.collection.slug).toBe('tyuleniy-zhyr-2');

        const retitled = await request(app)
            .patch(`/api/music/admin/collections/${created.body.collection.id}`)
            .set(authHeader(user))
            .field('title', 'Другое имя');
        expect(retitled.status).toBe(200);
        expect(retitled.body.collection.title).toBe('Другое имя');
        expect(retitled.body.collection.slug).toBe('tyuleniy-zhyr-2');

        const bySlug = await request(app).get('/api/music/tracks/kosmos');
        expect(bySlug.status).toBe(200);
        expect(bySlug.body.track.id).toBe(String(kosmos._id));
        expect(bySlug.body.track.slug).toBe('kosmos');
        expect(bySlug.body.track.title).toBe('Галактика');

        const albumPage = await request(app).get('/api/music/collections/tyuleniy-zhyr?type=album');
        const playlistPage = await request(app).get('/api/music/collections/tyuleniy-zhyr?type=playlist');
        expect(albumPage.body.collection.id).toBe(String(album._id));
        expect(albumPage.body.collection.type).toBe('album');
        expect(playlistPage.body.collection.id).toBe(String(playlist._id));
        expect(playlistPage.body.collection.type).toBe('playlist');

        const legacy = await request(app).get(`/music/album/${album._id.toString()}?from=share`);
        expect(legacy.status).toBe(301);
        expect(legacy.headers.location).toMatch(/\/music\/album\/tyuleniy-zhyr\?from=share$/);
        const canonical = await request(app).get('/music/album/tyuleniy-zhyr?from=share');
        expect(canonical.status).toBe(200);
        expect(canonical.text).toContain('href="https://test.example/music/album/tyuleniy-zhyr"');
        expect(canonical.text).toContain('property="og:image"');
        expect(canonical.text).toContain('name="twitter:card"');
        expect(canonical.text).not.toContain('from=share');
        expect(canonical.text).not.toContain(album._id.toString());

        const trackLegacy = await request(app).get(`/music/${digits._id.toString()}`);
        expect(trackLegacy.status).toBe(301);
        expect(trackLegacy.headers.location).toMatch(/\/music\/track\/7000$/);

        renamed!.status = 'draft';
        renamed!.publishedAt = null;
        await renamed!.save();
        const hidden = await request(app).get(`/music/${kosmos._id.toString()}`);
        expect(hidden.status).toBe(200);
        expect(hidden.headers.location).toBeUndefined();
        expect(hidden.text).not.toContain('Галактика');
        expect((await MusicTrack.findById(kosmos._id))?.slug).toBe('kosmos');

        const xml = await request(app).get('/music/sitemap.xml');
        expect(xml.status).toBe(200);
        expect(xml.headers['content-type']).toMatch(/xml/);
        const paths = [...xml.text.matchAll(/<loc>([^<]*)<\/loc>/g)]
            .map((match) => new URL(match[1]).pathname);
        expect(paths).toEqual(expect.arrayContaining([
            '/',
            '/music',
            '/music/track/kosmos-2',
            '/music/track/7000',
            '/music/album/tyuleniy-zhyr',
            '/music/playlist/tyuleniy-zhyr',
            '/music/album/tyuleniy-zhyr-2',
        ]));
        expect(paths).not.toContain('/music/track/kosmos');
        expect(xml.text).not.toContain(String(kosmos._id));
        expect(xml.text).not.toContain(String(draft._id));
        expect(xml.text).not.toContain('skrytyy');
        expect(xml.text).not.toContain('Скрытый');
        for (const publicPath of paths) {
            expect(
                publicPath === '/'
                || publicPath === '/music'
                || publicPath.startsWith('/music/album/')
                || publicPath.startsWith('/music/playlist/')
                || publicPath.startsWith('/music/track/'),
            ).toBe(true);
            expect(publicPath.startsWith('/admin')).toBe(false);
            expect(publicPath === '/app' || publicPath.startsWith('/app/')).toBe(false);
            expect(publicPath.startsWith('/api')).toBe(false);
        }
    });
});
