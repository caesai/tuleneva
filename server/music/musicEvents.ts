/**
 * @file Приём анонимных событий /music и сводка для admin и super_admin.
 * Лимит частоты помнит IP только в памяти процесса. В коллекцию адрес не попадает.
 * Скачивание пишет сервер сам, когда опубликованный MP3 уже собран.
 */
import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import mongoose from 'mongoose';
import {
    MUSIC_EVENT_DEDUPE_MS,
    type MusicEventType,
    sanitizeMusicSource,
} from '../../shared/musicListen';
import {
    MusicEventRequestSchema,
    MusicEventResponseSchema,
    MusicStatsResponseSchema,
} from '../../shared/contracts/music';
import {
    dayBucketsForRange,
    formatMusicDayLabel,
    formatMusicMonthLabel,
    monthSpanKeys,
    moscowDayKey,
    moscowMonthKey,
    resolveMusicStatsRange,
} from '../../shared/musicStats';
import MusicCollection from '../models/MusicCollection';
import MusicEvent from '../models/MusicEvent';
import MusicTrack from '../models/MusicTrack';
import { loadAlbumIndex } from './musicPresenter';

/**
 * Приводит id к нижнему регистру или к null.
 * @param value Поле тела
 * @returns Id или null
 */
const cleanId = (value: string | null | undefined): string | null => {
    if (!value) {
        return null;
    }
    return value.toLowerCase();
};

/**
 * Проверяет, что переданные id — опубликованные сущности нужного вида.
 * Лишний или черновой id отклоняет всё событие, чтобы в сводку не попадал мусор.
 * @param type Событие
 * @param trackId Запись или null
 * @param albumId Альбом или null
 * @param playlistId Плейлист или null
 * @returns Цели, которые можно писать, или null
 */
const publishedTarget = async (
    type: MusicEventType,
    trackId: string | null,
    albumId: string | null,
    playlistId: string | null,
): Promise<{ trackId: string | null; albumId: string | null; playlistId: string | null } | null> => {
    const [track, album, playlist] = await Promise.all([
        trackId && mongoose.Types.ObjectId.isValid(trackId) ? MusicTrack.findById(trackId) : null,
        albumId && mongoose.Types.ObjectId.isValid(albumId) ? MusicCollection.findById(albumId) : null,
        playlistId && mongoose.Types.ObjectId.isValid(playlistId) ? MusicCollection.findById(playlistId) : null,
    ]);
    const trackOk = Boolean(track && track.status === 'published');
    const albumOk = Boolean(album && album.type === 'album' && album.status === 'published');
    const playlistOk = Boolean(playlist && playlist.type === 'playlist' && playlist.status === 'published');
    if (trackId && !trackOk) {
        return null;
    }
    if (albumId && !albumOk) {
        return null;
    }
    if (playlistId && !playlistOk) {
        return null;
    }
    if (type === 'share') {
        if (!trackOk && !albumOk && !playlistOk) {
            return null;
        }
    } else if (!trackOk || !trackId) {
        return null;
    }
    return {
        trackId: trackOk ? trackId : null,
        albumId: albumOk ? albumId : null,
        playlistId: playlistOk ? playlistId : null,
    };
};

/**
 * Повтор внутри окна не пишем. Прослушивание схлопывается по записи,
 * шаринг — по всему набору целей.
 * @param type Событие
 * @param sessionId Анонимная сессия
 * @param target Уже проверенные id
 * @returns true, если такое событие уже есть
 */
const isDuplicate = async (
    type: MusicEventType,
    sessionId: string,
    target: { trackId: string | null; albumId: string | null; playlistId: string | null },
): Promise<boolean> => {
    const since = new Date(Date.now() - MUSIC_EVENT_DEDUPE_MS);
    const filter: Record<string, unknown> = {
        sessionId,
        type,
        createdAt: { $gte: since },
        trackId: target.trackId,
    };
    if (type === 'share') {
        filter.albumId = target.albumId;
        filter.playlistId = target.playlistId;
    }
    return Boolean(await MusicEvent.exists(filter));
};

/**
 * sendBeacon шлёт строку как text/plain. Глобальный json-парсер её не читает.
 * @param req Запрос
 * @param res Ответ
 * @param next Дальше, когда тело — объект
 */
export const parsePlainMusicEvent: RequestHandler = (req, res, next) => {
    if (typeof req.body !== 'string') {
        next();
        return;
    }
    try {
        req.body = req.body ? JSON.parse(req.body) : {};
    } catch {
        res.status(400).json({ message: 'Некорректное событие.' });
        return;
    }
    next();
};

/**
 * Пишет одно событие или отвечает, что это повтор.
 * @route POST /api/music/events
 * @param req Тело события и, по желанию, JWT участника
 * @param res 200 записали или схлопнули, 400 тело, 404 нет опубликованной цели
 */
export const postMusicEvent = async (req: Request, res: Response): Promise<void> => {
    const parsed = MusicEventRequestSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ message: 'Некорректное событие.' });
        return;
    }
    const type = parsed.data.type;
    const sessionId = parsed.data.sessionId.toLowerCase();
    const trackId = cleanId(parsed.data.trackId);
    const albumId = cleanId(parsed.data.albumId);
    const playlistId = cleanId(parsed.data.playlistId);
    let source: string | null = null;
    if (parsed.data.source != null && parsed.data.source.trim() !== '') {
        source = sanitizeMusicSource(parsed.data.source);
        if (!source) {
            res.status(400).json({ message: 'Некорректное событие.' });
            return;
        }
    }
    if ((type === 'play_start' || type === 'play_complete') && !trackId) {
        res.status(400).json({ message: 'Некорректное событие.' });
        return;
    }
    if (type === 'share' && !trackId && !albumId && !playlistId) {
        res.status(400).json({ message: 'Некорректное событие.' });
        return;
    }
    try {
        const target = await publishedTarget(type, trackId, albumId, playlistId);
        if (!target) {
            res.status(404).json({ message: 'Не найдено.' });
            return;
        }
        if (await isDuplicate(type, sessionId, target)) {
            res.json(MusicEventResponseSchema.parse({ recorded: false, deduped: true }));
            return;
        }
        await MusicEvent.create({
            type,
            sessionId,
            trackId: target.trackId,
            albumId: target.albumId,
            playlistId: target.playlistId,
            source,
            userId: req.dbUser?._id ?? null,
        });
        res.json(MusicEventResponseSchema.parse({ recorded: true }));
    } catch (err) {
        console.error('Music event failed:', err);
        res.status(500).json({ message: 'Не удалось записать событие.' });
    }
};

/**
 * Пишет скачивание опубликованной записи.
 * Ошибка базы не должна срывать уже собранный файл: вызывающий код всё равно отдаёт MP3.
 * Повтор не схлопывается. Сессия случайная: у ссылки нет id браузера, адрес в документ не пишется.
 * @param trackId Опубликованная запись
 * @param userId Участник, если в запросе был живой JWT, иначе null
 */
export const recordTrackDownload = async (
    trackId: string,
    userId?: mongoose.Types.ObjectId | null,
): Promise<void> => {
    try {
        await MusicEvent.create({
            type: 'download',
            trackId,
            albumId: null,
            playlistId: null,
            source: null,
            sessionId: randomUUID(),
            userId: userId ?? null,
        });
    } catch (err) {
        console.error('Music download event failed:', err);
    }
};

/** Четыре счётчика одного окна. */
interface MusicTotals {
    plays: number;
    completes: number;
    downloads: number;
    shares: number;
}

/** Событие, которое нужно разложить по суткам Москвы. */
interface StatsEvent {
    type?: string;
    createdAt?: Date;
    trackId?: string | null;
    source?: string | null;
}

/**
 * Пустые счётчики.
 * @returns Нули
 */
const emptyTotals = (): MusicTotals => ({
    plays: 0,
    completes: 0,
    downloads: 0,
    shares: 0,
});

/**
 * Прибавляет одно событие к счётчикам.
 * @param totals Куда складывать
 * @param type Тип события
 */
const addTotal = (totals: MusicTotals, type: string | undefined): void => {
    if (type === 'play_start') {
        totals.plays += 1;
    } else if (type === 'play_complete') {
        totals.completes += 1;
    } else if (type === 'download') {
        totals.downloads += 1;
    } else if (type === 'share') {
        totals.shares += 1;
    }
};

/**
 * Сводка за период. Без `period` — семь календарных суток Москвы, включая сегодня.
 * Сутки режутся по Europe/Moscow: полночь — 21:00 предыдущих суток UTC.
 * Источники — только `play_start`. Скачивание метки не несёт, share — отдельное событие.
 * Шкала заполняет дни и месяцы без событий нулями.
 * @route GET /api/music/admin/stats
 * @access admin / super_admin
 * @param req Query `period` и, для месяца, `month`
 * @param res Счётчики без сессий и userId. 400 — неизвестный период или месяц
 */
export const getMusicStats = async (req: Request, res: Response): Promise<void> => {
    const now = new Date();
    const resolved = resolveMusicStatsRange({
        period: req.query.period,
        month: req.query.month,
    }, now);
    if (!resolved.ok) {
        res.status(400).json({ message: resolved.message });
        return;
    }
    const range = resolved.range;
    try {
        const createdAt = range.from
            ? { $gte: range.from, $lt: range.to }
            : { $lte: range.to };
        const [docs, albumIndex] = await Promise.all([
            MusicEvent.find({ createdAt }).select('type createdAt trackId source').lean<StatsEvent[]>(),
            loadAlbumIndex(),
        ]);
        const summary = emptyTotals();
        const byBucket = new Map<string, MusicTotals>();
        const byTrack = new Map<string, MusicTotals>();
        const bySource = new Map<string, number>();
        for (const doc of docs) {
            if (!doc.createdAt) {
                continue;
            }
            addTotal(summary, doc.type);
            const key = range.granularity === 'month'
                ? moscowMonthKey(doc.createdAt)
                : moscowDayKey(doc.createdAt);
            const bucket = byBucket.get(key) ?? emptyTotals();
            addTotal(bucket, doc.type);
            byBucket.set(key, bucket);
            if (doc.trackId) {
                const row = byTrack.get(doc.trackId) ?? emptyTotals();
                addTotal(row, doc.type);
                byTrack.set(doc.trackId, row);
            }
            if (doc.type === 'play_start') {
                const source = doc.source ?? '';
                bySource.set(source, (bySource.get(source) ?? 0) + 1);
            }
        }
        const keys = range.kind === 'all'
            ? monthSpanKeys([...byBucket.keys()], now)
            : range.from
                ? dayBucketsForRange(range.from, range.to)
                : [];
        const timeline = keys.map((bucket) => ({
            bucket,
            label: range.granularity === 'month'
                ? formatMusicMonthLabel(bucket)
                : formatMusicDayLabel(bucket),
            ...(byBucket.get(bucket) ?? emptyTotals()),
        }));
        const trackIds = [...byTrack.keys()];
        const validIds = trackIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
        const known = validIds.length === 0
            ? []
            : await MusicTrack.find({ _id: { $in: validIds } }).select('title credits status');
        const knownById = new Map(known.map((track) => [String(track._id), track]));
        const tracks = trackIds.map((trackId) => {
            const totals = byTrack.get(trackId) ?? emptyTotals();
            const track = knownById.get(trackId);
            const album = albumIndex.get(trackId);
            return {
                trackId,
                title: track?.title ?? 'Запись удалена',
                credits: track?.credits ?? '',
                albumTitle: album?.title ?? null,
                published: track?.status === 'published',
                ...totals,
            };
        }).sort((a, b) => (
            b.plays - a.plays
            || b.downloads - a.downloads
            || a.title.localeCompare(b.title, 'ru')
            || a.trackId.localeCompare(b.trackId)
        ));
        const sources = [...bySource.entries()]
            .map(([source, count]) => ({ source, count }))
            .sort((a, b) => b.count - a.count || (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
        const body = MusicStatsResponseSchema.parse({
            period: {
                kind: range.kind,
                ...(range.month ? { month: range.month } : {}),
                from: range.from ? range.from.toISOString() : null,
                to: range.to.toISOString(),
                granularity: range.granularity,
            },
            summary,
            timeline,
            sources,
            tracks,
        });
        res.set('Cache-Control', 'no-store');
        res.json(body);
    } catch (err) {
        console.error('Music stats failed:', err);
        res.status(500).json({ message: 'Не удалось собрать статистику.' });
    }
};
