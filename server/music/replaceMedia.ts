/**
 * @file Замена MP3 и обложки без затирания уже опубликованного объекта.
 * Новые байты пишутся в новый ключ. Предыдущий ключ удаляется только после
 * успешного сохранения документа. Если сохранение не подтвердилось, `?v=`
 * прежней версии продолжает читать прежние байты и для local, и для S3.
 */
import type { ObjectStorage } from '../storage/objectStorage';
import {
    collectionCoverObjectKey,
    coverObjectKey,
    versionedCollectionCoverObjectKey,
    versionedCoverObjectKey,
    type CoverExtension,
} from '../storage/objectKey';

/** Объект, записанный до сохранения документа. */
export interface StagedObject {
    /** Куда легли новые байты. */
    nextKey: string;
    /** Ключ, который документ отдаёт сейчас. null — файла ещё не было. */
    previousKey: string | null;
}

/**
 * Ключ обложки записи: первая загрузка без номера, замена — с номером версии.
 * @param trackId Mongo ObjectId строкой
 * @param version Уже увеличенный номер
 * @param extension jpg, png или webp
 * @param currentKey Текущий ключ или пусто, если обложки нет
 * @returns Ключ, который не совпадает с текущим
 */
export const nextTrackCoverKey = (
    trackId: string,
    version: number,
    extension: CoverExtension,
    currentKey: string | null | undefined,
): string => (
    currentKey
        ? versionedCoverObjectKey(trackId, version, extension)
        : coverObjectKey(trackId, extension)
);

/**
 * Ключ обложки подборки: первая загрузка без номера, замена — с номером версии.
 * @param collectionId Mongo ObjectId строкой
 * @param version Уже увеличенный номер
 * @param extension jpg, png или webp
 * @param currentKey Текущий ключ или пусто, если обложки нет
 * @returns Ключ, который не совпадает с текущим
 */
export const nextCollectionCoverKey = (
    collectionId: string,
    version: number,
    extension: CoverExtension,
    currentKey: string | null | undefined,
): string => (
    currentKey
        ? versionedCollectionCoverObjectKey(collectionId, version, extension)
        : collectionCoverObjectKey(collectionId, extension)
);

/**
 * Ключи, которые сейчас записаны в документе.
 * @param keys Поля audioKey и coverKey
 * @returns Множество непустых ключей
 */
export const referencedMediaKeys = (
    ...keys: Array<string | null | undefined>
): Set<string> => new Set(keys.filter((key): key is string => typeof key === 'string' && key.length > 0));

/**
 * Кладёт новые байты, не трогая предыдущий ключ.
 * В список попадает только объект, который уже записан.
 * @param storage Хранилище
 * @param staged Незакоммиченные объекты этой правки
 * @param nextKey Новый ключ
 * @param previousKey Текущий ключ документа или null
 * @param body Байты
 * @param contentType Проверенный MIME
 */
export const stageReplacement = async (
    storage: ObjectStorage,
    staged: StagedObject[],
    nextKey: string,
    previousKey: string | null,
    body: Buffer,
    contentType: string,
): Promise<void> => {
    if (previousKey && nextKey === previousKey) {
        throw new Error('Replacement would overwrite the published object');
    }
    await storage.put(nextKey, body, contentType);
    staged.push({ nextKey, previousKey });
};

/**
 * Удаляет объекты, которые расходятся с сохранённым документом.
 * Если документ уже ссылается на все новые ключи, удаляются предыдущие.
 * Иначе удаляются новые ключи, на которые документ не перешёл.
 * Ошибка удаления одного ключа не отменяет остальные и не бросается наружу:
 * отдача идёт по ключу из документа, лишний объект только занимает место.
 * @param storage Хранилище
 * @param staged Что успели записать
 * @param liveKeys Ключи из документа
 * @returns true, если документ ссылается на каждый новый ключ
 */
export const releaseStagedObjects = async (
    storage: ObjectStorage,
    staged: readonly StagedObject[],
    liveKeys: ReadonlySet<string>,
): Promise<boolean> => {
    if (staged.length === 0) {
        return false;
    }
    const committed = staged.every((item) => liveKeys.has(item.nextKey));
    const doomed: string[] = [];
    if (committed) {
        for (const item of staged) {
            if (
                item.previousKey
                && item.previousKey !== item.nextKey
                && !liveKeys.has(item.previousKey)
            ) {
                doomed.push(item.previousKey);
            }
        }
    } else {
        for (const item of staged) {
            if (!liveKeys.has(item.nextKey)) {
                doomed.push(item.nextKey);
            }
        }
    }
    await Promise.all([...new Set(doomed)].map(async (key) => {
        try {
            await storage.delete(key);
        } catch (err) {
            console.error('Staged media cleanup failed:', err);
        }
    }));
    return committed;
};

/**
 * После ошибки сохранения приводит хранилище к документу в базе.
 * Если базу прочитать не удалось, новые объекты не удаляются: прежний ключ
 * и так не перезаписан, а удалить новый вслепую опасно, если save всё же прошёл.
 * @param storage Хранилище
 * @param staged Что успели записать
 * @param readLiveKeys Чтение ключей документа из базы
 */
export const rollbackUncommittedMedia = async (
    storage: ObjectStorage,
    staged: readonly StagedObject[],
    readLiveKeys: () => Promise<ReadonlySet<string>>,
): Promise<void> => {
    if (staged.length === 0) {
        return;
    }
    try {
        const live = await readLiveKeys();
        await releaseStagedObjects(storage, staged, live);
    } catch (err) {
        console.error('Staged media cleanup failed:', err);
    }
};
