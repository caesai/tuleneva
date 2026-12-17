/**
 * @file Имя скачиваемого MP3 и query, которое меняется вместе с текстом и байтами.
 * Сервер собирает ID3 из базы при каждом запросе и не кэширует ответ.
 * Query нужно, чтобы адрес в браузере не оставался прежним после правки.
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

/**
 * Имя файла для человека: кириллица остаётся, символы пути убираются.
 * @param title Название записи
 * @returns Имя с суффиксом `.mp3`
 */
export const unicodeDownloadName = (title: string): string => {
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
    return `${limited || 'track'}.mp3`;
};

/**
 * ASCII-имя для старых клиентов: как есть, если в названии только латиница,
 * иначе та же схема, что у публичного slug.
 * @param title Название записи
 * @returns Имя с суффиксом `.mp3`
 */
export const asciiDownloadName = (title: string): string => {
    const unicode = unicodeDownloadName(title);
    const base = unicode.slice(0, -'.mp3'.length);
    if (/^[\x20-\x7E]+$/.test(base)) {
        const ascii = base.replace(/["\\]/g, '').trim();
        return `${ascii || 'track'}.mp3`;
    }
    return `${slugifyTitle(base, 'track')}.mp3`;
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
 * @param title Название записи
 * @returns Значение Content-Disposition
 */
export const contentDispositionAttachment = (title: string): string => {
    const unicode = unicodeDownloadName(title);
    const ascii = asciiDownloadName(title).replace(/["\\]/g, '');
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(unicode)}`;
};
