/**
 * @file Повторный запуск MongoMemoryServer при гонке эфемерных портов.
 * Vitest поднимает много тестовых файлов сразу; get-port иногда отдаёт один
 * и тот же свободный порт двум mongod до bind.
 */
import { MongoMemoryServer } from 'mongodb-memory-server';
import { caughtMessage } from '../../caughtError';

/** Сколько раз вызывать create, включая первую попытку. */
const DEFAULT_ATTEMPTS = 5;

/** Базовая пауза перед повтором, мс. На попытке N ждём delayMs * N. */
const DEFAULT_DELAY_MS = 40;

/**
 * Опции повтора запуска MongoMemoryServer.
 * `create` подменяется в unit-тестах, чтобы не поднимать mongod.
 */
export type MongoMemoryServerRetryOptions = {
    /** Сколько раз вызывать create, включая первую попытку */
    attempts?: number;
    /** Базовая пауза перед повтором, мс */
    delayMs?: number;
    /** Фабрика сервера; по умолчанию `MongoMemoryServer.create` */
    create?: () => Promise<MongoMemoryServer>;
};

/**
 * Пауза между попытками запуска.
 * @param ms Длительность в миллисекундах
 * @returns Promise, который резолвится после паузы
 */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => {
    setTimeout(resolve, ms);
});

/**
 * Проверяет, что mongod не смог занять выбранный порт.
 * Сообщение библиотеки: `Port "41697" already in use`; в stdout mongod —
 * `address already in use`.
 * @param error Значение из catch при `MongoMemoryServer.create`
 * @returns true, если это гонка порта и запуск можно повторить
 */
export const isMongoMemoryPortInUseError = (error: unknown): boolean => {
    const message = caughtMessage(error) ?? '';
    return /Port "\d+" already in use/i.test(message) || /address already in use/i.test(message);
};

/**
 * Поднимает MongoMemoryServer и повторяет запуск при гонке портов.
 * Другие ошибки старта пробрасываются сразу, без повтора.
 * @param options Число попыток, пауза и фабрика сервера
 * @returns Запущенный MongoMemoryServer
 */
export const createMongoMemoryServerWithRetry = async (
    options: MongoMemoryServerRetryOptions = {},
): Promise<MongoMemoryServer> => {
    const attempts = options.attempts ?? DEFAULT_ATTEMPTS;
    const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
    const create = options.create ?? (() => MongoMemoryServer.create());

    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        try {
            return await create();
        } catch (error) {
            lastError = error;
            if (!isMongoMemoryPortInUseError(error) || attempt === attempts) {
                throw error;
            }
            await sleep(delayMs * attempt);
        }
    }

    throw lastError;
};
