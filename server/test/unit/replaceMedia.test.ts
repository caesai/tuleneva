/**
 * @file Замена не затирает опубликованный объект, пока документ на него ссылается.
 */
import { describe, expect, it } from 'vitest';
import {
    nextCollectionCoverKey,
    nextTrackCoverKey,
    referencedMediaKeys,
    releaseStagedObjects,
    rollbackUncommittedMedia,
    stageReplacement,
    type StagedObject,
} from '../../music/replaceMedia';
import { audioObjectKey, versionedAudioObjectKey } from '../../storage/objectKey';
import { MemoryObjectStorage } from '../../storage/memoryStorage';

const id = 'd'.repeat(24);

/**
 * Читает объект целиком.
 * @param storage Память
 * @param key Ключ
 * @returns Байты или null
 */
const readStored = async (
    storage: MemoryObjectStorage,
    key: string,
): Promise<Buffer | null> => {
    const opened = await storage.open(key);
    if (!opened) {
        return null;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of opened.stream) {
        chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
};

describe('replaceMedia', () => {
    it('оставляет прежние байты, если документ не перешёл на новый ключ', async () => {
        const storage = new MemoryObjectStorage();
        const current = audioObjectKey(id);
        const next = versionedAudioObjectKey(id, 2);
        await storage.put(current, Buffer.from('old-audio'), 'audio/mpeg');
        const staged: StagedObject[] = [];
        await stageReplacement(storage, staged, next, current, Buffer.from('new-audio'), 'audio/mpeg');
        expect((await readStored(storage, current))?.toString()).toBe('old-audio');
        expect((await readStored(storage, next))?.toString()).toBe('new-audio');

        const committed = await releaseStagedObjects(
            storage,
            staged,
            referencedMediaKeys(current),
        );
        expect(committed).toBe(false);
        expect((await readStored(storage, current))?.toString()).toBe('old-audio');
        expect(await readStored(storage, next)).toBeNull();
    });

    it('после сохранения отдаёт новый ключ и удаляет предыдущий', async () => {
        const storage = new MemoryObjectStorage();
        const current = audioObjectKey(id);
        const next = versionedAudioObjectKey(id, 2);
        await storage.put(current, Buffer.from('old-audio'), 'audio/mpeg');
        const staged: StagedObject[] = [];
        await stageReplacement(storage, staged, next, current, Buffer.from('new-audio'), 'audio/mpeg');
        const committed = await releaseStagedObjects(storage, staged, referencedMediaKeys(next));
        expect(committed).toBe(true);
        expect(await readStored(storage, current)).toBeNull();
        expect((await readStored(storage, next))?.toString()).toBe('new-audio');
    });

    it('не удаляет новый ключ, если после ошибки базу прочитать не удалось', async () => {
        const storage = new MemoryObjectStorage();
        const current = audioObjectKey(id);
        const next = versionedAudioObjectKey(id, 3);
        await storage.put(current, Buffer.from('old-audio'), 'audio/mpeg');
        const staged: StagedObject[] = [];
        await stageReplacement(storage, staged, next, current, Buffer.from('new-audio'), 'audio/mpeg');
        await rollbackUncommittedMedia(storage, staged, async () => {
            throw new Error('db down');
        });
        expect((await readStored(storage, current))?.toString()).toBe('old-audio');
        expect((await readStored(storage, next))?.toString()).toBe('new-audio');
    });

    it('отказывается писать поверх текущего ключа', async () => {
        const storage = new MemoryObjectStorage();
        const current = audioObjectKey(id);
        await storage.put(current, Buffer.from('old-audio'), 'audio/mpeg');
        const staged: StagedObject[] = [];
        await expect(stageReplacement(
            storage,
            staged,
            current,
            current,
            Buffer.from('new-audio'),
            'audio/mpeg',
        )).rejects.toThrow(/published object/);
        expect(staged).toEqual([]);
        expect((await readStored(storage, current))?.toString()).toBe('old-audio');
    });

    it('первую обложку кладёт без номера, замену — с номером', () => {
        expect(nextTrackCoverKey(id, 1, 'jpg', null)).toBe(`music/${id}/cover.jpg`);
        expect(nextTrackCoverKey(id, 2, 'png', `music/${id}/cover.jpg`)).toBe(`music/${id}/cover.2.png`);
        expect(nextCollectionCoverKey(id, 1, 'webp', undefined)).toBe(
            `music/collections/${id}/cover.webp`,
        );
        expect(nextCollectionCoverKey(id, 4, 'jpg', `music/collections/${id}/cover.webp`)).toBe(
            `music/collections/${id}/cover.4.jpg`,
        );
    });
});
