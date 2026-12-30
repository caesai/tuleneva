/**
 * @file Контракт публичного каталога музыки и анонимной статистики прослушиваний и скачиваний.
 */
import { z } from 'zod';
import { MUSIC_CLIENT_EVENT_TYPES } from '../musicListen';

/**
 * sha256 сохранённых байтов обложки.
 * null — обложки нет или файл не прочитался. В каталоге поля нет.
 */
const CoverDigestSchema = z.string().regex(/^[a-f0-9]{64}$/).nullable();

/** Стабильный латинский адрес. У черновика в админке может быть null. */
const PublicSlugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80);

/** Запись, которую можно слушать без входа. Ключей хранилища здесь нет. */
export const PublicMusicTrackSchema = z.object({
    id: z.string(),
    title: z.string(),
    credits: z.string(),
    description: z.string().nullable(),
    hasCover: z.boolean(),
    /** Номер байтов MP3. У старой записи без поля сервер отдаёт 0. */
    audioVersion: z.number().int().nonnegative(),
    /** Номер байтов обложки. Нет обложки или старое поле — 0. */
    coverVersion: z.number().int().nonnegative(),
    publishedAt: z.string().nullable(),
    /** Опубликованный альбом или null, если запись ещё без альбома. */
    albumId: z.string().nullable(),
    /** /music/track/:slug. Не меняется при правке названия. */
    slug: PublicSlugSchema,
    /** Есть в ответе подборки. Совпадение с обложкой подборки — один и тот же кадр. */
    coverDigest: CoverDigestSchema.optional(),
}).strict();

/** Карточка альбома или плейлиста без состава. */
export const PublicCollectionCardSchema = z.object({
    id: z.string(),
    type: z.enum(['album', 'playlist']),
    title: z.string(),
    description: z.string().nullable(),
    hasCover: z.boolean(),
    /** Номер байтов обложки. Старая подборка без поля — 0. */
    coverVersion: z.number().int().nonnegative(),
    trackCount: z.number().int().nonnegative(),
    publishedAt: z.string().nullable(),
    /** /music/album/:slug или /music/playlist/:slug. */
    slug: PublicSlugSchema,
}).strict();

/** Опубликованная подборка и её записи по порядку. */
export const PublicCollectionSchema = PublicCollectionCardSchema.extend({
    /** sha256 обложки подборки или null, если кадра нет. */
    coverDigest: CoverDigestSchema,
    tracks: z.array(PublicMusicTrackSchema),
}).strict();

/** Каталог: обложки подборок и синглы, которым некуда больше деться. */
export const PublicCatalogSchema = z.object({
    collections: z.array(PublicCollectionCardSchema),
    singles: z.array(PublicMusicTrackSchema),
}).strict();

/** Ответ списка опубликованных записей. */
export const PublicMusicListSchema = z.object({
    tracks: z.array(PublicMusicTrackSchema),
}).strict();

/** Запись в админке: плюс статус и альбом, даже если альбом ещё черновик. */
export const ManageMusicTrackSchema = PublicMusicTrackSchema.extend({
    slug: PublicSlugSchema.nullable(),
    status: z.enum(['draft', 'published']),
    albumTitle: z.string().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
}).strict();

/** Подборка в админке, вместе с черновиками записей. */
export const ManageCollectionSchema = PublicCollectionCardSchema.extend({
    slug: PublicSlugSchema.nullable(),
    status: z.enum(['draft', 'published']),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
    tracks: z.array(ManageMusicTrackSchema),
}).strict();

const optionalObjectId = z.string().regex(/^[a-f\d]{24}$/i).nullable().optional();

/**
 * Тело POST /api/music/events.
 * play_start и play_complete требуют trackId. share — хотя бы одну цель.
 * Проверка целей живёт в обработчике: черновик не считается.
 * `download` в это тело не входит: событие пишет только отдача файла.
 */
export const MusicEventRequestSchema = z.object({
    type: z.enum(MUSIC_CLIENT_EVENT_TYPES),
    sessionId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
    trackId: optionalObjectId,
    albumId: optionalObjectId,
    playlistId: optionalObjectId,
    source: z.string().max(80).nullable().optional(),
}).strict();

/** Ответ приёма события. deduped — повтор внутри окна, в базу не писали. */
export const MusicEventResponseSchema = z.object({
    recorded: z.boolean(),
    deduped: z.boolean().optional(),
}).strict();

const IsoInstantSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
const MonthKeySchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const BucketKeySchema = z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/);

/** Четыре счётчика одного окна, суток или записи. */
const MusicStatsTotalsSchema = z.object({
    plays: z.number().int().nonnegative(),
    completes: z.number().int().nonnegative(),
    downloads: z.number().int().nonnegative(),
    shares: z.number().int().nonnegative(),
}).strict();

/**
 * Сводка GET /api/music/admin/stats за выбранный период.
 * userId и sessionId сюда не попадают.
 * `sources` — только `play_start`: откуда открыли запись.
 * Пустая метка — заход без `from`. Скачивание и share в источники не входят.
 */
export const MusicStatsResponseSchema = z.object({
    period: z.object({
        kind: z.enum(['7d', '30d', 'month', 'all']),
        /** Есть только у kind `month`. */
        month: MonthKeySchema.optional(),
        /**
         * Начало окна, включительно.
         * null у «всё время»: нижней границы нет.
         */
        from: IsoInstantSchema.nullable(),
        /**
         * Конец окна.
         * Для 7d, 30d и месяца этот миг не входит.
         * Для «всё время» это момент запроса, события не позже него входят.
         */
        to: IsoInstantSchema,
        /** `day` для 7d, 30d и месяца. `month` для «всё время». */
        granularity: z.enum(['day', 'month']),
    }).strict(),
    summary: MusicStatsTotalsSchema,
    /** Сутки или месяцы по порядку. Дни без событий — нули. */
    timeline: z.array(MusicStatsTotalsSchema.extend({
        bucket: BucketKeySchema,
        label: z.string(),
    }).strict()),
    sources: z.array(z.object({
        source: z.string(),
        count: z.number().int().nonnegative(),
    }).strict()),
    tracks: z.array(MusicStatsTotalsSchema.extend({
        trackId: z.string(),
        title: z.string(),
        credits: z.string(),
        albumTitle: z.string().nullable(),
        published: z.boolean(),
    }).strict()),
}).strict();
