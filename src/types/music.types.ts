/**
 * @file Запись в каталоге. Медиа приходят отдельными URL, не байтами.
 */

/** Статус записи. Черновик видят admin и super_admin. */
export type TMusicStatus = 'draft' | 'published';

/** Альбом — единственный дом записи. Плейлист может делить её с другими. */
export type TMusicCollectionType = 'album' | 'playlist';

/** Карточка записи для плеера и списка. */
export interface IMusicTrack {
    id: string;
    title: string;
    credits: string;
    description: string | null;
    hasCover: boolean;
    /** Номер байтов MP3. Нет поля у старого ответа — страница считает 0. */
    audioVersion?: number;
    /** Номер байтов обложки. Нет поля — 0. */
    coverVersion?: number;
    /**
     * sha256 сохранённой обложки.
     * Есть в ответе подборки. Совпадение с подборкой — плеер берёт тот же URL.
     */
    coverDigest?: string | null;
    publishedAt: string | null;
    /** Опубликованный альбом. В админке — альбом, даже если он ещё черновик. */
    albumId?: string | null;
    /** Публичный адрес /music/track/:slug. У черновика пусто. */
    slug?: string | null;
    /** Название альбома. Есть только в ответе админки. */
    albumTitle?: string | null;
    status?: TMusicStatus;
    createdAt?: string | null;
    updatedAt?: string | null;
}

/**
 * Альбом или плейлист. `tracks` есть на странице подборки и в админке.
 */
export interface IMusicCollection {
    id: string;
    type: TMusicCollectionType;
    title: string;
    description: string | null;
    hasCover: boolean;
    /** Номер байтов обложки. Нет поля у старого ответа — 0. */
    coverVersion?: number;
    /** sha256 обложки подборки. Есть в ответе одной подборки, в каталоге поля нет. */
    coverDigest?: string | null;
    trackCount: number;
    publishedAt: string | null;
    /** Публичный адрес /music/album/:slug или /music/playlist/:slug. У черновика пусто. */
    slug?: string | null;
    status?: TMusicStatus;
    createdAt?: string | null;
    updatedAt?: string | null;
    tracks?: IMusicTrack[];
}

/** Публичный каталог: обложки и синглы без опубликованной подборки. */
export interface IMusicCatalog {
    collections: IMusicCollection[];
    singles: IMusicTrack[];
}

/** Период сводки на /admin/stats. */
export type TMusicStatsPeriod = '7d' | '30d' | 'month' | 'all';

/** Окно, которое вернул сервер. Сутки и месяц — календарь Москвы. */
export interface IMusicStatsPeriod {
    kind: TMusicStatsPeriod;
    /** Есть только у месяца. */
    month?: string;
    /** Начало, включительно. null — всё время, нижней границы нет. */
    from: string | null;
    /** Конец окна. Для 7d, 30d и месяца этот миг не входит. */
    to: string;
    granularity: 'day' | 'month';
}

/** Четыре счётчика суток, месяца или записи. */
export interface IMusicStatsTotals {
    plays: number;
    completes: number;
    downloads: number;
    shares: number;
}

/** Одна точка шкалы. */
export interface IMusicStatsBucket extends IMusicStatsTotals {
    bucket: string;
    label: string;
}

/** Откуда открыли запись. Пустая строка — заход без метки. */
export interface IMusicStatsSource {
    source: string;
    count: number;
}

/** Запись за выбранный период. */
export interface IMusicStatsTrack extends IMusicStatsTotals {
    trackId: string;
    title: string;
    credits: string;
    albumTitle: string | null;
    published: boolean;
}

/**
 * Сводка для admin и super_admin. Сессий и userId здесь нет.
 * `sources` считает только прослушивания, не скачивания и не шаринг.
 */
export interface IMusicStats {
    period: IMusicStatsPeriod;
    summary: IMusicStatsTotals;
    timeline: IMusicStatsBucket[];
    sources: IMusicStatsSource[];
    tracks: IMusicStatsTrack[];
}
