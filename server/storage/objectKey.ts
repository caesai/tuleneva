/**
 * @file Безопасные ключи медиа. В ключ не попадает имя файла пользователя.
 * Замена пишет следующий номер в отдельный ключ, первая загрузка остаётся без номера.
 */

/** Расширение обложки, которое мы сами определили по сигнатуре. */
export type CoverExtension = 'jpg' | 'png' | 'webp';

const TRACK_KEY = /^music\/[a-f0-9]{24}\/(?:audio(?:\.[1-9]\d*)?\.mp3|cover(?:\.[1-9]\d*)?\.(?:jpg|png|webp))$/;
const COLLECTION_COVER_KEY = /^music\/collections\/[a-f0-9]{24}\/cover(?:\.[1-9]\d*)?\.(?:jpg|png|webp)$/;

/**
 * Проверяет, что ключ собрал сервер, а не клиент.
 * Допустимы и первая загрузка (`audio.mp3`, `cover.jpg`), и замена (`audio.2.mp3`, `cover.3.png`).
 * @param key Ключ объекта
 * @returns true для файла записи или обложки подборки
 */
export const isSafeObjectKey = (key: string): boolean => (
    TRACK_KEY.test(key) || COLLECTION_COVER_KEY.test(key)
);

/**
 * Номер в ключе замены. Ноль сюда не попадает: старый документ без поля читается как 0,
 * а следующий файл уже получает 1 и не совпадает с ключом первой загрузки.
 * @param version Уже увеличенный номер
 */
const assertReplacementVersion = (version: number): void => {
    if (!Number.isInteger(version) || version < 1) {
        throw new Error('Invalid media version');
    }
};

/**
 * Ключ MP3 для первой загрузки.
 * @param trackId Mongo ObjectId строкой
 * @returns Ключ audio.mp3
 */
export const audioObjectKey = (trackId: string): string => `music/${trackId}/audio.mp3`;

/**
 * Ключ замены MP3. Не совпадает с {@link audioObjectKey}, поэтому старые байты остаются на месте.
 * @param trackId Mongo ObjectId строкой
 * @param version Уже увеличенный номер
 * @returns Ключ audio.{version}.mp3
 */
export const versionedAudioObjectKey = (trackId: string, version: number): string => {
    assertReplacementVersion(version);
    return `music/${trackId}/audio.${version}.mp3`;
};

/**
 * Ключ первой обложки записи.
 * @param trackId Mongo ObjectId строкой
 * @param extension jpg, png или webp
 * @returns Ключ cover.*
 */
export const coverObjectKey = (
    trackId: string,
    extension: CoverExtension,
): string => `music/${trackId}/cover.${extension}`;

/**
 * Ключ замены обложки записи.
 * @param trackId Mongo ObjectId строкой
 * @param version Уже увеличенный номер
 * @param extension jpg, png или webp
 * @returns Ключ cover.{version}.*
 */
export const versionedCoverObjectKey = (
    trackId: string,
    version: number,
    extension: CoverExtension,
): string => {
    assertReplacementVersion(version);
    return `music/${trackId}/cover.${version}.${extension}`;
};

/**
 * Ключ первой обложки альбома или плейлиста. Не пересекается с обложкой записи.
 * @param collectionId Mongo ObjectId строкой
 * @param extension jpg, png или webp
 * @returns Ключ cover.*
 */
export const collectionCoverObjectKey = (
    collectionId: string,
    extension: CoverExtension,
): string => `music/collections/${collectionId}/cover.${extension}`;

/**
 * Ключ замены обложки альбома или плейлиста.
 * @param collectionId Mongo ObjectId строкой
 * @param version Уже увеличенный номер
 * @param extension jpg, png или webp
 * @returns Ключ cover.{version}.*
 */
export const versionedCollectionCoverObjectKey = (
    collectionId: string,
    version: number,
    extension: CoverExtension,
): string => {
    assertReplacementVersion(version);
    return `music/collections/${collectionId}/cover.${version}.${extension}`;
};
