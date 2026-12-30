/**
 * @file Разбор тела POST /api/contact/:id/reply.
 */
import { CONTACT_THREAD_TEXT_MAX_LENGTH } from '../../shared/contactMessage';

/** Результат разбора ответа студии. */
export type ContactReplyParseResult =
    | { ok: true; text: string }
    | { ok: false; message: string };

/**
 * Проверяет текст ответа super_admin.
 * @param body Тело JSON
 * @returns Обрезанный текст или фраза для 400
 */
export const parseContactReplyBody = (body: unknown): ContactReplyParseResult => {
    const record = body && typeof body === 'object' ? body as Record<string, unknown> : {};
    if (typeof record.text !== 'string') {
        return { ok: false, message: 'Напишите ответ' };
    }
    const text = record.text.trim();
    if (!text) {
        return { ok: false, message: 'Напишите ответ' };
    }
    if (text.length > CONTACT_THREAD_TEXT_MAX_LENGTH) {
        return { ok: false, message: 'Ответ слишком длинный' };
    }
    return { ok: true, text };
};
