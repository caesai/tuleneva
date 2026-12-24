/**
 * @file Кэш квадратов черновиков на /admin/music.
 * Ответ черновика — `private, no-store`, а `<img>` не шлёт JWT, поэтому байты качает страница.
 * Ключ — полный URL с `?v=`: новая обложка получает новый адрес и качается снова.
 */
import { fetchTrackBlob } from '@/api/music.api.ts';

/** Уже собранный object URL по адресу миниатюры. */
const readyUrls = new Map<string, string>();
/** Тот же адрес, пока байты ещё едут: второй CoverThumb не открывает второй запрос. */
const pendingUrls = new Map<string, Promise<string>>();
/** Сброс кэша: поздний ответ старого запроса не кладёт blob обратно. */
let cacheEpoch = 0;

/**
 * Готовый blob-URL черновика, если этот `?v=` уже скачан.
 * @param src Путь `/api/music/.../thumb?v=`
 * @returns Object URL или null
 */
export const peekDraftCoverThumb = (src: string): string | null => (
    readyUrls.get(src) ?? null
);

/**
 * Качает квадрат черновика один раз на URL. Повтор того же `?v=` берёт кэш.
 * Смена версии — другой ключ, старый кадр не отдаётся.
 * @param src Путь миниатюры с версией байтов
 * @returns Object URL; отзывает {@link clearDraftCoverThumbCache}, не вызывающий код
 */
export const loadDraftCoverThumb = (src: string): Promise<string> => {
    const ready = readyUrls.get(src);
    if (ready) {
        return Promise.resolve(ready);
    }
    const pending = pendingUrls.get(src);
    if (pending) {
        return pending;
    }
    const epoch = cacheEpoch;
    const request = fetchTrackBlob(src).then((url) => {
        if (epoch !== cacheEpoch) {
            URL.revokeObjectURL(url);
            return url;
        }
        pendingUrls.delete(src);
        readyUrls.set(src, url);
        return url;
    }).catch((err: unknown) => {
        if (epoch === cacheEpoch) {
            pendingUrls.delete(src);
        }
        throw err;
    });
    pendingUrls.set(src, request);
    return request;
};

/**
 * Сбрасывает кэш и отзывает object URL. Нужен тестам, чтобы соседний кейс не видел чужой blob.
 */
export const clearDraftCoverThumbCache = (): void => {
    cacheEpoch += 1;
    pendingUrls.clear();
    for (const url of readyUrls.values()) {
        URL.revokeObjectURL(url);
    }
    readyUrls.clear();
};
