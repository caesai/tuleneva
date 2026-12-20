/**
 * @file JSON-запрос для экранов админки и аренды.
 * Повтор 401/403 включается явно: правки на этих страницах его не делают.
 * Текст ошибки берётся из JSON `message`, как у текущих читалок аренды, броней и писем.
 */
import { retryOnceIfUnauthorized } from '@/api/retryUnauthorized.ts';

/** Поле JSON, из которого можно взять текст ошибки. */
export type RequestJsonErrorField = 'message' | 'error';

/**
 * Настройки одного вызова {@link requestJson}.
 */
export interface RequestJsonOptions<T> {
    /**
     * Повторить запрос один раз при 401/403.
     * По умолчанию выключено: так ведут себя правки, а не первая загрузка.
     */
    retryUnauthorized?: boolean;
    /**
     * Свой разбор успешного тела. Нужен, когда ответ проверяют отдельно
     * (`readContactList`, `readContactMessage`).
     */
    readSuccess?: (response: Response) => Promise<T>;
    /**
     * Успех без тела, например DELETE 204.
     * `data` тогда `undefined`.
     */
    emptySuccess?: boolean;
    /**
     * Поля JSON ошибки по порядку. По умолчанию только `message`.
     */
    errorFields?: RequestJsonErrorField[];
    /**
     * Не читать тело ошибки: на экран всегда уходит запасная фраза.
     */
    ignoreErrorBody?: boolean;
}

/** Успешный JSON-ответ. */
export interface RequestJsonSuccess<T> {
    ok: true;
    data: T;
    status: number;
    error?: undefined;
    cause?: undefined;
}

/** Отказ сервера или сбой сети. */
export interface RequestJsonFailure {
    ok: false;
    error: string;
    /** Есть у ответа сервера; у сетевого сбоя нет. */
    status?: number;
    /**
     * Исходное исключение, если запрос или разбор тела бросили ошибку.
     * Нужен вызывающему коду, где сеть и HTTP показывают разные фразы.
     */
    cause?: unknown;
}

/** Результат {@link requestJson}. */
export type RequestJsonResult<T> = RequestJsonSuccess<T> | RequestJsonFailure;

/**
 * Текст ошибки из JSON либо запасная фраза.
 * Тело читается один раз. Пустая строка в поле не считается текстом.
 * @param response Ответ, который уже не ok
 * @param fallback Фраза, если тела нет или поля пустые
 * @param errorFields Поля по порядку; по умолчанию `message`
 * @returns Строка для экрана
 */
export const readJsonError = async (
    response: Response,
    fallback: string,
    errorFields: RequestJsonErrorField[] = ['message'],
): Promise<string> => {
    try {
        const data = await response.json() as Partial<Record<RequestJsonErrorField, unknown>>;
        for (const field of errorFields) {
            const value = data?.[field];
            if (value) {
                return String(value);
            }
        }
        return fallback;
    } catch {
        return fallback;
    }
};

/**
 * Выполняет запрос, при необходимости повторяет 401/403 и разбирает JSON.
 * Сетевой сбой не бросает наружу: возвращает запасную фразу и `cause`.
 *
 * @param request Функция запроса. При повторе должна читать токен заново.
 * @param fallbackError Фраза, если сервер не дал текст или сеть упала
 * @param options Повтор, разбор успеха и поля ошибки
 * @returns Успех с телом и статусом либо ошибка для экрана
 */
export const requestJson = async <T>(
    request: () => Promise<Response>,
    fallbackError: string,
    options: RequestJsonOptions<T> = {},
): Promise<RequestJsonResult<T>> => {
    try {
        const response = options.retryUnauthorized
            ? await retryOnceIfUnauthorized(request)
            : await request();
        if (!response.ok) {
            const error = options.ignoreErrorBody
                ? fallbackError
                : await readJsonError(
                    response,
                    fallbackError,
                    options.errorFields ?? ['message'],
                );
            return { ok: false, error, status: response.status };
        }
        let data: T;
        if (options.emptySuccess) {
            data = undefined as T;
        } else if (options.readSuccess) {
            data = await options.readSuccess(response);
        } else {
            data = await response.json() as T;
        }
        return { ok: true, data, status: response.status };
    } catch (cause) {
        return { ok: false, error: fallbackError, cause };
    }
};
