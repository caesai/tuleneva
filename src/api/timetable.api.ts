import type { TRehearsalType } from '@/types/timetable.types.ts';
import { getTelegramInitData } from '@/auth/calendarAuth.ts';
import {
    BOOK_URL,
    CANCEL_URL,
    CLOSED_DAYS_URL,
    HOURS_URL,
    TIMETABLE_URL,
    getAuthHeaders,
} from './base.api.ts';

/**
 * Заголовки календаря. Без JWT прикладывает init data, чтобы гость из списка
 * подтвердил личность. Строка init data в консоль не пишется.
 * @returns Заголовки fetch
 */
const calendarHeaders = (): HeadersInit => {
    const headers = getAuthHeaders() as Record<string, string>;
    if (!headers.Authorization) {
        const initData = getTelegramInitData();
        if (initData) {
            headers['X-Telegram-Init-Data'] = initData;
        }
    }
    return headers;
};

/**
 * Получает расписание (список дат с бронированиями) на указанную дату (месяц).
 * @param date - Дата в формате 'DD/MM/YYYY'.
 * @returns {Promise<Response>} Ответ сервера со списком дат.
 */
export const APIGetTimeTable = async (date: string) => {
    return await fetch(TIMETABLE_URL + '?date=' + date, {
        method: 'GET',
        headers: calendarHeaders(),
    });
};

/**
 * Получает список забронированных часов на конкретную дату.
 * Без валидного JWT участника в ответе только hour и rehearsalType; PII — с Bearer-токеном (role !== guest).
 * @param date - Дата в формате 'DD/MM/YYYY'.
 * @returns {Promise<Response>} Ответ сервера со списком часов.
 */
export const APIGetHours = async (date: string): Promise<Response> => {
    return await fetch(HOURS_URL + '?date=' + date, {
        method: 'GET',
        headers: calendarHeaders(),
    });
};

/**
 * Разбирает отказ POST /api/book: часы, которые сервер не принял, и текст для тоста.
 * @param response Ответ с ok: false
 * @returns Сообщение и часы, которые нужно снять с выбора
 */
export const readBookFailure = async (response: Response): Promise<{
    message: string;
    rejectedHours: string[];
}> => {
    const body = await response.json().catch(() => null) as {
        pastHours?: unknown;
        invalidHours?: unknown;
        conflictingHours?: unknown;
        closedHours?: unknown;
        closed?: unknown;
    } | null;
    const rejectedHours = [body?.pastHours, body?.invalidHours, body?.conflictingHours, body?.closedHours]
        .flatMap((value) => (
            Array.isArray(value)
                ? value.filter((hour): hour is string => typeof hour === 'string')
                : []
        ));

    if (body?.closed === true) {
        return { message: 'В этот день студия закрыта.', rejectedHours };
    }
    if (response.status === 409) {
        return { message: 'Это время уже занято.', rejectedHours };
    }
    if (Array.isArray(body?.pastHours) && body.pastHours.length > 0) {
        return { message: 'Нельзя бронировать прошедшее время.', rejectedHours };
    }
    if (Array.isArray(body?.invalidHours) && body.invalidHours.length > 0) {
        return { message: 'Эти часы вне расписания студии.', rejectedHours };
    }
    if (response.status === 403) {
        return { message: 'Бронирование недоступно.', rejectedHours };
    }
    return { message: 'Не удалось забронировать время.', rejectedHours };
};

/**
 * Бронирует репетицию.
 * @param date - Дата репетиции DD/MM/YYYY.
 * @param hours - Массив выбранных часов.
 * @param band_name - Название группы (опционально).
 * @param rehearsalType - Тип слота.
 * @returns Ответ POST /api/book. 201 — документ дня, 409 — conflictingHours.
 */
export const APIPostBookRehearsal = async (date: string, hours: string[], band_name?: string, rehearsalType?: TRehearsalType) => {
    return await fetch(BOOK_URL, {
        method: 'POST',
        body: JSON.stringify({
            date,
            hours,
            band_name,
            rehearsalType,
        }),
        headers: getAuthHeaders(),
    });
};

/**
 * Закрывает день целиком. Сообщения в Telegram уходят только при notify: true.
 * @param date Дата DD/MM/YYYY
 * @param note Короткий комментарий, можно пустой
 * @param notify true — явно подтверждённая отправка записавшимся
 * @returns Ответ POST /api/closed-days
 */
export const APICloseStudioDay = async (
    date: string,
    note: string,
    notify: boolean,
): Promise<Response> => {
    return await fetch(CLOSED_DAYS_URL, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ date, note, notify }),
    });
};

/**
 * Снова открывает день. Уведомление не отправляется.
 * @param date Дата DD/MM/YYYY
 * @returns Ответ DELETE /api/closed-days
 */
export const APIReopenStudioDay = async (date: string): Promise<Response> => {
    return await fetch(CLOSED_DAYS_URL, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({ date }),
    });
};

/**
 * Отменяет бронирование репетиции.
 * Тело ответа разбирает страница: 409 значит, что слот уже изменился.
 * @param date - Дата репетиции DD/MM/YYYY.
 * @param hours - Массив часов для отмены.
 * @returns Ответ DELETE /api/cancel
 */
export const APICancelBooking = async (date: string, hours: string[]): Promise<Response> => {
    return await fetch(CANCEL_URL, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({
            date,
            hours,
        }),
    });
};
