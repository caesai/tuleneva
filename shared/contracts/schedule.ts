/**
 * @file Контракты закрытого дня и чтения расписания.
 * День — строка DD/MM/YYYY (календарь Europe/Moscow).
 */
import { z } from 'zod';

/** Календарная дата студии DD/MM/YYYY. */
export const studioDateSchema = z.string().regex(/^\d{2}\/\d{2}\/\d{4}$/);

/** Запрос закрыть день. `notify: true` — единственный сигнал отправить Telegram. */
export const CloseStudioDayRequestSchema = z.object({
    date: studioDateSchema,
    note: z.string().max(200).optional(),
    notify: z.boolean().optional(),
}).strict();

/** День закрыт. `notified` — сколько сообщений ушло, не сколько людей записано. */
export const CloseStudioDayResponseSchema = z.object({
    closed: z.literal(true),
    date: studioDateSchema,
    note: z.string(),
    affectedUsers: z.number().int().nonnegative(),
    notified: z.number().int().nonnegative(),
});

/** Запрос снова открыть день. Уведомления в контракте нет. */
export const ReopenStudioDayRequestSchema = z.object({
    date: studioDateSchema,
}).strict();

/** День открыт для новых броней. */
export const ReopenStudioDayResponseSchema = z.object({
    closed: z.literal(false),
    date: studioDateSchema,
});

/** Слоты дня. `closed` отдельно от списка броней: пустой день может быть закрыт. */
export const DayHoursResponseSchema = z.object({
    hours: z.array(z.looseObject({
        hour: z.string(),
    })),
    closed: z.boolean(),
    note: z.string(),
});

/** Подсветка месяца: занятые даты и закрытые даты — разные списки. */
export const TimetableResponseSchema = z.object({
    result: z.array(studioDateSchema),
    closed: z.array(studioDateSchema),
});

/** Отказ брони, потому что день закрыт. */
export const ClosedDayBookRejectionSchema = z.object({
    error: z.string(),
    closed: z.literal(true),
    closedHours: z.array(z.string()),
});
