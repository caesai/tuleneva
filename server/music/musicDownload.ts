/**
 * @file Скачивание MP3 с ID3v2 из текущих полей записи.
 * Байты в хранилище не переписываются: `/audio` остаётся потоком исходника.
 * Ответ не кэшируется, поэтому правка названия или обложки видна сразу.
 * Успешная отдача опубликованной записи пишет событие download и не роняет файл, если запись не удалась.
 * Тот же сборщик тегов кормит ZIP альбома: байты одной записи не зависят от того, скачали её отдельно или в архиве.
 */
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { contentDispositionAttachment } from '../../shared/musicDownload';
import { isAdminLike } from '../auth/roleHelpers';
import MusicCollection, { type MusicCollectionDocument } from '../models/MusicCollection';
import MusicTrack, { type MusicTrackDocument } from '../models/MusicTrack';
import type { ObjectStorage } from '../storage/objectStorage';
import { embedId3v2, type Id3Cover } from './id3';
import { recordTrackDownload } from './musicEvents';
import { detectCover } from './musicValidation';

/**
 * Первая строка query, если Express отдал массив.
 * @param value Значение query
 * @returns Строка или пусто
 */
const queryString = (value: unknown): string => {
    if (typeof value === 'string') {
        return value;
    }
    if (Array.isArray(value) && typeof value[0] === 'string') {
        return value[0];
    }
    return '';
};

/**
 * Читает объект целиком.
 * @param storage Хранилище
 * @param key Ключ
 * @returns Байты или null
 */
const readObjectBuffer = async (
    storage: ObjectStorage,
    key: string,
): Promise<Buffer | null> => {
    const opened = await storage.open(key);
    if (!opened) {
        return null;
    }
    const chunks: Buffer[] = [];
    try {
        for await (const chunk of opened.stream) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
    } catch (err) {
        opened.stream.destroy();
        throw err;
    }
    return Buffer.concat(chunks);
};

/**
 * Готовит кадр APIC. JPEG и PNG кладутся как есть, WebP становится JPEG.
 * Битый файл не роняет скачивание: вызывающий код оставляет тег без картинки.
 * @param body Сохранённая обложка
 * @returns Кадр или null
 */
export const coverBytesForApic = async (body: Buffer): Promise<Id3Cover | null> => {
    const kind = detectCover(body);
    if (!kind) {
        return null;
    }
    if (kind.contentType === 'image/png' || kind.contentType === 'image/jpeg') {
        return { mime: kind.contentType, bytes: body };
    }
    try {
        const jpeg = await sharp(body, { failOn: 'none' }).rotate().jpeg({ quality: 80 }).toBuffer();
        if (!jpeg.length || detectCover(jpeg)?.contentType !== 'image/jpeg') {
            return null;
        }
        return { mime: 'image/jpeg', bytes: jpeg };
    } catch {
        return null;
    }
};

/**
 * Черновик виден admin и super_admin.
 * @param status Статус записи или подборки
 * @param role Роль зрителя
 * @returns true, если кадр и название можно отдать
 */
const canSee = (status: 'draft' | 'published', role?: string | null): boolean => (
    status === 'published' || isAdminLike(role)
);

/**
 * Обложка по ключу. Ошибка чтения не прерывает MP3.
 * @param storage Хранилище
 * @param key Ключ или пусто
 * @returns Кадр или null
 */
const loadCover = async (
    storage: ObjectStorage,
    key: string | null | undefined,
): Promise<Id3Cover | null> => {
    if (!key) {
        return null;
    }
    try {
        const body = await readObjectBuffer(storage, key);
        if (!body) {
            return null;
        }
        return await coverBytesForApic(body);
    } catch (err) {
        console.error('Music download cover skipped:', err);
        return null;
    }
};

/**
 * Альбом записи. Если она каким-то образом в двух, предпочтение у опубликованного.
 * @param trackId Запись
 * @returns Альбом или null
 */
const findAlbum = async (trackId: mongoose.Types.ObjectId): Promise<MusicCollectionDocument | null> => {
    const albums = await MusicCollection.find({ type: 'album', trackIds: trackId });
    return albums.find((album) => album.status === 'published') ?? albums[0] ?? null;
};

/**
 * Номер дорожки в альбоме. У опубликованного альбома черновики в счёт не входят:
 * так номер совпадает со страницей альбома.
 * @param album Альбом
 * @param track Запись
 * @returns `2/10` или null
 */
const trackNumberLabel = async (
    album: MusicCollectionDocument,
    track: MusicTrackDocument,
): Promise<string | null> => {
    const ids = album.trackIds.map((id) => String(id));
    let order = ids;
    if (album.status === 'published' && track.status === 'published') {
        const published = await MusicTrack.find({
            _id: { $in: album.trackIds },
            status: 'published',
        }).select('_id');
        const visible = new Set(published.map((item) => String(item._id)));
        order = ids.filter((id) => visible.has(id));
    }
    const index = order.indexOf(String(track._id));
    if (index < 0) {
        return null;
    }
    return `${index + 1}/${order.length}`;
};

/**
 * Обложка подборки из `?from=`, если гость её видит и запись в неё входит.
 * @param storage Хранилище
 * @param track Запись
 * @param fromId Id из query
 * @param role Роль
 * @returns Кадр или null
 */
const coverFromCollection = async (
    storage: ObjectStorage,
    track: MusicTrackDocument,
    fromId: string,
    role?: string | null,
): Promise<Id3Cover | null> => {
    if (!mongoose.Types.ObjectId.isValid(fromId)) {
        return null;
    }
    const collection = await MusicCollection.findById(fromId);
    if (!collection || !canSee(collection.status, role) || !collection.coverKey) {
        return null;
    }
    const member = collection.trackIds.some((id) => String(id) === String(track._id));
    if (!member) {
        return null;
    }
    return loadCover(storage, collection.coverKey);
};

/** Уже выбранный альбом, чтобы не искать его второй раз. */
interface PrepareTrackDownloadOptions {
    /** Роль зрителя. Пусто — как гость. */
    role?: string | null;
    /** Id подборки из `?from=`. Пустая строка — не подмешивать чужую обложку. */
    fromId?: string;
    /**
     * Не искать альбом по записи, взять `album`.
     * Архив альбома передаёт свою подборку и не смотрит на другие.
     */
    lookupAlbum?: boolean;
    /** Альбом, если `lookupAlbum` выключен. */
    album?: MusicCollectionDocument | null;
}

/** MP3 с ID3 и номер дорожки, который уже вписан в тег. */
export interface PreparedTrackDownload {
    /** Файл для отдачи или для записи во временный каталог архива. */
    body: Buffer;
    /** `2/10` или null, если альбом не виден. */
    trackNumber: string | null;
}

/**
 * Собирает MP3 с теми же ID3v2.3, что одиночное скачивание.
 * Своя обложка, иначе кадр `?from=`, иначе обложка видимого альбома.
 * @param storage Хранилище
 * @param track Запись, которую зрителю уже можно отдать
 * @param options Альбом и запасная обложка
 * @returns Файл или null, если аудио нет в хранилище
 */
export const prepareTrackDownload = async (
    storage: ObjectStorage,
    track: MusicTrackDocument,
    options: PrepareTrackDownloadOptions = {},
): Promise<PreparedTrackDownload | null> => {
    const audio = await readObjectBuffer(storage, track.audioKey);
    if (!audio) {
        return null;
    }
    const role = options.role;
    const album = options.lookupAlbum === false
        ? (options.album ?? null)
        : await findAlbum(track._id);
    const albumVisible = Boolean(album && canSee(album.status, role));
    let cover: Id3Cover | null = null;
    if (track.coverKey) {
        cover = await loadCover(storage, track.coverKey);
    }
    if (!cover && options.fromId) {
        cover = await coverFromCollection(storage, track, options.fromId, role);
    }
    if (!cover && albumVisible && album?.coverKey) {
        cover = await loadCover(storage, album.coverKey);
    }
    const trackNumber = albumVisible && album ? await trackNumberLabel(album, track) : null;
    return {
        body: embedId3v2(audio, {
            title: track.title,
            artist: track.credits,
            album: albumVisible ? album?.title : null,
            trackNumber,
            cover,
        }),
        trackNumber,
    };
};

/**
 * @route GET /api/music/tracks/:id/download
 * @description MP3 с актуальными ID3v2: название, исполнитель, обложка, альбом и номер.
 * Своя обложка, иначе кадр подборки из `?from=` (как в строке списка), иначе обложка альбома.
 * Нет картинки — файл всё равно отдаётся. Исходный объект и прослушивания не меняются.
 * Успешная отдача опубликованной записи пишет `download` в `music_events`.
 * Черновик, 404 и ошибка сборки событие не пишут. Сбой записи события файл не отменяет.
 * @param req Запрос
 * @param res Ответ
 * @param storage Хранилище или null
 * @param trackId ObjectId записи
 */
export const sendTrackDownload = async (
    req: Request,
    res: Response,
    storage: ObjectStorage | null,
    trackId: string,
): Promise<void> => {
    if (!mongoose.Types.ObjectId.isValid(trackId)) {
        res.status(404).json({ message: 'Запись не найдена.' });
        return;
    }
    const track = await MusicTrack.findById(trackId);
    if (!track || !canSee(track.status, req.dbUser?.role)) {
        res.status(404).json({ message: 'Запись не найдена.' });
        return;
    }
    if (!storage) {
        res.status(503).json({
            message: 'Хранилище файлов не настроено. Задайте OBJECT_STORAGE_DRIVER и параметры бакета.',
        });
        return;
    }
    try {
        const prepared = await prepareTrackDownload(storage, track, {
            role: req.dbUser?.role,
            fromId: queryString(req.query.from),
        });
        if (!prepared) {
            res.status(404).json({ message: 'Файл не найден.' });
            return;
        }
        const { body } = prepared;
        if (track.status === 'published') {
            await recordTrackDownload(String(track._id), req.dbUser?._id ?? null);
        }
        res.status(200);
        res.set('Content-Type', 'audio/mpeg');
        res.set('Content-Length', String(body.length));
        res.set('Content-Disposition', contentDispositionAttachment(track.title));
        res.set('Cache-Control', 'private, no-store');
        res.set('X-Content-Type-Options', 'nosniff');
        res.send(body);
    } catch (err) {
        console.error('Music download failed:', err);
        if (!res.headersSent) {
            res.status(500).json({ message: 'Не удалось отдать файл.' });
        }
    }
};
