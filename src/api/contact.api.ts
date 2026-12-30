/**
 * @file Письма с главной. Отправка публичная, ящик — только super_admin.
 * В ответах гостю нет контактов владельца.
 */
import { DEV_URL, getAuthHeaders } from '@/api/base.api.ts';
import type {
    ContactCreateResponse,
    ContactListResponse,
    ContactMessageView,
} from '../../shared/contactMessage.ts';

/** Тело POST /api/contact. `website` — ловушка, человек её не заполняет. */
export interface ContactCreateBody {
    message: string;
    contact?: string;
    website?: string;
}

/**
 * Текст ошибки из JSON `{ message }` либо запасная фраза.
 * @param response Ответ, который уже не ok
 * @param fallback Фраза, если тела нет
 * @returns Строка для экрана
 */
export const readContactError = async (
    response: Response,
    fallback: string,
): Promise<string> => {
    try {
        const data = await response.json() as { message?: string };
        return data.message || fallback;
    } catch {
        return fallback;
    }
};

/**
 * Отправляет письмо без входа.
 * @param body Текст, необязательный контакт и ловушка
 * @returns Ответ POST /api/contact. 201 `{ ok: true, telegramReplyUrl? }`, 400 или 429 `{ message }`
 */
export const APIPostContact = (body: ContactCreateBody): Promise<Response> => (
    fetch(`${DEV_URL}/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    })
);

/**
 * Читает успех отправки. Ссылка на бота необязательна: без имени бота её нет.
 * Чужое тело не считается успехом.
 * @param response Успешный ответ
 * @returns ok и необязательная ссылка
 */
export const readContactCreate = async (response: Response): Promise<ContactCreateResponse> => {
    const data = await response.json() as Partial<ContactCreateResponse>;
    if (!data || data.ok !== true) {
        throw new Error('bad contact create');
    }
    if (data.telegramReplyUrl != null && typeof data.telegramReplyUrl !== 'string') {
        throw new Error('bad contact create');
    }
    return data.telegramReplyUrl
        ? { ok: true, telegramReplyUrl: data.telegramReplyUrl }
        : { ok: true };
};

/** Ответ GET /api/contact/unread-count. */
export interface ContactUnreadCount {
    unreadCount: number;
}

/**
 * Число непрочитанных для точки на /app и плитки /admin. Тексты писем не приходят.
 * @returns Ответ GET /api/contact/unread-count. 401 без сессии, 403 не super_admin
 */
export const APIUnreadContactCount = (): Promise<Response> => (
    fetch(`${DEV_URL}/contact/unread-count`, {
        method: 'GET',
        headers: getAuthHeaders(),
    })
);

/**
 * Читает число. Чужое или битое тело не становится нулём.
 * @param response Успешный ответ
 * @returns Неотрицательное целое
 */
export const readUnreadCount = async (response: Response): Promise<ContactUnreadCount> => {
    const data = await response.json() as { unreadCount?: unknown };
    if (
        !data
        || typeof data.unreadCount !== 'number'
        || !Number.isInteger(data.unreadCount)
        || data.unreadCount < 0
    ) {
        throw new Error('bad unread count');
    }
    return { unreadCount: data.unreadCount };
};

/**
 * Список писем для super_admin.
 * @returns Ответ GET /api/contact. 401 без сессии, 403 не super_admin
 */
export const APIListContactMessages = (): Promise<Response> => (
    fetch(`${DEV_URL}/contact`, {
        method: 'GET',
        headers: getAuthHeaders(),
    })
);

/**
 * Читает список. Пустое или битое тело не становится ящиком.
 * @param response Успешный ответ
 * @returns Письма и число непрочитанных
 */
export const readContactList = async (response: Response): Promise<ContactListResponse> => {
    const data = await response.json() as Partial<ContactListResponse>;
    if (!data || !Array.isArray(data.messages) || typeof data.unreadCount !== 'number') {
        throw new Error('bad contact list');
    }
    return {
        messages: data.messages.map((item) => ({
            ...item,
            telegramLinked: Boolean(item.telegramLinked),
            telegramUsername: item.telegramUsername ?? null,
            telegramFirstName: item.telegramFirstName ?? null,
            thread: Array.isArray(item.thread) ? item.thread : [],
        })),
        unreadCount: data.unreadCount,
    };
};

/**
 * Помечает письмо прочитанным или нет.
 * @param id Id письма
 * @param read Новое значение
 * @returns Ответ PATCH /api/contact/:id/read
 */
export const APISetContactRead = (id: string, read: boolean): Promise<Response> => (
    fetch(`${DEV_URL}/contact/${id}/read`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ read }),
    })
);

/**
 * Удаляет письмо.
 * @param id Id письма
 * @returns Ответ DELETE /api/contact/:id. Успех — 204
 */
export const APIDeleteContactMessage = (id: string): Promise<Response> => (
    fetch(`${DEV_URL}/contact/${id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
    })
);

/**
 * Отправляет ответ гостю в Telegram.
 * @param id Id письма
 * @param text Текст ответа
 * @returns Ответ POST /api/contact/:id/reply
 */
export const APIReplyContactMessage = (id: string, text: string): Promise<Response> => (
    fetch(`${DEV_URL}/contact/${id}/reply`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ text }),
    })
);

/**
 * Достаёт обновлённое письмо из ответа PATCH.
 * @param response Успешный ответ
 * @returns Письмо
 */
export const readContactMessage = async (response: Response): Promise<ContactMessageView> => {
    const data = await response.json() as { message?: ContactMessageView };
    if (!data?.message?.id) {
        throw new Error('bad contact message');
    }
    return {
        ...data.message,
        telegramLinked: Boolean(data.message.telegramLinked),
        telegramUsername: data.message.telegramUsername ?? null,
        telegramFirstName: data.message.telegramFirstName ?? null,
        thread: Array.isArray(data.message.thread) ? data.message.thread : [],
    };
};
