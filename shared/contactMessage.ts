/**
 * @file Письмо с главной: пределы длины и вид для админки.
 * Контакты владельца сюда не входят — их нет ни в форме, ни в ответе гостю.
 */

/** Максимум символов текста письма. */
export const CONTACT_MESSAGE_MAX_LENGTH = 2000;

/** Максимум символов необязательного контакта для ответа. */
export const CONTACT_REPLY_CONTACT_MAX_LENGTH = 200;

/** Максимум символов ответа студии или продолжения гостя. */
export const CONTACT_THREAD_TEXT_MAX_LENGTH = 2000;

/** Кто написал реплику в переписке. */
export type ContactThreadFrom = 'visitor' | 'admin';

/**
 * Реплика после исходного письма.
 * Исходный текст остаётся в `message`, сюда пишутся ответы и продолжения.
 */
export interface ContactThreadEntry {
    from: ContactThreadFrom;
    text: string;
    createdAt: string;
}

/**
 * Письмо в списке админки.
 * `contact` — null, если отправитель его не оставил.
 * `telegramLinked` — гость открыл бота по ссылке из формы.
 */
export interface ContactMessageView {
    id: string;
    message: string;
    contact: string | null;
    read: boolean;
    createdAt: string;
    telegramLinked: boolean;
    telegramUsername: string | null;
    telegramFirstName: string | null;
    thread: ContactThreadEntry[];
}

/**
 * Ответ GET /api/contact.
 * `unreadCount` считает все непрочитанные, не только текущую выдачу.
 */
export interface ContactListResponse {
    messages: ContactMessageView[];
    unreadCount: number;
}

/**
 * Ответ POST /api/contact.
 * `telegramReplyUrl` есть, только если задано имя бота.
 */
export interface ContactCreateResponse {
    ok: true;
    telegramReplyUrl?: string;
}
