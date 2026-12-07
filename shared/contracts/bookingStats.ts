/**
 * @file Контракт сводки броней.
 * Месяц — YYYY-MM, календарь Europe/Moscow. Суммы — часы и сессии, не рубли и не явка.
 */
import { z } from 'zod';

/** Ключ месяца сводки. */
export const bookingMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/** Часы и сессии одного типа слота. */
export const BookingTypeTotalsSchema = z.object({
    type: z.string().min(1),
    label: z.string().min(1),
    hours: z.number().int().nonnegative(),
    sessions: z.number().int().nonnegative(),
}).strict();

/** Человек, у которого в этом месяце есть хотя бы один слот. */
export const BookingMemberStatsSchema = z.object({
    userId: z.string().min(1),
    displayName: z.string(),
    username: z.string().nullable(),
    hours: z.number().int().nonnegative(),
    sessions: z.number().int().nonnegative(),
    byType: z.array(BookingTypeTotalsSchema),
}).strict();

/**
 * Ответ GET /api/bookings/stats.
 * Чужих данных аренды здесь нет.
 */
export const BookingStatsResponseSchema = z.object({
    month: bookingMonthSchema,
    hours: z.number().int().nonnegative(),
    sessions: z.number().int().nonnegative(),
    byType: z.array(BookingTypeTotalsSchema),
    members: z.array(BookingMemberStatsSchema),
}).strict();
