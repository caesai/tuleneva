/**
 * @file Повтор запуска MongoMemoryServer при ошибке занятого порта.
 */
import { describe, expect, it, vi } from 'vitest';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import {
    createMongoMemoryServerWithRetry,
    isMongoMemoryPortInUseError,
} from '../helpers/mongoMemoryServer';

/** Заглушка сервера: retry-хелпер возвращает то, что отдала фабрика. */
const fakeServer = { id: 'mongo' } as unknown as MongoMemoryServer;

describe('isMongoMemoryPortInUseError', () => {
    it('узнаёт сообщение mongodb-memory-server и stdout mongod', () => {
        expect(isMongoMemoryPortInUseError(new Error('Port "41697" already in use'))).toBe(true);
        expect(isMongoMemoryPortInUseError(new Error('listen: Address already in use'))).toBe(true);
    });

    it('не считает занятым портом прочие ошибки старта', () => {
        expect(isMongoMemoryPortInUseError(new Error('Instance Failed to start'))).toBe(false);
        expect(isMongoMemoryPortInUseError('Port "41697" already in use')).toBe(false);
        expect(isMongoMemoryPortInUseError(null)).toBe(false);
    });
});

describe('createMongoMemoryServerWithRetry', () => {
    it('возвращает сервер с первой успешной попытки', async () => {
        const create = vi.fn().mockResolvedValue(fakeServer);

        await expect(createMongoMemoryServerWithRetry({ create, delayMs: 0 })).resolves.toBe(fakeServer);
        expect(create).toHaveBeenCalledTimes(1);
    });

    it('повторяет create после Port already in use и отдаёт сервер', async () => {
        const create = vi.fn()
            .mockRejectedValueOnce(new Error('Port "41697" already in use'))
            .mockRejectedValueOnce(new Error('address already in use'))
            .mockResolvedValueOnce(fakeServer);

        await expect(createMongoMemoryServerWithRetry({
            create,
            attempts: 4,
            delayMs: 0,
        })).resolves.toBe(fakeServer);
        expect(create).toHaveBeenCalledTimes(3);
    });

    it('не повторяет ошибки, которые не связаны с портом', async () => {
        const failure = new Error('binary download failed');
        const create = vi.fn().mockRejectedValue(failure);

        await expect(createMongoMemoryServerWithRetry({
            create,
            attempts: 4,
            delayMs: 0,
        })).rejects.toBe(failure);
        expect(create).toHaveBeenCalledTimes(1);
    });

    it('бросает последнюю ошибку порта, когда попытки кончились', async () => {
        const first = new Error('Port "11111" already in use');
        const last = new Error('Port "22222" already in use');
        const create = vi.fn()
            .mockRejectedValueOnce(first)
            .mockRejectedValueOnce(last);

        await expect(createMongoMemoryServerWithRetry({
            create,
            attempts: 2,
            delayMs: 0,
        })).rejects.toBe(last);
        expect(create).toHaveBeenCalledTimes(2);
    });
});
