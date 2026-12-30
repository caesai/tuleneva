/**
 * @file Стабильные slug публичных страниц музыки.
 * Пустое поле заполняется один раз. Правка названия slug не трогает.
 */
import type { Model, Types } from 'mongoose';
import MusicCollection, { type MusicCollectionDocument } from '../models/MusicCollection';
import MusicTrack, { type MusicTrackDocument } from '../models/MusicTrack';
import { isHexObjectId, slugifyTitle } from '../../shared/musicSlug';

const MISSING_SLUG = [{ slug: null }, { slug: '' }, { slug: { $exists: false } }];

/**
 * MongoDB duplicate key.
 * @param err Ошибка драйвера
 * @returns true для кода 11000
 */
const isDuplicateKey = (err: unknown): boolean => (
    typeof err === 'object'
    && err !== null
    && 'code' in err
    && (err as { code?: unknown }).code === 11000
);

/**
 * Экранирует кусок slug для регулярного выражения.
 * @param value Уже готовый slug
 * @returns Безопасный шаблон
 */
const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Первый свободный slug: base, затем base-2, base-3.
 * @param model Коллекция записей или подборок
 * @param base Результат slugifyTitle
 * @param scope Дополнительный фильтр, например type альбома
 * @returns Свободная строка
 */
const nextFreeSlug = async (
    model: Model<{ slug?: string | null }>,
    base: string,
    scope: Record<string, unknown>,
): Promise<string> => {
    const pattern = new RegExp(`^${escapeRegex(base)}(?:-\\d+)?$`);
    const docs = await model.find({ ...scope, slug: pattern }).select('slug');
    const used = new Set(
        docs
            .map((doc) => doc.slug)
            .filter((slug): slug is string => typeof slug === 'string' && slug.length > 0),
    );
    if (!used.has(base)) {
        return base;
    }
    let suffix = 2;
    while (used.has(`${base}-${suffix}`)) {
        suffix += 1;
        if (suffix > 1000) {
            return `${base}-${suffix}`;
        }
    }
    return `${base}-${suffix}`;
};

/**
 * Записывает slug, только если поле ещё пустое.
 * Гонка двух публикаций упирается в уникальный индекс и берёт следующий суффикс.
 * @param model Коллекция
 * @param doc Документ в памяти. При успехе в него пишется slug
 * @param base Основа из названия
 * @param scope Фильтр уникальности
 * @returns Назначенный или уже лежавший slug
 */
const claimSlug = async (
    model: Model<{ slug?: string | null }>,
    doc: { _id: Types.ObjectId; slug?: string | null },
    base: string,
    scope: Record<string, unknown>,
): Promise<string> => {
    if (typeof doc.slug === 'string' && doc.slug.length > 0) {
        return doc.slug;
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
        const fresh = await model.findById(doc._id).select('slug');
        if (typeof fresh?.slug === 'string' && fresh.slug.length > 0) {
            doc.slug = fresh.slug;
            return fresh.slug;
        }
        const slug = await nextFreeSlug(model, base, scope);
        try {
            const updated = await model.findOneAndUpdate(
                { _id: doc._id, $or: MISSING_SLUG },
                { $set: { slug } },
                { new: true },
            );
            if (typeof updated?.slug === 'string' && updated.slug.length > 0) {
                doc.slug = updated.slug;
                return updated.slug;
            }
        } catch (err) {
            if (!isDuplicateKey(err) || attempt === 7) {
                throw err;
            }
        }
    }
    throw new Error('Не удалось назначить slug.');
};

/**
 * Slug записи. Повторный вызов не меняет уже записанное значение.
 * @param track Документ
 * @returns Slug
 */
export const ensureTrackSlug = async (track: MusicTrackDocument): Promise<string> => (
    claimSlug(
        MusicTrack as unknown as Model<{ slug?: string | null }>,
        track,
        slugifyTitle(track.title, 'track'),
        {},
    )
);

/**
 * Slug альбома или плейлиста. Уникален внутри своего type.
 * @param collection Документ
 * @returns Slug
 */
export const ensureCollectionSlug = async (
    collection: MusicCollectionDocument,
): Promise<string> => (
    claimSlug(
        MusicCollection as unknown as Model<{ slug?: string | null }>,
        collection,
        slugifyTitle(collection.title, collection.type),
        { type: collection.type },
    )
);

/**
 * Дописывает slug всем опубликованным документам, у которых его ещё нет.
 * Повтор безопасен: заполненные поля не пересчитываются.
 * Сначала более ранние publishedAt, чтобы первый релиз получил адрес без суффикса.
 * @returns Сколько документов обработано
 */
export const backfillMusicSlugs = async (): Promise<number> => {
    const missing = { status: 'published' as const, $or: MISSING_SLUG };
    const tracks = await MusicTrack.find(missing).sort({ publishedAt: 1, createdAt: 1, _id: 1 });
    for (const track of tracks) {
        await ensureTrackSlug(track);
    }
    const collections = await MusicCollection.find(missing).sort({ publishedAt: 1, createdAt: 1, _id: 1 });
    for (const collection of collections) {
        await ensureCollectionSlug(collection);
    }
    return tracks.length + collections.length;
};

/**
 * Опубликованная запись по id или slug. Черновик не возвращается.
 * @param ref Параметр адреса
 * @returns Документ или null
 */
export const findPublishedTrackByRef = async (ref: string): Promise<MusicTrackDocument | null> => {
    if (isHexObjectId(ref)) {
        const byId = await MusicTrack.findById(ref);
        if (byId) {
            return byId.status === 'published' && byId.slug ? byId : null;
        }
    }
    return MusicTrack.findOne({ slug: ref, status: 'published' });
};

/**
 * Подборка по id или slug. Для slug тип обязателен, если он известен из адреса:
 * альбом и плейлист могут делить одну и ту же строку.
 * @param ref Параметр адреса
 * @param type album, playlist или не задан (тогда ищется id, а slug — как есть)
 * @returns Документ или null. Черновик по этому пути не отдаётся
 */
export const findPublishedCollectionByRef = async (
    ref: string,
    type?: 'album' | 'playlist',
): Promise<MusicCollectionDocument | null> => {
    if (isHexObjectId(ref)) {
        const byId = await MusicCollection.findById(ref);
        if (byId) {
            if (byId.status !== 'published' || !byId.slug) {
                return null;
            }
            if (type && byId.type !== type) {
                return null;
            }
            return byId;
        }
    }
    return MusicCollection.findOne({
        slug: ref,
        status: 'published',
        ...(type ? { type } : {}),
    });
};

/**
 * Запись для API: id или slug, включая черновик. Видимость решает вызывающий код.
 * @param ref Параметр маршрута
 * @returns Документ или null
 */
export const findTrackByRef = async (ref: string): Promise<MusicTrackDocument | null> => {
    if (isHexObjectId(ref)) {
        const byId = await MusicTrack.findById(ref);
        if (byId) {
            return byId;
        }
    }
    return MusicTrack.findOne({ slug: ref });
};

/**
 * Подборка для API. Hex-id не требует type. Slug при известном type не перепутает альбом и плейлист.
 * @param ref Параметр маршрута
 * @param type Необязательный type из query
 * @returns Документ или null
 */
export const findCollectionByRef = async (
    ref: string,
    type?: 'album' | 'playlist',
): Promise<MusicCollectionDocument | null> => {
    if (isHexObjectId(ref)) {
        const byId = await MusicCollection.findById(ref);
        if (byId) {
            if (type && byId.type !== type) {
                return null;
            }
            return byId;
        }
    }
    return MusicCollection.findOne({
        slug: ref,
        ...(type ? { type } : {}),
    });
};
