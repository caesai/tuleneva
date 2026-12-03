/**
 * @file Журнал аренды. Участник ходит в `/api/rent/me`, админ — в `/api/rent/admin`.
 * Оплаты онлайн нет: админ отмечает принятые рубли или списание.
 */
import { DEV_URL, getAuthHeaders } from '@/api/base.api.ts';

const rentUrl = `${DEV_URL}/rent`;

/**
 * Текст ошибки из JSON `{ message }` либо запасная фраза.
 * Тело ответа читается один раз.
 * @param response Ответ, который уже не ok
 * @param fallback Фраза, если тела нет
 * @returns Строка для экрана
 */
export const readRentError = async (response: Response, fallback: string): Promise<string> => {
    try {
        const data = await response.json() as { message?: string };
        return data.message || fallback;
    } catch {
        return fallback;
    }
};

/**
 * Свой журнал аренды. Чужих месяцев в ответе нет.
 * @returns Ответ GET /api/rent/me. 401 без сессии.
 */
export const APIGetMyRent = async (): Promise<Response> => (
    fetch(`${rentUrl}/me`, {
        method: 'GET',
        headers: getAuthHeaders(),
    })
);

/**
 * Журнал всех участников аренды.
 * @returns Ответ GET /api/rent/admin. 403, если роль не admin и не super_admin.
 */
export const APIGetRentAdmin = async (): Promise<Response> => (
    fetch(`${rentUrl}/admin`, {
        method: 'GET',
        headers: getAuthHeaders(),
    })
);

/**
 * Сохраняет общую сумму с указанного месяца.
 * @param body Рубли и месяц YYYY-MM
 * @returns Ответ PUT /api/rent/admin/rate
 */
export const APISetRentRate = async (body: {
    amountRubles: number;
    effectiveMonth: string;
}): Promise<Response> => (
    fetch(`${rentUrl}/admin/rate`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(body),
    })
);

/**
 * Добавляет человека в общий взнос.
 * @param body Id пользователя и нужно ли сразу списать текущий месяц
 * @returns Ответ POST /api/rent/admin/contributors
 */
export const APIAddRentContributor = async (body: {
    userId: string;
    waiveCurrentMonth?: boolean;
}): Promise<Response> => (
    fetch(`${rentUrl}/admin/contributors`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(body),
    })
);

/**
 * Убирает человека из будущих месяцев. Уже открытый месяц остаётся.
 * @param userId Id пользователя
 * @returns Ответ DELETE /api/rent/admin/contributors/:userId
 */
export const APIRemoveRentContributor = async (userId: string): Promise<Response> => (
    fetch(`${rentUrl}/admin/contributors/${userId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
    })
);

/**
 * Отмечает принятую сумму. Полная оплата — это весь остаток.
 * @param userId Id участника
 * @param month Месяц YYYY-MM
 * @param amountRubles Целые рубли, не больше остатка
 * @returns Ответ POST .../payments
 */
export const APIRecordRentPayment = async (
    userId: string,
    month: string,
    amountRubles: number,
): Promise<Response> => (
    fetch(`${rentUrl}/admin/charges/${userId}/${month}/payments`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ amountRubles }),
    })
);

/**
 * Списывает остаток месяца.
 * @param userId Id участника
 * @param month Месяц YYYY-MM
 * @returns Ответ POST .../waive
 */
export const APIWaiveRentMonth = async (userId: string, month: string): Promise<Response> => (
    fetch(`${rentUrl}/admin/charges/${userId}/${month}/waive`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: '{}',
    })
);
