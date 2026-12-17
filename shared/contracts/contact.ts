/**
 * @file Контракт писем с главной.
 * Гость получает только `{ ok: true }`. Текст письма видит super_admin.
 */
import { z } from 'zod';
import {
    CONTACT_MESSAGE_MAX_LENGTH,
    CONTACT_REPLY_CONTACT_MAX_LENGTH,
} from '../contactMessage';

/** Одно письмо в админке. */
export const ContactMessageSchema = z.object({
    id: z.string().min(1),
    message: z.string().min(1).max(CONTACT_MESSAGE_MAX_LENGTH),
    contact: z.string().max(CONTACT_REPLY_CONTACT_MAX_LENGTH).nullable(),
    read: z.boolean(),
    createdAt: z.string().min(1),
}).strict();

/** Ответ GET /api/contact. */
export const ContactListResponseSchema = z.object({
    messages: z.array(ContactMessageSchema),
    unreadCount: z.number().int().nonnegative(),
}).strict();

/** Ответ GET /api/contact/unread-count. Тел писем здесь нет. */
export const ContactUnreadCountResponseSchema = z.object({
    unreadCount: z.number().int().nonnegative(),
}).strict();

/** Ответ POST /api/contact. Тела письма здесь нет. */
export const ContactCreateResponseSchema = z.object({
    ok: z.literal(true),
}).strict();

/** Ответ PATCH /api/contact/:id/read. */
export const ContactReadResponseSchema = z.object({
    message: ContactMessageSchema,
}).strict();
