/**
 * @file Обложка для хранения и маленький кадр для списков.
 * Большой кадр пишется при загрузке и замене. Превью списка собирается при отдаче
 * из уже лежащего файла, поэтому старые полные JPEG тоже не уезжают в телефон целиком.
 * Отдельного ключа и переменных окружения нет: превью живёт в памяти процесса, как og.jpg.
 */
import type { Request, Response } from 'express';
import sharp from 'sharp';
import type { ObjectStorage } from '../storage/objectStorage';
import type { CoverExtension } from '../storage/objectKey';
import { isVersionedMediaRequest, mediaCacheControl } from './musicMedia';
import { readCover, type CoverKind } from './musicValidation';

/** Длинная сторона кадра на странице альбома и в плеере, px. */
export const COVER_DISPLAY_EDGE = 1200;

/** Качество JPEG большого кадра. */
export const COVER_JPEG_QUALITY = 80;

/**
 * Сторона квадрата в списке.
 * Строка рисует 44 CSS-пикселя; 128 px хватает на тройную плотность и остаётся маленьким файлом.
 */
export const COVER_THUMB_EDGE = 128;

/** Качество JPEG превью списка. */
export const COVER_THUMB_QUALITY = 70;

/** Сколько превью держать в памяти. Каждое — несколько килобайт. */
const THUMB_CACHE_LIMIT = 128;

const thumbCache = new Map<string, Buffer>();

/** Файл, который кладём в хранилище вместо исходной загрузки. */
export interface StoredCoverFile {
    extension: CoverExtension;
    contentType: CoverKind['contentType'];
    body: Buffer;
}

/**
 * Исходные байты, если перекодировать их нельзя или незачем.
 * @param body Загрузка
 * @param kind Формат по сигнатуре
 * @returns Тот же буфер
 */
const passthrough = (body: Buffer, kind: CoverKind): StoredCoverFile => ({
    extension: kind.extension,
    contentType: kind.contentType,
    body,
});

/**
 * Ужимает обложку до кадра страницы.
 * Ориентация из EXIF применяется. Мелкое фото не увеличивается.
 * Если кадр уже не больше 1200 px и новый JPEG не легче, остаются исходные байты:
 * так проверка на крошечных сигнатурах в тестах не меняет ключ.
 * Файл, который sharp не открыл, тоже остаётся как есть.
 * @param body Байты после проверки сигнатуры
 * @param kind Формат по сигнатуре
 * @returns Байты и MIME для хранилища
 */
export const prepareStoredCover = async (
    body: Buffer,
    kind: CoverKind,
): Promise<StoredCoverFile> => {
    try {
        const meta = await sharp(body, { failOn: 'error' }).metadata();
        const width = meta.width ?? 0;
        const height = meta.height ?? 0;
        if (width < 1 || height < 1) {
            return passthrough(body, kind);
        }
        const needsResize = Math.max(width, height) > COVER_DISPLAY_EDGE;
        const output = await sharp(body, { failOn: 'error' })
            .rotate()
            .resize(COVER_DISPLAY_EDGE, COVER_DISPLAY_EDGE, {
                fit: 'inside',
                withoutEnlargement: true,
            })
            .jpeg({ quality: COVER_JPEG_QUALITY, mozjpeg: true })
            .toBuffer();
        if (!output.length || (!needsResize && output.length >= body.length)) {
            return passthrough(body, kind);
        }
        return {
            extension: 'jpg',
            contentType: 'image/jpeg',
            body: output,
        };
    } catch {
        return passthrough(body, kind);
    }
};

/**
 * Проверяет загрузку и готовит байты для ключа обложки.
 * @param body Файл из формы
 * @returns Готовая обложка или текст отказа
 */
export const acceptUploadedCover = async (
    body: Buffer,
): Promise<{ ok: true; cover: StoredCoverFile } | { ok: false; message: string }> => {
    const checked = readCover(body);
    if (!checked.ok) {
        return checked;
    }
    return { ok: true, cover: await prepareStoredCover(body, checked.kind) };
};

/**
 * Квадрат для строки списка. Центр кадра, без увеличения мелкой обложки.
 * @param source Уже сохранённая обложка, в том числе старый полный JPEG
 * @returns JPEG не больше {@link COVER_THUMB_EDGE}
 */
export const renderCoverThumb = (source: Buffer): Promise<Buffer> => (
    sharp(source, { failOn: 'error' })
        .rotate()
        .resize(COVER_THUMB_EDGE, COVER_THUMB_EDGE, {
            fit: 'cover',
            position: 'centre',
            withoutEnlargement: true,
        })
        .jpeg({ quality: COVER_THUMB_QUALITY, mozjpeg: true })
        .toBuffer()
);

/**
 * Забывает одно превью. Нужно тестам: после подмены байтов в том же ключе
 * кэш не должен отдавать старый квадрат. Чужие ключи не трогает.
 * @param objectKey Ключ полной обложки
 * @param version coverVersion
 */
export const forgetCoverThumb = (objectKey: string, version: number): void => {
    thumbCache.delete(`${objectKey}:${version}`);
};

/**
 * Читает объект целиком.
 * @param storage Хранилище
 * @param key Ключ обложки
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
    for await (const chunk of opened.stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
};

/**
 * Кладёт превью в кэш и забывает самое старое, когда мест больше нет.
 * @param cacheKey Ключ объекта и номер версии
 * @param jpeg Готовый квадрат
 */
const rememberThumb = (cacheKey: string, jpeg: Buffer): void => {
    if (thumbCache.size >= THUMB_CACHE_LIMIT) {
        const oldest = thumbCache.keys().next().value;
        if (oldest) {
            thumbCache.delete(oldest);
        }
    }
    thumbCache.set(cacheKey, jpeg);
};

/**
 * Отдаёт квадрат списка. Повтор того же ключа не открывает полный объект.
 * `?v=` только включает долгий кэш, номер с байтами не сверяется — как у обложки.
 * @param req Запрос
 * @param res Ответ
 * @param storage Хранилище
 * @param objectKey Ключ полной обложки
 * @param version coverVersion для ключа кэша
 * @param isPublic Опубликованный файл
 * @returns false, если объекта нет
 */
export const sendCoverThumb = async (
    req: Request,
    res: Response,
    storage: ObjectStorage,
    objectKey: string,
    version: number,
    isPublic: boolean,
): Promise<boolean> => {
    const cacheKey = `${objectKey}:${version}`;
    let jpeg = thumbCache.get(cacheKey);
    if (!jpeg) {
        const source = await readObjectBuffer(storage, objectKey);
        if (!source) {
            return false;
        }
        jpeg = await renderCoverThumb(source);
        rememberThumb(cacheKey, jpeg);
    }
    res.status(200);
    res.set('Cache-Control', mediaCacheControl(isPublic, isVersionedMediaRequest(req.query)));
    res.set('Content-Type', 'image/jpeg');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', 'inline; filename="cover-thumb.jpg"');
    res.set('Content-Length', String(jpeg.length));
    res.send(jpeg);
    return true;
};
