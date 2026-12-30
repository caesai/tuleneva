/**
 * @file Альбомы и плейлисты: публичный каталог и правка admin и super_admin.
 * ZIP альбома — тот же префикс `/collections/:id`, только опубликованный альбом.
 */
import express, { type RequestHandler, type Response } from 'express';
import mongoose from 'mongoose';
import { createPresetRateLimiter } from '../auth/rateLimit';
import MusicCollection, { type MusicCollectionDocument } from '../models/MusicCollection';
import MusicTrack from '../models/MusicTrack';
import { isAdminLike } from '../auth/roleHelpers';
import type { ObjectStorage } from '../storage/objectStorage';
import { replaceCollectionTracks } from './collectionMembership';
import { COVER_MAX_BYTES } from './musicLimits';
import { sendShareJpeg } from '../seo/shareImage';
import { bumpMediaVersion, storedMediaVersion } from './mediaVersion';
import {
    acceptUploadedCover,
    coverObjectDigest,
    parseCoverPageWidth,
    sendCoverDisplay,
    sendCoverThumb,
} from './coverImage';
import { isVersionedMediaRequest, sendStoredObject } from './musicMedia';
import {
    nextCollectionCoverKey,
    referencedMediaKeys,
    releaseStagedObjects,
    rollbackUncommittedMedia,
    stageReplacement,
    type StagedObject,
} from './replaceMedia';
import {
    loadAlbumIndex,
    loadOrderedTracks,
    publicAlbumId,
    publishedTrackCount,
    toManageTrack,
    toPublicTrack,
} from './musicPresenter';
import { sendAlbumDownload } from './albumDownload';
import { parseCollectionText } from './musicValidation';
import { parseMultipart } from './parseMultipart';
import {
    backfillMusicSlugs,
    ensureCollectionSlug,
    findCollectionByRef,
} from './musicSlugs';

interface CollectionRouteOptions {
    /** Цепочка admin / super_admin. */
    admin: RequestHandler[];
    /** JWT по желанию: черновик видит admin и super_admin. */
    optionalAuthenticate: RequestHandler;
    /** null, пока бакет не настроен. */
    objectStorage: ObjectStorage | null;
    /**
     * Хранилище не настроено.
     * @param res Ответ
     * @returns true, если ответили 503
     */
    rejectIfNoStorage: (res: Response) => boolean;
}

/**
 * Express 5 отдаёт param строкой или массивом.
 * @param value Параметр маршрута
 * @returns Одна строка
 */
const routeParam = (value: string | string[] | undefined): string => {
    if (Array.isArray(value)) {
        return value[0] ?? '';
    }
    return value ?? '';
};

/**
 * Черновик подборки скрыт от всех, кроме admin и super_admin.
 * @param collection Документ или null
 * @param role Роль зрителя
 * @returns Документ, который можно показать
 */
const visibleCollection = (
    collection: MusicCollectionDocument | null,
    role?: string | null,
): MusicCollectionDocument | null => {
    if (!collection) {
        return null;
    }
    if (collection.status !== 'published' && !isAdminLike(role)) {
        return null;
    }
    return collection;
};

/**
 * Карточка без состава.
 * @param collection Документ
 * @param trackCount Сколько записей считать
 * @returns Поля списка
 */
const toCard = (collection: MusicCollectionDocument, trackCount: number) => ({
    id: String(collection._id),
    type: collection.type,
    title: collection.title,
    description: collection.description ? collection.description : null,
    hasCover: Boolean(collection.coverKey),
    coverVersion: storedMediaVersion(collection.coverVersion),
    trackCount,
    publishedAt: collection.publishedAt ? collection.publishedAt.toISOString() : null,
    slug: collection.slug ?? null,
});

/**
 * Подборка вместе с записями в её порядке.
 * @param collection Документ
 * @param forAdmin Черновики записей тоже
 * @returns Карточка и состав
 */
const presentCollection = async (
    collection: MusicCollectionDocument,
    forAdmin: boolean,
    digests?: { storage: ObjectStorage | null },
) => {
    const tracks = await loadOrderedTracks(collection.trackIds, !forAdmin);
    const albumIndex = await loadAlbumIndex();
    const bodyTracks = tracks.map((track) => {
        if (forAdmin) {
            return toManageTrack(track, albumIndex.get(String(track._id)) ?? null);
        }
        const albumId = collection.type === 'album' && collection.status === 'published'
            ? String(collection._id)
            : publicAlbumId(albumIndex, String(track._id));
        return toPublicTrack(track, albumId);
    });
    let responseTracks: Array<typeof bodyTracks[number] & { coverDigest?: string | null }> = bodyTracks;
    let coverDigest: string | null | undefined;
    if (digests) {
        const [collectionDigest, trackDigests] = await Promise.all([
            coverObjectDigest(
                digests.storage,
                collection.coverKey,
                storedMediaVersion(collection.coverVersion),
            ),
            Promise.all(tracks.map((track) => coverObjectDigest(
                digests.storage,
                track.coverKey,
                storedMediaVersion(track.coverVersion),
            ))),
        ]);
        coverDigest = collectionDigest;
        responseTracks = bodyTracks.map((card, index) => ({
            ...card,
            coverDigest: trackDigests[index] ?? null,
        }));
    }
    return {
        ...toCard(collection, responseTracks.length),
        ...(digests ? { coverDigest: coverDigest ?? null } : {}),
        ...(forAdmin
            ? {
                status: collection.status,
                createdAt: collection.createdAt ? collection.createdAt.toISOString() : null,
                updatedAt: collection.updatedAt ? collection.updatedAt.toISOString() : null,
            }
            : {}),
        tracks: responseTracks,
    };
};

/**
 * Вешает маршруты подборок на роутер музыки.
 * @param router Роутер /api/music
 * @param options Auth и хранилище
 */
export const registerCollectionRoutes = (
    router: express.Router,
    {
        admin,
        optionalAuthenticate,
        objectStorage,
        rejectIfNoStorage,
    }: CollectionRouteOptions,
) => {
    /**
     * Частота ZIP по IP. Новый роутер — новый счётчик, тесты не делят окно.
     * Слот «один архив за раз» живёт отдельно и не пускает параллельную сборку.
     */
    const albumDownloadLimit = createPresetRateLimiter('albumDownload');

    /**
     * @route GET /api/music/catalog
     * @description Опубликованные альбомы и плейлисты и синглы без опубликованной подборки.
     */
    router.get('/catalog', async (_req, res) => {
        await backfillMusicSlugs();
        const [collections, tracks] = await Promise.all([
            MusicCollection.find({ status: 'published' }).sort({ publishedAt: -1, createdAt: -1 }),
            MusicTrack.find({ status: 'published' }).sort({ publishedAt: -1, createdAt: -1 }),
        ]);
        const publishedIds = new Set(tracks.map((track) => String(track._id)));
        const used = new Set<string>();
        for (const collection of collections) {
            for (const trackId of collection.trackIds) {
                used.add(String(trackId));
            }
        }
        const albumIndex = await loadAlbumIndex();
        res.json({
            collections: collections.map((collection) => (
                toCard(collection, publishedTrackCount(collection, publishedIds))
            )),
            singles: tracks
                .filter((track) => !used.has(String(track._id)))
                .map((track) => toPublicTrack(track, publicAlbumId(albumIndex, String(track._id)))),
        });
    });

    /**
     * @route GET /api/music/admin/collections
     * @description Все подборки, включая черновики и черновики записей.
     * @access admin / super_admin
     */
    router.get('/admin/collections', ...admin, async (_req, res) => {
        const collections = await MusicCollection.find().sort({ updatedAt: -1 });
        const body = await Promise.all(collections.map((collection) => presentCollection(collection, true)));
        res.json({ collections: body });
    });

    /**
     * @route POST /api/music/admin/collections
     * @description Черновик альбома или плейлиста. Обложка — отдельной правкой.
     * @access admin / super_admin
     */
    router.post('/admin/collections', ...admin, async (req, res) => {
        const text = parseCollectionText(req.body ?? {});
        if (!text.ok) {
            res.status(400).json({ message: text.message });
            return;
        }
        const type = req.body?.type === 'album' || req.body?.type === 'playlist' ? req.body.type : null;
        if (!type) {
            res.status(400).json({ message: 'Нужен тип: альбом или плейлист.' });
            return;
        }
        const collection = await MusicCollection.create({
            type,
            title: text.value.title,
            description: text.value.description,
            status: 'draft',
            trackIds: [],
            createdBy: req.dbUser!._id,
            updatedBy: req.dbUser!._id,
        });
        res.status(201).json({ collection: await presentCollection(collection, true) });
    });

    /**
     * @route GET /api/music/collections/:id
     * @description Опубликованная подборка. Черновик — 404 всем, кроме admin и super_admin.
     * Параметр — ObjectId или slug. Для slug передайте `?type=album` или `?type=playlist`,
     * если такая строка есть и у альбома, и у плейлиста.
     */
    router.get('/collections/:id', optionalAuthenticate, async (req, res) => {
        await backfillMusicSlugs();
        const rawType = req.query.type;
        const type = rawType === 'album' || rawType === 'playlist' ? rawType : undefined;
        const collection = visibleCollection(
            await findCollectionByRef(routeParam(req.params.id), type),
            req.dbUser?.role,
        );
        if (!collection) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const forAdmin = collection.status !== 'published' && isAdminLike(req.dbUser?.role);
        res.json({
            collection: await presentCollection(collection, forAdmin, { storage: objectStorage }),
        });
    });

    /**
     * @route PATCH /api/music/admin/collections/:id
     * @description Название, описание и необязательная новая обложка.
     * @access admin / super_admin
     */
    router.patch('/admin/collections/:id', ...admin, async (req, res) => {
        if (!mongoose.Types.ObjectId.isValid(routeParam(req.params.id))) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const collection = await MusicCollection.findById(routeParam(req.params.id));
        if (!collection) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        let parsed;
        try {
            parsed = await parseMultipart(req, COVER_MAX_BYTES);
        } catch (err) {
            const tooBig = err instanceof Error && err.message === 'FILE_TOO_LARGE';
            res.status(tooBig ? 413 : 400).json({
                message: tooBig ? 'Обложка больше 2 МБ.' : 'Не удалось прочитать форму.',
            });
            return;
        }
        const text = parseCollectionText({
            title: parsed.fields.title ?? collection.title,
            description: parsed.fields.description ?? collection.description,
        });
        if (!text.ok) {
            res.status(400).json({ message: text.message });
            return;
        }
        if (parsed.fields.type && parsed.fields.type !== collection.type) {
            res.status(400).json({ message: 'Тип альбома или плейлиста не меняется.' });
            return;
        }
        let nextCover: {
            extension: 'jpg' | 'png' | 'webp';
            contentType: string;
            body: Buffer;
        } | null = null;
        if (parsed.files.cover) {
            if (rejectIfNoStorage(res) || !objectStorage) {
                return;
            }
            const checked = await acceptUploadedCover(parsed.files.cover.buffer);
            if (!checked.ok) {
                res.status(400).json({ message: checked.message });
                return;
            }
            nextCover = checked.cover;
        }
        const staged: StagedObject[] = [];
        try {
            if (nextCover && objectStorage) {
                const nextVersion = bumpMediaVersion(collection.coverVersion);
                const nextKey = nextCollectionCoverKey(
                    String(collection._id),
                    nextVersion,
                    nextCover.extension,
                    collection.coverKey,
                );
                await stageReplacement(
                    objectStorage,
                    staged,
                    nextKey,
                    collection.coverKey ?? null,
                    nextCover.body,
                    nextCover.contentType,
                );
                collection.coverKey = nextKey;
                collection.coverContentType = nextCover.contentType;
                collection.coverVersion = nextVersion;
            }
            collection.title = text.value.title;
            collection.description = text.value.description;
            collection.updatedBy = req.dbUser!._id;
            await collection.save();
            if (staged.length > 0 && objectStorage) {
                await releaseStagedObjects(
                    objectStorage,
                    staged,
                    referencedMediaKeys(collection.coverKey),
                );
            }
            res.json({ collection: await presentCollection(collection, true) });
        } catch (err) {
            console.error('Collection update failed:', err);
            if (objectStorage) {
                await rollbackUncommittedMedia(objectStorage, staged, async () => {
                    const fresh = await MusicCollection.findById(collection._id);
                    return referencedMediaKeys(fresh?.coverKey);
                });
            }
            if (!res.headersSent) {
                res.status(500).json({ message: 'Не удалось обновить подборку.' });
            }
        }
    });

    /**
     * @route PUT /api/music/admin/collections/:id/tracks
     * @description Новый порядок. В альбоме запись уходит из прежнего альбома.
     * @access admin / super_admin
     */
    router.put('/admin/collections/:id/tracks', ...admin, async (req, res) => {
        if (!mongoose.Types.ObjectId.isValid(routeParam(req.params.id))) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const collection = await MusicCollection.findById(routeParam(req.params.id));
        if (!collection) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const replaced = await replaceCollectionTracks(collection, req.body?.trackIds);
        if (!replaced.ok) {
            res.status(400).json({ message: replaced.message });
            return;
        }
        collection.updatedBy = req.dbUser!._id;
        await collection.save();
        res.json({ collection: await presentCollection(collection, true) });
    });

    /**
     * @route POST /api/music/admin/collections/:id/publish
     * @description Явная публикация.
     * @access admin / super_admin
     */
    router.post('/admin/collections/:id/publish', ...admin, async (req, res) => {
        if (!mongoose.Types.ObjectId.isValid(routeParam(req.params.id))) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const collection = await MusicCollection.findById(routeParam(req.params.id));
        if (!collection) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        collection.status = 'published';
        if (!collection.publishedAt) {
            collection.publishedAt = new Date();
        }
        collection.updatedBy = req.dbUser!._id;
        await collection.save();
        await ensureCollectionSlug(collection);
        res.json({ collection: await presentCollection(collection, true) });
    });

    /**
     * @route POST /api/music/admin/collections/:id/unpublish
     * @description Снова черновик.
     * @access admin / super_admin
     */
    router.post('/admin/collections/:id/unpublish', ...admin, async (req, res) => {
        if (!mongoose.Types.ObjectId.isValid(routeParam(req.params.id))) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const collection = await MusicCollection.findById(routeParam(req.params.id));
        if (!collection) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        collection.status = 'draft';
        collection.publishedAt = null;
        collection.updatedBy = req.dbUser!._id;
        await collection.save();
        res.json({ collection: await presentCollection(collection, true) });
    });

    /**
     * @route DELETE /api/music/admin/collections/:id
     * @description Удаляет подборку и обложку. Записи остаются.
     * @access admin / super_admin
     */
    router.delete('/admin/collections/:id', ...admin, async (req, res) => {
        if (!mongoose.Types.ObjectId.isValid(routeParam(req.params.id))) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const collection = await MusicCollection.findById(routeParam(req.params.id));
        if (!collection) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        if (objectStorage && collection.coverKey) {
            await objectStorage.delete(collection.coverKey).catch((err) => {
                console.error('Collection cover delete failed:', err);
            });
        }
        await collection.deleteOne();
        res.json({ deleted: true });
    });

    /**
     * @route GET /api/music/collections/:id/download
     * @description ZIP опубликованного альбома. Черновик, плейлист и пустой состав — 404.
     * В каждом MP3 те же ID3, что у скачивания записи. Ответ не кэшируется.
     * Успех пишет download на каждую отданную запись.
     */
    router.get('/collections/:id/download', albumDownloadLimit, optionalAuthenticate, async (req, res) => {
        await sendAlbumDownload(req, res, objectStorage, routeParam(req.params.id));
    });

    /**
     * @route GET /api/music/collections/:id/cover
     * @description Обложка. Черновик — admin и super_admin.
     */
    router.get('/collections/:id/cover', optionalAuthenticate, async (req, res) => {
        if (!mongoose.Types.ObjectId.isValid(routeParam(req.params.id))) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const collection = visibleCollection(
            await MusicCollection.findById(routeParam(req.params.id)),
            req.dbUser?.role,
        );
        if (!collection?.coverKey) {
            res.status(404).json({ message: 'Файл не найден.' });
            return;
        }
        if (!objectStorage) {
            rejectIfNoStorage(res);
            return;
        }
        try {
            await sendStoredObject(
                req,
                res,
                objectStorage,
                collection.coverKey,
                collection.coverContentType || 'application/octet-stream',
                collection.status === 'published',
                'cover.jpg',
            );
        } catch (err) {
            console.error('Collection cover failed:', err);
            if (!res.headersSent) {
                res.status(500).json({ message: 'Не удалось отдать файл.' });
            }
        }
    });

    /**
     * @route GET /api/music/collections/:id/thumb
     * @description Квадрат для списка. Собирается из сохранённой обложки, в том числе старой полной.
     * Черновик — admin и super_admin. `?v=` кэшируется так же, как у обложки.
     */
    router.get('/collections/:id/thumb', optionalAuthenticate, async (req, res) => {
        if (!mongoose.Types.ObjectId.isValid(routeParam(req.params.id))) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const collection = visibleCollection(
            await MusicCollection.findById(routeParam(req.params.id)),
            req.dbUser?.role,
        );
        if (!collection?.coverKey) {
            res.status(404).json({ message: 'Файл не найден.' });
            return;
        }
        if (!objectStorage) {
            rejectIfNoStorage(res);
            return;
        }
        try {
            const sent = await sendCoverThumb(
                req,
                res,
                objectStorage,
                collection.coverKey,
                storedMediaVersion(collection.coverVersion),
                collection.status === 'published',
            );
            if (!sent && !res.headersSent) {
                res.status(404).json({ message: 'Файл не найден.' });
            }
        } catch (err) {
            console.error('Collection cover thumb failed:', err);
            if (!res.headersSent) {
                res.status(500).json({ message: 'Не удалось собрать превью.' });
            }
        }
    });

    /**
     * @route GET /api/music/collections/:id/display
     * @description WebP для героя страницы. `w` — 960 или 1200, без `w` — 960.
     * Черновик — admin и super_admin. Полный `/cover` и `og.jpg` не подменяются.
     */
    router.get('/collections/:id/display', optionalAuthenticate, async (req, res) => {
        const width = parseCoverPageWidth(req.query.w);
        if (!width) {
            res.status(400).json({ message: 'Неизвестная ширина кадра.' });
            return;
        }
        if (!mongoose.Types.ObjectId.isValid(routeParam(req.params.id))) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const collection = visibleCollection(
            await MusicCollection.findById(routeParam(req.params.id)),
            req.dbUser?.role,
        );
        if (!collection?.coverKey) {
            res.status(404).json({ message: 'Файл не найден.' });
            return;
        }
        if (!objectStorage) {
            rejectIfNoStorage(res);
            return;
        }
        try {
            const sent = await sendCoverDisplay(
                req,
                res,
                objectStorage,
                collection.coverKey,
                storedMediaVersion(collection.coverVersion),
                width,
                collection.status === 'published',
            );
            if (!sent && !res.headersSent) {
                res.status(404).json({ message: 'Файл не найден.' });
            }
        } catch (err) {
            console.error('Collection cover display failed:', err);
            if (!res.headersSent) {
                res.status(500).json({ message: 'Не удалось собрать кадр.' });
            }
        }
    });

    /**
     * @route GET /api/music/collections/:id/og.jpg
     * @description JPEG 1200×630 для og:image. Только опубликованная подборка с обложкой.
     * Краулер не авторизуется, черновик отвечает 404.
     */
    router.get('/collections/:id/og.jpg', async (req, res) => {
        if (!mongoose.Types.ObjectId.isValid(routeParam(req.params.id))) {
            res.status(404).json({ message: 'Подборка не найдена.' });
            return;
        }
        const collection = await MusicCollection.findById(routeParam(req.params.id));
        if (!collection || collection.status !== 'published' || !collection.coverKey) {
            res.status(404).json({ message: 'Файл не найден.' });
            return;
        }
        if (!objectStorage) {
            rejectIfNoStorage(res);
            return;
        }
        try {
            const version = storedMediaVersion(collection.coverVersion);
            const sent = await sendShareJpeg(
                res,
                objectStorage,
                collection.coverKey,
                `${collection.coverKey}:${version}`,
                isVersionedMediaRequest(req.query),
            );
            if (!sent && !res.headersSent) {
                res.status(404).json({ message: 'Файл не найден.' });
            }
        } catch (err) {
            console.error('Collection share image failed:', err);
            if (!res.headersSent) {
                res.status(500).json({ message: 'Не удалось собрать превью.' });
            }
        }
    });
};
