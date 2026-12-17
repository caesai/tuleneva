/**
 * @file Запись в каталоге. Медиа приходят отдельными URL, не байтами.
 */

/** Статус, который видит только супер-админ. */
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

/** Прослушивания одной записи, альбома или плейлиста. */
export interface IMusicItemStats {
    plays7d: number;
    playsAll: number;
    completes7d: number;
    completesAll: number;
}

/**
 * Счётчики записи. Скачивания — то же окно 7 дней и всё время, что у прослушиваний.
 * У альбома и плейлиста этих полей нет: скачивание пишется только на запись.
 */
export interface IMusicTrackStats extends IMusicItemStats {
    downloads7d: number;
    downloadsAll: number;
}

/**
 * Сводка для супер-админа. Сессий и userId здесь нет.
 * `source` пустой — заходы без метки.
 * `downloads` — успешные скачивания за те же 7 дней, что и `plays`.
 */
export interface IMusicStats {
    days: 7;
    summary: {
        plays: number;
        completes: number;
        shares: number;
        downloads: number;
        topSources: { source: string; count: number }[];
        topTracks: { trackId: string; title: string; plays: number }[];
    };
    tracks: Record<string, IMusicTrackStats>;
    albums: Record<string, IMusicItemStats>;
    playlists: Record<string, IMusicItemStats>;
}
