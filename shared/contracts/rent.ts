/**
 * @file Контракты журнала студии.
 * Суммы — целые рубли. Месяц — YYYY-MM, календарь Europe/Moscow.
 * Личный ответ не содержит чужих пользователей и их платежей.
 */
import { z } from 'zod';
import { RENT_LEDGER_START_MONTH, RENT_MAX_RUBLES } from '../rentLedger';

/** Ключ месяца. */
export const rentMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/** Положительная сумма в рублях. */
export const rentRublesSchema = z.number().int().positive().max(RENT_MAX_RUBLES);

/** Точка истории суммы цели. */
export const RentAmountPointSchema = z.object({
    amountRubles: rentRublesSchema,
    effectiveMonth: rentMonthSchema,
}).strict();

/** Цель целиком: название, вид и история суммы. */
export const RentGoalViewSchema = z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i),
    title: z.string().min(1).max(80),
    kind: z.enum(['permanent', 'oneoff']),
    main: z.boolean(),
    openedMonth: rentMonthSchema,
    retiredMonth: rentMonthSchema.nullable(),
    amounts: z.array(RentAmountPointSchema),
    sortOrder: z.number().int().nonnegative(),
}).strict();

/** Прогресс одной цели в месяце. */
export const RentGoalProgressSchema = z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i),
    title: z.string().min(1),
    kind: z.enum(['permanent', 'oneoff']),
    main: z.boolean(),
    amountRubles: rentRublesSchema,
    coveredRubles: z.number().int().nonnegative(),
    remainingRubles: z.number().int().nonnegative(),
}).strict();

/** Котёл месяца, прогресс целей и доход. */
export const RentMonthSummarySchema = z.object({
    month: rentMonthSchema,
    potRubles: z.number().int().nonnegative(),
    goals: z.array(RentGoalProgressSchema),
    goalsTotalRubles: z.number().int().nonnegative(),
    incomeRubles: z.number().int().nonnegative(),
    stillNeededRubles: z.number().int().nonnegative(),
}).strict();

/** Строка журнала платежей. `income` — платёж котла, `charge` — старая отметка. */
export const RentPaymentLogEntrySchema = z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i),
    source: z.enum(['charge', 'income']),
    month: rentMonthSchema,
    amountRubles: rentRublesSchema,
    paidOn: z.string().min(10),
    payerName: z.string().min(1),
    userId: z.string().regex(/^[a-f\d]{24}$/i).nullable(),
    note: z.string(),
}).strict();

/** Участник целей. Без месячной доли и остатка. */
export const RentParticipantViewSchema = z.object({
    userId: z.string().min(1),
    displayName: z.string(),
    username: z.string().nullable(),
    active: z.boolean(),
    deleted: z.boolean(),
}).strict();

/** Свой перевод. */
export const RentTransferViewSchema = z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i),
    month: rentMonthSchema,
    amountRubles: rentRublesSchema,
    paidOn: z.string().min(10),
}).strict();

/**
 * Личный ответ. `contributor: false` — человека нет среди участников,
 * целей и чужих платежей в ответе нет.
 */
export const RentMeResponseSchema = z.object({
    contributor: z.boolean(),
    currentMonth: rentMonthSchema,
    active: z.boolean(),
    summary: RentMonthSummarySchema.nullable(),
    transfers: z.array(RentTransferViewSchema),
}).strict();

/** Полный журнал для admin / super_admin. */
export const RentAdminResponseSchema = z.object({
    currentMonth: rentMonthSchema,
    nextMonth: rentMonthSchema,
    ledgerStart: z.literal(RENT_LEDGER_START_MONTH),
    goals: z.array(RentGoalViewSchema),
    summary: RentMonthSummarySchema,
    payments: z.array(RentPaymentLogEntrySchema),
    contributors: z.array(RentParticipantViewSchema),
}).strict();

/** Новая цель. Месяц не раньше текущего и не раньше декабря 2026. */
export const CreateRentGoalRequestSchema = z.object({
    title: z.string().trim().min(1).max(80),
    amountRubles: rentRublesSchema,
    kind: z.enum(['permanent', 'oneoff']),
    openedMonth: rentMonthSchema,
    main: z.boolean().optional(),
}).strict();

/** Правка цели. Пустое тело не проходит. */
export const UpdateRentGoalRequestSchema = z.object({
    title: z.string().trim().min(1).max(80).optional(),
    amountRubles: rentRublesSchema.optional(),
    effectiveMonth: rentMonthSchema.optional(),
    retiredMonth: rentMonthSchema.optional(),
}).strict().refine(
    (body) => body.title != null || body.amountRubles != null || body.retiredMonth != null,
    { message: 'Нечего сохранять' },
);

/** Добавить человека в участники целей. */
export const AddRentContributorRequestSchema = z.object({
    userId: z.string().regex(/^[a-f\d]{24}$/i),
}).strict();

/**
 * Платёж в общий котёл месяца. Либо пользователь из базы, либо имя без аккаунта.
 * Дата необязательна: без неё сервер ставит текущий момент.
 */
export const RecordRentMovementRequestSchema = z.object({
    month: rentMonthSchema,
    amountRubles: rentRublesSchema,
    userId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    payerName: z.string().trim().min(1).max(200).optional(),
    paidOn: z.string().trim().min(8).max(40).optional(),
    note: z.string().trim().max(500).optional(),
}).strict().refine(
    (body) => Boolean(body.userId) !== Boolean(body.payerName),
    { message: 'Укажите, кто заплатил' },
);

/**
 * Снятие с списка участников.
 * `eraseHistory: true` дополнительно стирает старые начисления этого человека.
 * Платежи котла не трогает.
 */
export const RemoveRentContributorRequestSchema = z.object({
    eraseHistory: z.boolean().optional(),
}).strict();

/** Очистка журнала. Без явного confirm маршрут ничего не удаляет. */
export const ResetRentLedgerRequestSchema = z.object({
    confirm: z.literal(true),
}).strict();
