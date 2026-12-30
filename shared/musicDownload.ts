/**
 * @file Имена скачиваемых MP3 и ZIP альбома и query, которое меняется вместе с текстом и байтами.
 * Сервер собирает ID3 из базы при каждом запросе и не кэширует ответ.
 * Query нужно, чтобы адрес в браузере не оставался прежним после правки.
 * У архива сервер query не читает: `c` и `m` только сдвигают адрес.
 */
import { slugifyTitle } from './musicSlug';

/** Поля, из которых клиент собирает адрес скачивания. */
export interface TrackDownloadQuery {
    /** Название записи. */
    title: string;
    /** Кто играет. В ID3 это исполнитель. */
    credits: string;
    /** Номер байтов MP3. Нет поля — 0. */
    audioVersion?: number | null;
    /** Номер байтов обложки записи. Нет поля — 0. */
    coverVersion?: number | null;
    /** Название альбома, если страница его уже знает. */
    albumTitle?: string | null;
    /** Номер дорожки на странице, с 1. */
    trackNumber?: number | null;
    /** Сколько дорожек в этом списке. */
    trackCount?: number | null;
    /**
     * Подборка, чья обложка стоит вместо своей.
     * Сервер берёт её кадр, только если у записи нет своего и запись входит в подборку.
     */
    artworkFromId?: string | null;
    /** Номер байтов обложки этой подборки. */
    artworkCoverVersion?: number | null;
}

/**
 * Целое неотрицательное или ноль.
 * @param value Версия с карточки
 * @returns Строка для query
 */
const versionParam = (value?: number | null): string => (
    typeof value === 'number' && Number.isInteger(value) && value >= 0 ? String(value) : '0'
);

/**
 * Короткий отпечаток текста. Меняется, когда меняются название, исполнитель или альбом.
 * @param input Поля карточки
 * @returns hex без префикса
 */
const metadataStamp = (input: TrackDownloadQuery): string => {
    const raw = [
        input.title,
        input.credits,
        input.albumTitle ?? '',
        input.trackNumber ?? '',
        input.trackCount ?? '',
    ].join('\u001f');
    let hash = 5381;
    for (let index = 0; index < raw.length; index += 1) {
        hash = Math.imul(hash, 33) ^ raw.charCodeAt(index);
    }
    return (hash >>> 0).toString(16);
};

/**
 * Query скачивания. `v` и `c` — версии байтов, `from` — подборка-запас обложки,
 * `m` — отпечаток текста. Сервер читает только `from` и всё равно берёт свежие поля из базы.
 * @param input Карточка и, если есть, альбом на экране
 * @returns Строка без `?`
 */
export const trackDownloadSearch = (input: TrackDownloadQuery): string => {
    const params = new URLSearchParams();
    params.set('v', versionParam(input.audioVersion));
    params.set('c', versionParam(input.coverVersion));
    if (input.artworkFromId) {
        params.set('from', input.artworkFromId);
        params.set('fromv', versionParam(input.artworkCoverVersion));
    }
    params.set('m', metadataStamp(input));
    return params.toString();
};

/** Поля, из которых клиент собирает адрес ZIP альбома. */
export interface AlbumDownloadQuery {
    /** Название альбома. */
    title: string;
    /** Номер байтов обложки альбома. Нет поля — 0. */
    coverVersion?: number | null;
    /** Опубликованные записи в порядке альбома. */
    tracks?: Array<{
        /** ObjectId записи. */
        id: string;
        /** Название. */
        title: string;
        /** Кто играет. */
        credits: string;
        /** Номер байтов MP3. */
        audioVersion?: number | null;
        /** Номер байтов обложки записи. */
        coverVersion?: number | null;
    }>;
}

/**
 * Короткий отпечаток списка строк.
 * @param parts Куски, которые должны сдвинуть адрес
 * @returns hex без префикса
 */
const stampParts = (parts: string[]): string => {
    const raw = parts.join('\u001f');
    let hash = 5381;
    for (let index = 0; index < raw.length; index += 1) {
        hash = Math.imul(hash, 33) ^ raw.charCodeAt(index);
    }
    return (hash >>> 0).toString(16);
};

/**
 * Query архива альбома. Сервер его не читает и каждый раз собирает ZIP заново.
 * `c` — версия обложки альбома, `m` — отпечаток названия и состава.
 * @param input Карточка альбома со списком записей
 * @returns Строка без `?`
 */
export const albumDownloadSearch = (input: AlbumDownloadQuery): string => {
    const params = new URLSearchParams();
    params.set('c', versionParam(input.coverVersion));
    const tracks = input.tracks ?? [];
    params.set('m', stampParts([
        input.title,
        ...tracks.map((track) => [
            track.id,
            track.title,
            track.credits,
            versionParam(track.audioVersion),
            versionParam(track.coverVersion),
        ].join('\u001e')),
    ]));
    return params.toString();
};

/**
 * Основа имени файла: кириллица остаётся, символы пути и управляющие байты убираются.
 * @param title Название
 * @param fallback Если после очистки пусто
 * @returns Строка без суффикса, не длиннее 100 знаков
 */
const downloadBaseName = (title: string, fallback: string): string => {
    const cleaned = Array.from(title)
        .filter((char) => {
            const code = char.codePointAt(0) ?? 0;
            return code >= 0x20 && code !== 0x7f;
        })
        .join('')
        .replace(/[\\/:*?"<>|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^\.+/, '')
        .replace(/\.+$/, '');
    const limited = Array.from(cleaned).slice(0, 100).join('').trim();
    return limited || fallback;
};

/**
 * ASCII-основа: латиница как есть, иначе slug.
 * @param base Уже очищенное юникодное имя без суффикса
 * @param fallback `track` или `album`
 * @returns Строка без суффикса
 */
const asciiBaseName = (base: string, fallback: 'track' | 'album'): string => {
    if (/^[\x20-\x7E]+$/.test(base)) {
        return base.replace(/["\\]/g, '').trim() || fallback;
    }
    return slugifyTitle(base, fallback);
};

/**
 * Имя файла для человека: кириллица остаётся, символы пути убираются.
 * @param title Название записи
 * @returns Имя с суффиксом `.mp3`
 */
export const unicodeDownloadName = (title: string): string => (
    `${downloadBaseName(title, 'track')}.mp3`
);

/**
 * ASCII-имя для старых клиентов: как есть, если в названии только латиница,
 * иначе та же схема, что у публичного slug.
 * @param title Название записи
 * @returns Имя с суффиксом `.mp3`
 */
export const asciiDownloadName = (title: string): string => (
    `${asciiBaseName(downloadBaseName(title, 'track'), 'track')}.mp3`
);

/**
 * Имя ZIP для человека.
 * @param title Название альбома
 * @returns Имя с суффиксом `.zip`
 */
export const unicodeArchiveName = (title: string): string => (
    `${downloadBaseName(title, 'album')}.zip`
);

/**
 * ASCII-имя ZIP. Кириллица уходит в slug, как у страницы альбома.
 * @param title Название альбома
 * @returns Имя с суффиксом `.zip`
 */
export const asciiArchiveName = (title: string): string => (
    `${asciiBaseName(downloadBaseName(title, 'album'), 'album')}.zip`
);

/**
 * Имя MP3 внутри архива: номер дорожки и название, без символов пути.
 * Номер совпадает с первой частью тега TRCK (`2` из `2/10`).
 * @param index Номер с 1
 * @param title Название записи
 * @returns `01 - Название.mp3`
 */
export const albumTrackZipName = (index: number, title: string): string => {
    const order = Number.isInteger(index) && index > 0 ? index : 1;
    return `${String(order).padStart(2, '0')} - ${downloadBaseName(title, 'track')}.mp3`;
};

/**
 * Проценты для `filename*` по RFC 5987. `encodeURIComponent` оставляет `!'()*`.
 * @param value Юникодное имя
 * @returns ASCII
 */
const encodeRfc5987 = (value: string): string => encodeURIComponent(value)
    .replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Заголовок вложения: ASCII `filename` и UTF-8 `filename*`.
 * В значении нет сырой кириллицы, только проценты.
 * @param unicode Имя для человека
 * @param ascii Имя для старых клиентов
 * @returns Значение Content-Disposition
 */
const contentDisposition = (unicode: string, ascii: string): string => {
    const safeAscii = ascii.replace(/["\\]/g, '');
    return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeRfc5987(unicode)}`;
};

/**
 * Заголовок MP3: ASCII `filename` и UTF-8 `filename*`.
 * @param title Название записи
 * @returns Значение Content-Disposition
 */
export const contentDispositionAttachment = (title: string): string => (
    contentDisposition(unicodeDownloadName(title), asciiDownloadName(title))
);

/**
 * Заголовок ZIP альбома. Те же два имени, суффикс `.zip`.
 * @param title Название альбома
 * @returns Значение Content-Disposition
 */
export const contentDispositionArchive = (title: string): string => (
    contentDisposition(unicodeArchiveName(title), asciiArchiveName(title))
);
