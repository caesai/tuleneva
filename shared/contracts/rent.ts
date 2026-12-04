/**
 * @file Контракты журнала аренды.
 * Суммы — целые рубли. Месяц — YYYY-MM, календарь Europe/Moscow.
 * Личный ответ не содержит чужих пользователей.
 */
import { z } from 'zod';
import { RENT_LEDGER_START_MONTH, RENT_MAX_RUBLES } from '../rentLedger';

/** Ключ месяца аренды. */
export const rentMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/** Положительная сумма в рублях. */
export const rentRublesSchema = z.number().int().positive().max(RENT_MAX_RUBLES);

/** Одна принятая сумма без id администратора. `id` — сам платёж, чтобы его можно было удалить. */
export const RentPaymentViewSchema = z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i),
    amountRubles: rentRublesSchema,
    recordedAt: z.string().min(10),
}).strict();

/** Месяц участника: начислено, принято, остаток, срок. */
export const RentMonthViewSchema = z.object({
    month: rentMonthSchema,
    amountDue: z.number().int().nonnegative(),
    paid: z.number().int().nonnegative(),
    outstanding: z.number().int().nonnegative(),
    status: z.enum(['unpaid', 'partial', 'paid', 'waived']),
    overdue: z.boolean(),
    dueOn: z.string().regex(/^\d{4}-\d{2}-05$/),
    waived: z.boolean(),
    payments: z.array(RentPaymentViewSchema),
}).strict();

/** Ставка, действующая с месяца. */
export const RentRateViewSchema = z.object({
    amountRubles: rentRublesSchema,
    effectiveMonth: rentMonthSchema,
}).strict();

/**
 * Личный журнал. `contributor: false` — человек не в списке и чужих данных нет.
 */
export const RentMeResponseSchema = z.object({
    contributor: z.boolean(),
    currentMonth: rentMonthSchema,
    active: z.boolean(),
    rate: RentRateViewSchema.nullable(),
    months: z.array(RentMonthViewSchema),
}).strict();

/** Участник в админском списке вместе со своими месяцами. */
export const RentContributorViewSchema = z.object({
    userId: z.string().min(1),
    displayName: z.string(),
    username: z.string().nullable(),
    active: z.boolean(),
    deleted: z.boolean(),
    outstanding: z.number().int().nonnegative(),
    months: z.array(RentMonthViewSchema),
}).strict();

/** Итоги текущего месяца и сравнение с целью студии. */
export const RentCurrentSummarySchema = z.object({
    month: rentMonthSchema,
    billed: z.number().int().nonnegative(),
    paid: z.number().int().nonnegative(),
    outstanding: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
    targetRubles: rentRublesSchema.nullable(),
    billedGap: z.number().int().nullable(),
    paidGap: z.number().int().nullable(),
}).strict();

/** Полный журнал для admin / super_admin. */
export const RentAdminResponseSchema = z.object({
    currentMonth: rentMonthSchema,
    nextMonth: rentMonthSchema,
    ledgerStart: z.literal(RENT_LEDGER_START_MONTH),
    rate: RentRateViewSchema.nullable(),
    rates: z.array(RentRateViewSchema),
    target: RentRateViewSchema.nullable(),
    targets: z.array(RentRateViewSchema),
    summary: RentCurrentSummarySchema,
    contributors: z.array(RentContributorViewSchema),
}).strict();

/** Новая общая сумма. Месяц не раньше текущего и не раньше декабря 2026. */
export const SetRentRateRequestSchema = z.object({
    amountRubles: rentRublesSchema,
    effectiveMonth: rentMonthSchema,
}).strict();

/** Журнал после смены ставки и счётчики замороженных месяцев. */
export const SetRentRateResponseSchema = z.object({
    ledger: RentAdminResponseSchema,
    updatedCharges: z.number().int().nonnegative(),
    keptCharges: z.number().int().nonnegative(),
}).strict();

/** Добавить человека в аренду. Текущий месяц можно сразу списать. */
export const AddRentContributorRequestSchema = z.object({
    userId: z.string().regex(/^[a-f\d]{24}$/i),
    waiveCurrentMonth: z.boolean().optional(),
}).strict();

/** Частичная или полная оплата. Полная — это остаток целиком. */
export const RecordRentPaymentRequestSchema = z.object({
    amountRubles: rentRublesSchema,
}).strict();

/** Цель аренды студии целиком. Месяц не раньше текущего и не раньше декабря 2026. */
export const SetRentTargetRequestSchema = z.object({
    amountRubles: rentRublesSchema,
    effectiveMonth: rentMonthSchema,
}).strict();

/**
 * Снятие с будущих месяцев.
 * `eraseHistory: true` дополнительно стирает начисления, платежи и списания.
 */
export const RemoveRentContributorRequestSchema = z.object({
    eraseHistory: z.boolean().optional(),
}).strict();

/** Очистка журнала. Без явного confirm маршрут ничего не удаляет. */
export const ResetRentLedgerRequestSchema = z.object({
    confirm: z.literal(true),
}).strict();
