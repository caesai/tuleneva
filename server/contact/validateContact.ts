/**
 * @file Разбор тела POST /api/contact.
 * Заполненная ловушка `website` — тихий успех без записи.
 */
import {
    CONTACT_MESSAGE_MAX_LENGTH,
    CONTACT_REPLY_CONTACT_MAX_LENGTH,
} from '../../shared/contactMessage';

/** Текст, который можно сохранить. */
export interface ContactDraft {
    message: string;
    contact?: string;
}

/** Результат разбора тела. */
export type ContactParseResult =
    | { ok: true; honeypot: true }
    | { ok: true; honeypot: false; draft: ContactDraft }
    | { ok: false; message: string };

/**
 * Обрезает строку. Нестрока не становится текстом письма.
 * @param value Поле тела
 * @returns Строка или null
 */
const asString = (value: unknown): string | null => (
    typeof value === 'string' ? value : null
);

/**
 * Проверяет письмо гостя.
 * Непустое `website` (после trim) — ловушка: сохранять и писать в Telegram не нужно.
 * @param body Тело JSON
 * @returns Черновик, ловушка или текст ошибки для 400
 */
export const parseContactBody = (body: unknown): ContactParseResult => {
    const record = body && typeof body === 'object' ? body as Record<string, unknown> : {};
    const website = record.website;
    if (website != null && String(website).trim() !== '') {
        return { ok: true, honeypot: true };
    }

    const rawMessage = asString(record.message);
    if (rawMessage == null) {
        return { ok: false, message: 'Напишите сообщение' };
    }
    const message = rawMessage.trim();
    if (!message) {
        return { ok: false, message: 'Напишите сообщение' };
    }
    if (message.length > CONTACT_MESSAGE_MAX_LENGTH) {
        return { ok: false, message: 'Сообщение слишком длинное' };
    }

    let contact: string | undefined;
    if (record.contact != null && record.contact !== '') {
        const rawContact = asString(record.contact);
        if (rawContact == null) {
            return { ok: false, message: 'Некорректный контакт' };
        }
        const trimmed = rawContact.trim();
        if (trimmed.length > CONTACT_REPLY_CONTACT_MAX_LENGTH) {
            return { ok: false, message: 'Контакт слишком длинный' };
        }
        if (trimmed) {
            contact = trimmed;
        }
    }

    return {
        ok: true,
        honeypot: false,
        draft: contact ? { message, contact } : { message },
    };
};
