/**
 * @file Контракт писем с главной.
 * Гость получает `{ ok: true }` и, если бот известен, ссылку `telegramReplyUrl`.
 * Текст письма видит super_admin.
 */
import { z } from 'zod';
import {
    CONTACT_MESSAGE_MAX_LENGTH,
    CONTACT_REPLY_CONTACT_MAX_LENGTH,
    CONTACT_THREAD_TEXT_MAX_LENGTH,
} from '../contactMessage';

/** Реплика переписки в админке. */
export const ContactThreadEntrySchema = z.object({
    from: z.enum(['visitor', 'admin']),
    text: z.string().min(1).max(CONTACT_THREAD_TEXT_MAX_LENGTH),
    createdAt: z.string().min(1),
}).strict();

/** Одно письмо в админке. */
export const ContactMessageSchema = z.object({
    id: z.string().min(1),
    message: z.string().min(1).max(CONTACT_MESSAGE_MAX_LENGTH),
    contact: z.string().max(CONTACT_REPLY_CONTACT_MAX_LENGTH).nullable(),
    read: z.boolean(),
    createdAt: z.string().min(1),
    telegramLinked: z.boolean(),
    telegramUsername: z.string().max(64).nullable(),
    telegramFirstName: z.string().max(128).nullable(),
    thread: z.array(ContactThreadEntrySchema),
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

/** Ответ POST /api/contact. Тела письма и внутреннего id здесь нет. */
export const ContactCreateResponseSchema = z.object({
    ok: z.literal(true),
    telegramReplyUrl: z.string().url().optional(),
}).strict();

/** Ответ PATCH /api/contact/:id/read и POST /api/contact/:id/reply. */
export const ContactReadResponseSchema = z.object({
    message: ContactMessageSchema,
}).strict();

/** Тело POST /api/contact/:id/reply. */
export const ContactReplyBodySchema = z.object({
    text: z.string().min(1).max(CONTACT_THREAD_TEXT_MAX_LENGTH),
}).strict();
