/**
 * @file Публичные адреса музыки: латиница из названия и пути страниц.
 * Slug назначается один раз на сервере и дальше не пересчитывается.
 */

/** Запас, если из названия не осталось букв и цифр. */
export type MusicSlugFallback = 'track' | 'album' | 'playlist';

const CYRILLIC: Record<string, string> = {
    а: 'a',
    б: 'b',
    в: 'v',
    г: 'g',
    д: 'd',
    е: 'e',
    ё: 'yo',
    ж: 'zh',
    з: 'z',
    и: 'i',
    й: 'y',
    к: 'k',
    л: 'l',
    м: 'm',
    н: 'n',
    о: 'o',
    п: 'p',
    р: 'r',
    с: 's',
    т: 't',
    у: 'u',
    ф: 'f',
    х: 'kh',
    ц: 'ts',
    ч: 'ch',
    ш: 'sh',
    щ: 'shch',
    ъ: '',
    ы: 'y',
    ь: '',
    э: 'e',
    ю: 'yu',
    я: 'ya',
};

/**
 * 24 hex-символа MongoDB ObjectId.
 * @param value Кусок адреса
 * @returns true для id, не для обычного slug
 */
export const isHexObjectId = (value: string): boolean => /^[a-f\d]{24}$/i.test(value);

/**
 * Латинский slug из названия.
 * Кириллица уходит в латиницу, «ьй» читается как iy («Тюленьй» → tyuleniy),
 * мягкий знак иначе пропадает. «7000» остаётся 7000. Длина не больше 80.
 * @param title Название
 * @param fallback Если после очистки пусто
 * @returns Строка `[a-z0-9-]`, без крайних дефисов
 */
export const slugifyTitle = (title: string, fallback: MusicSlugFallback): string => {
    const prepared = title.trim().toLowerCase().replace(/ьй/g, 'iy');
    let raw = '';
    for (const char of prepared) {
        const mapped = CYRILLIC[char];
        raw += mapped === undefined ? char : mapped;
    }
    const slug = raw
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80)
        .replace(/-$/g, '');
    return slug || fallback;
};

/**
 * Канонический путь записи.
 * @param slug Стабильный slug
 * @returns Путь от корня сайта
 */
export const trackPublicPath = (slug: string): string => `/music/track/${slug}`;

/**
 * Канонический путь альбома или плейлиста.
 * @param type album или playlist
 * @param slug Стабильный slug
 * @returns Путь от корня сайта
 */
export const collectionPublicPath = (
    type: 'album' | 'playlist',
    slug: string,
): string => `/music/${type}/${slug}`;
