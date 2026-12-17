/**
 * @file HTML /music для краулеров и карта сайта.
 * Hex-id опубликованной страницы отвечает 301 на slug. SPA остаётся в body.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import {
    injectPageMeta,
    renderHtmlPageMeta,
    type HtmlPageMeta,
} from '../../shared/pageMetaHtml';
import { collectionPublicPath, trackPublicPath } from '../../shared/musicSlug';
import MusicCollection, { type MusicCollectionDocument } from '../models/MusicCollection';
import MusicTrack, { type MusicTrackDocument } from '../models/MusicTrack';
import {
    backfillMusicSlugs,
    findPublishedCollectionByRef,
    findPublishedTrackByRef,
} from '../music/musicSlugs';
import { storedMediaVersion } from '../music/mediaVersion';
import { renderSitemapXml, sitemapDay, type SitemapEntry } from './sitemap';
import { SHARE_HEIGHT, SHARE_WIDTH } from './shareImage';

/** Заголовок каталога. Совпадает с MUSIC_PAGE_META на клиенте. */
const MUSIC_TITLE = 'Музыка — Тюленева 25';

/** Описание каталога и запасной вариант для неизвестных id. */
const MUSIC_DESCRIPTION = 'Записи музыкальной студии «Тюленева 25». Можно слушать без входа.';

const SITE_NAME = 'Тюленева 25';

interface IndexCache {
    filePath: string;
    mtimeMs: number;
    html: string;
}

let indexCache: IndexCache | null = null;

/**
 * Путь к собранному index.html. cwd API на VPS — current/server.
 * @returns Абсолютный путь
 */
export const defaultIndexHtmlPath = (): string => path.resolve(process.cwd(), '../dist/index.html');

/**
 * Читает index.html и держит его в памяти, пока не сменится mtime.
 * @param filePath Путь к файлу
 * @returns Содержимое
 */
export const readIndexHtml = (filePath: string): string => {
    const stat = fs.statSync(filePath);
    if (indexCache && indexCache.filePath === filePath && indexCache.mtimeMs === stat.mtimeMs) {
        return indexCache.html;
    }
    const html = fs.readFileSync(filePath, 'utf8');
    indexCache = { filePath, mtimeMs: stat.mtimeMs, html };
    return html;
};

/**
 * Сбрасывает кэш index.html. Нужен тестам, которые меняют файл.
 */
export const clearIndexHtmlCache = (): void => {
    indexCache = null;
};

/**
 * Origin без завершающего слэша.
 * @param webAppBaseUrl Базовый URL из настроек приложения
 * @returns Origin
 */
const originOf = (webAppBaseUrl: string): string => webAppBaseUrl.replace(/\/+$/, '');

/**
 * 301 на канонический путь. Query (`?from=share`) сохраняется, в canonical его нет.
 * @param req Запрос
 * @param res Ответ
 * @param canonicalPath Путь slug без query
 * @returns true, если редирект уже отправлен
 */
const redirectToCanonical = (req: Request, res: Response, canonicalPath: string): boolean => {
    if (req.path === canonicalPath) {
        return false;
    }
    const queryAt = req.originalUrl.indexOf('?');
    const query = queryAt === -1 ? '' : req.originalUrl.slice(queryAt);
    res.redirect(301, `${canonicalPath}${query}`);
    return true;
};

/**
 * Каркас meta каталога /music.
 * @param origin Продакшен-origin
 * @returns Meta без данных конкретной подборки
 */
const musicCatalogMeta = (origin: string): HtmlPageMeta => ({
    title: MUSIC_TITLE,
    description: MUSIC_DESCRIPTION,
    canonicalUrl: `${origin}/music`,
    ogType: 'website',
    locale: 'ru_RU',
    siteName: SITE_NAME,
    robots: 'index, follow',
    imageUrl: `${origin}/og-share.jpg`,
    imageWidth: SHARE_WIDTH,
    imageHeight: SHARE_HEIGHT,
    imageAlt: 'Тюленева 25 — музыка',
    twitterCard: 'summary_large_image',
    jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: MUSIC_TITLE,
        description: MUSIC_DESCRIPTION,
        url: `${origin}/music`,
        isPartOf: {
            '@type': 'WebSite',
            name: SITE_NAME,
            url: origin,
        },
    },
});

/**
 * Meta опубликованной подборки.
 * @param origin Продакшен-origin
 * @param doc Альбом или плейлист со slug
 * @returns Meta страницы
 */
const collectionMeta = (origin: string, doc: MusicCollectionDocument): HtmlPageMeta => {
    const kind = doc.type === 'album' ? 'Альбом' : 'Плейлист';
    const description = doc.description.trim()
        || `${kind} «${doc.title}». Записи студии «Тюленева 25».`;
    const imageUrl = doc.coverKey
        ? `${origin}/api/music/collections/${doc._id.toString()}/og.jpg?v=${storedMediaVersion(doc.coverVersion)}`
        : `${origin}/og-share.jpg`;
    const canonicalUrl = `${origin}${collectionPublicPath(doc.type, doc.slug || '')}`;
    return {
        title: `${doc.title} — ${SITE_NAME}`,
        description,
        canonicalUrl,
        ogType: doc.type === 'album' ? 'music.album' : 'music.playlist',
        locale: 'ru_RU',
        siteName: SITE_NAME,
        robots: 'index, follow',
        imageUrl,
        imageWidth: SHARE_WIDTH,
        imageHeight: SHARE_HEIGHT,
        imageAlt: doc.title,
        twitterCard: 'summary_large_image',
        extra: [{ property: 'music:musician', content: SITE_NAME }],
        jsonLd: {
            '@context': 'https://schema.org',
            '@type': doc.type === 'album' ? 'MusicAlbum' : 'MusicPlaylist',
            name: doc.title,
            description,
            url: canonicalUrl,
            image: imageUrl,
            byArtist: { '@type': 'MusicGroup', name: SITE_NAME },
        },
    };
};

/**
 * Meta опубликованной записи.
 * @param origin Продакшен-origin
 * @param track Запись со slug
 * @returns Meta страницы
 */
const trackMeta = (origin: string, track: MusicTrackDocument): HtmlPageMeta => {
    const description = track.description.trim()
        || track.credits.trim()
        || `Запись «${track.title}». Студия «Тюленева 25».`;
    const imageUrl = track.coverKey
        ? `${origin}/api/music/tracks/${track._id.toString()}/og.jpg?v=${storedMediaVersion(track.coverVersion)}`
        : `${origin}/og-share.jpg`;
    const canonicalUrl = `${origin}${trackPublicPath(track.slug || '')}`;
    return {
        title: `${track.title} — ${SITE_NAME}`,
        description,
        canonicalUrl,
        ogType: 'music.song',
        locale: 'ru_RU',
        siteName: SITE_NAME,
        robots: 'index, follow',
        imageUrl,
        imageWidth: SHARE_WIDTH,
        imageHeight: SHARE_HEIGHT,
        imageAlt: track.title,
        twitterCard: 'summary_large_image',
        extra: [{ property: 'music:musician', content: SITE_NAME }],
        jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'MusicRecording',
            name: track.title,
            description,
            url: canonicalUrl,
            image: imageUrl,
            byArtist: { '@type': 'MusicGroup', name: SITE_NAME },
        },
    };
};

interface MusicHtmlOptions {
    /** Origin для canonical и og:url. */
    webAppBaseUrl: string;
    /** Готовый HTML вместо файла. Так устроены тесты. */
    indexHtml?: string;
    /** Путь к dist/index.html. */
    indexHtmlPath?: string;
}

/**
 * Отдаёт index.html с подменённым head, 301 со старых id и sitemap.xml.
 * Неизвестный id и черновик — 200 и meta каталога, без названия черновика.
 * Сбой чтения базы — тот же index.html без подстановки, HTTP 200: SPA в браузере жива.
 * @param app Приложение Express
 * @param options Origin и источник HTML
 */
export const registerMusicHtmlRoutes = (app: Express, options: MusicHtmlOptions): void => {
    const origin = originOf(options.webAppBaseUrl);
    const indexHtmlPath = options.indexHtmlPath ?? defaultIndexHtmlPath();

    /**
     * Собранный SPA. null — файла нет, ответ уже не из чего собрать.
     * @returns HTML или null
     */
    const loadHtml = (): string | null => {
        if (options.indexHtml !== undefined) {
            return options.indexHtml;
        }
        try {
            return readIndexHtml(indexHtmlPath);
        } catch (err) {
            console.error('index.html for /music is missing:', err);
            return null;
        }
    };

    /**
     * Отдаёт HTML без кэша. Краулер и браузер получают один и тот же документ.
     * @param res Ответ
     * @param html Документ
     */
    const sendHtml = (res: Response, html: string) => {
        res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.status(200).type('html').send(html);
    };

    const send = async (res: Response, meta: HtmlPageMeta) => {
        const html = loadHtml();
        if (html === null) {
            res.status(500).type('text/plain').send('index.html is missing');
            return;
        }
        sendHtml(res, injectPageMeta(html, renderHtmlPageMeta(meta)));
    };

    /**
     * База не ответила. Отдаёт собранный index.html как есть, без данных из Mongo.
     * @param res Ответ
     */
    const sendPlainIndex = (res: Response) => {
        const html = loadHtml();
        if (html === null) {
            res.status(500).type('text/plain').send('index.html is missing');
            return;
        }
        sendHtml(res, html);
    };

    const failText = (res: Response, err: unknown, label: string) => {
        console.error(`${label} failed:`, err);
        if (!res.headersSent) {
            res.status(500).type('text/plain').send('music html failed');
        }
    };

    const failHtml = (res: Response, err: unknown, label: string) => {
        console.error(`${label} failed:`, err);
        if (!res.headersSent) {
            sendPlainIndex(res);
        }
    };

    /**
     * @route GET /music/sitemap.xml
     * @description Главная, каталог и опубликованные альбомы, плейлисты и записи.
     * Админка, /app и API сюда не входят.
     */
    app.get('/music/sitemap.xml', (_req, res) => {
        backfillMusicSlugs()
            .then(async () => {
                const [tracks, collections] = await Promise.all([
                    MusicTrack.find({ status: 'published', slug: { $type: 'string' } })
                        .select('slug updatedAt'),
                    MusicCollection.find({ status: 'published', slug: { $type: 'string' } })
                        .select('type slug updatedAt'),
                ]);
                const entries: SitemapEntry[] = [
                    { path: '/' },
                    { path: '/music' },
                ];
                for (const collection of collections) {
                    if (!collection.slug) {
                        continue;
                    }
                    entries.push({
                        path: collectionPublicPath(collection.type, collection.slug),
                        lastmod: sitemapDay(collection.updatedAt),
                    });
                }
                for (const track of tracks) {
                    if (!track.slug) {
                        continue;
                    }
                    entries.push({
                        path: trackPublicPath(track.slug),
                        lastmod: sitemapDay(track.updatedAt),
                    });
                }
                res.set('Cache-Control', 'no-cache');
                res.type('application/xml').send(renderSitemapXml(origin, entries));
            })
            .catch((err) => failText(res, err, 'Sitemap'));
    });

    /**
     * @route GET /music
     * @description Каталог: общий title и og:image 1200×630.
     */
    app.get('/music', (_req, res) => {
        send(res, musicCatalogMeta(origin)).catch((err) => failHtml(res, err, 'Music HTML'));
    });

    const serveCollection = (req: Request, res: Response, type: 'album' | 'playlist') => {
        const ref = String(req.params.id);
        backfillMusicSlugs()
            .then(() => findPublishedCollectionByRef(ref, type))
            .then((doc) => {
                if (!doc?.slug) {
                    return send(res, musicCatalogMeta(origin));
                }
                const canonicalPath = collectionPublicPath(type, doc.slug);
                if (redirectToCanonical(req, res, canonicalPath)) {
                    return undefined;
                }
                return send(res, collectionMeta(origin, doc));
            })
            .catch((err) => failHtml(res, err, `${type} HTML`));
    };

    /**
     * @route GET /music/album/:id
     * @description Slug отдаёт HTML. Hex-id опубликованного альбома — 301 на slug.
     * Черновик и неизвестный id — meta каталога, HTTP 200.
     */
    app.get('/music/album/:id', (req, res) => {
        serveCollection(req, res, 'album');
    });

    /**
     * @route GET /music/playlist/:id
     * @description Slug отдаёт HTML. Hex-id опубликованного плейлиста — 301 на slug.
     * Черновик и неизвестный id — meta каталога, HTTP 200.
     */
    app.get('/music/playlist/:id', (req, res) => {
        serveCollection(req, res, 'playlist');
    });

    const serveTrack = (req: Request, res: Response, ref: string) => {
        backfillMusicSlugs()
            .then(() => findPublishedTrackByRef(ref))
            .then((track) => {
                if (!track?.slug) {
                    return send(res, musicCatalogMeta(origin));
                }
                const canonicalPath = trackPublicPath(track.slug);
                if (redirectToCanonical(req, res, canonicalPath)) {
                    return undefined;
                }
                return send(res, trackMeta(origin, track));
            })
            .catch((err) => failHtml(res, err, 'Track HTML'));
    };

    /**
     * @route GET /music/track/:slug
     * @description Каноническая страница записи. Старый hex на этом пути тоже уходит 301 на slug.
     */
    app.get('/music/track/:slug', (req, res) => {
        serveTrack(req, res, String(req.params.slug));
    });

    /**
     * @route GET /music/:trackId
     * @description Старая ссылка /music/:id. Опубликованная запись — 301 на /music/track/:slug.
     * Неизвестная — meta каталога, HTTP 200.
     */
    app.get('/music/:trackId', (req, res) => {
        serveTrack(req, res, String(req.params.trackId));
    });
};
