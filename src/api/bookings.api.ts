/**
 * @file Сводка броней для админки. Участник этот адрес не вызывает.
 * Ответ — часы и сессии за месяц, без сумм аренды.
 */
import { DEV_URL, getAuthHeaders } from '@/api/base.api.ts';

/**
 * Текст ошибки из JSON `{ message }` либо запасная фраза.
 * @param response Ответ, который уже не ok
 * @param fallback Фраза, если тела нет
 * @returns Строка для экрана
 */
export const readBookingStatsError = async (
    response: Response,
    fallback = 'Не удалось загрузить брони',
): Promise<string> => {
    try {
        const data = await response.json() as { message?: string };
        return data.message || fallback;
    } catch {
        return fallback;
    }
};

/**
 * Сводка броней за месяц.
 * @param month YYYY-MM. Без месяца сервер берёт текущий месяц Москвы
 * @returns Ответ GET /api/bookings/stats. 403, если роль не admin и не super_admin
 */
export const APIGetBookingStats = (month?: string | null): Promise<Response> => {
    const params = new URLSearchParams();
    if (month) {
        params.set('month', month);
    }
    const query = params.toString();
    return fetch(`${DEV_URL}/bookings/stats${query ? `?${query}` : ''}`, {
        method: 'GET',
        headers: getAuthHeaders(),
    });
};
