/**
 * @file Журнал студии. Участник ходит в `/api/rent/me`, админ — в `/api/rent/admin`.
 * Оплаты онлайн нет: админ записывает перевод в общий котёл и может удалить платёж.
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
 * Свой журнал. Чужих платежей в ответе нет.
 * @returns Ответ GET /api/rent/me. 401 без сессии.
 */
export const APIGetMyRent = async (): Promise<Response> => (
    fetch(`${rentUrl}/me`, {
        method: 'GET',
        headers: getAuthHeaders(),
    })
);

/**
 * Журнал целей, платежей и участников.
 * @returns Ответ GET /api/rent/admin. 403, если роль не admin и не super_admin.
 */
export const APIGetRentAdmin = async (): Promise<Response> => (
    fetch(`${rentUrl}/admin`, {
        method: 'GET',
        headers: getAuthHeaders(),
    })
);

/**
 * Добавляет цель. Основная может быть только постоянной.
 * @param body Название, сумма, вид и месяц открытия
 * @returns Ответ POST /api/rent/admin/goals
 */
export const APICreateRentGoal = async (body: {
    title: string;
    amountRubles: number;
    kind: 'permanent' | 'oneoff';
    openedMonth: string;
    main?: boolean;
}): Promise<Response> => (
    fetch(`${rentUrl}/admin/goals`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(body),
    })
);

/**
 * Меняет сумму, название или останавливает цель.
 * @param goalId Id цели
 * @param body Что сохранить. Прошлый месяц сервер не примет
 * @returns Ответ PATCH /api/rent/admin/goals/:goalId
 */
export const APIUpdateRentGoal = async (
    goalId: string,
    body: {
        title?: string;
        amountRubles?: number;
        effectiveMonth?: string;
        retiredMonth?: string;
    },
): Promise<Response> => (
    fetch(`${rentUrl}/admin/goals/${goalId}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify(body),
    })
);

/**
 * Удаляет цель, которая ещё не вошла в прошлый месяц.
 * @param goalId Id цели
 * @returns Ответ DELETE /api/rent/admin/goals/:goalId
 */
export const APIDeleteRentGoal = async (goalId: string): Promise<Response> => (
    fetch(`${rentUrl}/admin/goals/${goalId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
    })
);

/**
 * Добавляет человека в участники целей.
 * @param body Id пользователя
 * @returns Ответ POST /api/rent/admin/contributors
 */
export const APIAddRentContributor = async (body: {
    userId: string;
}): Promise<Response> => (
    fetch(`${rentUrl}/admin/contributors`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(body),
    })
);

/**
 * Убирает человека из участников.
 * С `eraseHistory` также стирает его старые начисления, но не платежи котла.
 * @param userId Id пользователя
 * @param options Оставить старые начисления или стереть их
 * @returns Ответ DELETE /api/rent/admin/contributors/:userId
 */
export const APIRemoveRentContributor = async (
    userId: string,
    options?: { eraseHistory?: boolean },
): Promise<Response> => (
    fetch(`${rentUrl}/admin/contributors/${userId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({ eraseHistory: options?.eraseHistory === true }),
    })
);

/**
 * Удаляет одну старую отметку внутри начисления.
 * @param userId Id человека
 * @param month Месяц YYYY-MM
 * @param paymentId Id платежа
 * @returns Ответ DELETE .../payments/:paymentId
 */
export const APIDeleteRentPayment = async (
    userId: string,
    month: string,
    paymentId: string,
): Promise<Response> => (
    fetch(`${rentUrl}/admin/charges/${userId}/${month}/payments/${paymentId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
    })
);

/**
 * Очищает платежи, старые начисления и список участников. Цели остаются.
 * @returns Ответ POST /api/rent/admin/reset
 */
export const APIResetRentLedger = async (): Promise<Response> => (
    fetch(`${rentUrl}/admin/reset`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ confirm: true }),
    })
);

/**
 * Записывает платёж в общий котёл месяца.
 * @param body Месяц, сумма и либо userId, либо имя. Дата и заметка необязательны
 * @returns Ответ POST /api/rent/admin/payments. 403, если роль не admin и не super_admin
 */
export const APIRecordRentMovement = async (body: {
    month: string;
    amountRubles: number;
    userId?: string;
    payerName?: string;
    paidOn?: string;
    note?: string;
}): Promise<Response> => (
    fetch(`${rentUrl}/admin/payments`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(body),
    })
);

/**
 * Удаляет платёж котла.
 * @param paymentId Id платежа
 * @returns Ответ DELETE /api/rent/admin/income/:paymentId
 */
export const APIDeleteRentIncome = async (paymentId: string): Promise<Response> => (
    fetch(`${rentUrl}/admin/income/${paymentId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
    })
);
