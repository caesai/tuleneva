/**
 * @file Письмо с главной: пределы длины и вид для админки.
 * Контакты владельца сюда не входят — их нет ни в форме, ни в ответе гостю.
 */

/** Максимум символов текста письма. */
export const CONTACT_MESSAGE_MAX_LENGTH = 2000;

/** Максимум символов необязательного контакта для ответа. */
export const CONTACT_REPLY_CONTACT_MAX_LENGTH = 200;

/**
 * Письмо в списке админки.
 * `contact` — null, если отправитель его не оставил.
 */
export interface ContactMessageView {
    id: string;
    message: string;
    contact: string | null;
    read: boolean;
    createdAt: string;
}

/**
 * Ответ GET /api/contact.
 * `unreadCount` считает все непрочитанные, не только текущую выдачу.
 */
export interface ContactListResponse {
    messages: ContactMessageView[];
    unreadCount: number;
}
