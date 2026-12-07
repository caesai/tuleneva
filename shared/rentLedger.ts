/**
 * @file Правила общего взноса за аренду студии.
 * Доля одна на всех выбранных участников и не зависит от часов репетиций.
 * Цель аренды студии целиком задаётся отдельно и может с ней не совпадать.
 * Месяц и срок «до 5-го» считаются по календарю Europe/Moscow, как закрытые дни.
 * Прошлый месяц хранит долю и цель, которые действовали тогда. Более ранние, чем
 * декабрь 2026, месяцы сами не создаются.
 */
import { getMoscowNowParts } from './studioHours';

/** Первый месяц, с которого вообще можно начислять аренду. */
export const RENT_LEDGER_START_MONTH = '2026-12' as const;

/** Срок оплаты — 5-е число того же месяца. 5-е ещё не просрочка. */
export const RENT_DUE_DAY = 5;

/** Верхняя граница суммы в рублях: защита от случайного ввода, не бизнес-лимит. */
export const RENT_MAX_RUBLES = 10_000_000;

/** Состояние месяца в журнале. */
export type RentMonthStatus = 'unpaid' | 'partial' | 'paid' | 'waived';

/** Одна принятая сумма. Кто принял, в ответ не входит. Id нужен, чтобы её удалить. */
export interface RentPaymentView {
    id: string;
    amountRubles: number;
    recordedAt: string;
}

/** Месяц так, как его видят админ и сам участник. */
export interface RentMonthView {
    month: string;
    amountDue: number;
    paid: number;
    outstanding: number;
    status: RentMonthStatus;
    overdue: boolean;
    dueOn: string;
    waived: boolean;
    payments: RentPaymentView[];
}

/** Точка истории общей ставки. */
export interface RentRateView {
    amountRubles: number;
    effectiveMonth: string;
}

/** Свой журнал участника. Чужих имён и сумм здесь нет. */
export interface RentMeResponse {
    contributor: boolean;
    currentMonth: string;
    active: boolean;
    rate: RentRateView | null;
    months: RentMonthView[];
}

/** Строка участника в админском журнале. */
export interface RentContributorView {
    userId: string;
    displayName: string;
    username: string | null;
    active: boolean;
    deleted: boolean;
    outstanding: number;
    months: RentMonthView[];
}

/**
 * Итоги одного календарного месяца по всем, кто есть в списке.
 * Списание остаётся в `billed`, но не в `outstanding`.
 * `paid` — только платежи в начисления. `income` — все деньги месяца,
 * включая приходы не из списка. Положительный разрыв — до цели не хватает.
 */
export interface RentCurrentSummary {
    month: string;
    billed: number;
    paid: number;
    outstanding: number;
    overdue: number;
    targetRubles: number | null;
    billedGap: number | null;
    paidGap: number | null;
    /** Все платежи месяца: доли и отдельные приходы. */
    income: number;
    /** Цель минус `income`. null, пока цель не задана. Отрицательное — пришло больше цели. */
    stillNeeded: number | null;
}

/**
 * Строка общего журнала платежей.
 * `charge` — деньги легли в открытое начисление. `income` — отдельный приход.
 */
export interface RentPaymentLogEntry {
    id: string;
    source: 'charge' | 'income';
    month: string;
    amountRubles: number;
    paidOn: string;
    payerName: string;
    userId: string | null;
    note: string;
}

/** Журнал для admin / super_admin. */
export interface RentAdminResponse {
    currentMonth: string;
    nextMonth: string;
    ledgerStart: typeof RENT_LEDGER_START_MONTH;
    rate: RentRateView | null;
    rates: RentRateView[];
    target: RentRateView | null;
    targets: RentRateView[];
    summary: RentCurrentSummary;
    /** Все платежи, новые сверху. Админский журнал фильтрует их по месяцу сам. */
    payments: RentPaymentLogEntry[];
    contributors: RentContributorView[];
}

/** Ответ смены ставки: журнал и сколько месяцев трогать было нельзя. */
export interface SetRentRateResult {
    ledger: RentAdminResponse;
    updatedCharges: number;
    keptCharges: number;
}

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const NOMINATIVE = [
    'январь',
    'февраль',
    'март',
    'апрель',
    'май',
    'июнь',
    'июль',
    'август',
    'сентябрь',
    'октябрь',
    'ноябрь',
    'декабрь',
] as const;

const GENITIVE = [
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря',
] as const;

/**
 * Разбирает ключ месяца YYYY-MM.
 * @param month Ключ месяца
 * @returns Год и месяц либо null
 */
export const parseRentMonth = (
    month: string,
): { year: number; month: number } | null => {
    const match = MONTH_RE.exec(month);
    if (!match) {
        return null;
    }
    return { year: Number(match[1]), month: Number(match[2]) };
};

/**
 * Строка похожа на ключ месяца аренды.
 * @param month Произвольная строка
 * @returns true для YYYY-MM
 */
export const isRentMonthKey = (month: string): boolean => parseRentMonth(month) !== null;

/**
 * Календарный месяц студии в Москве.
 * @param now Опорный момент
 * @returns YYYY-MM
 */
export const moscowMonthKey = (now: Date = new Date()): string => {
    const parts = getMoscowNowParts(now);
    return `${parts.year}-${String(parts.month).padStart(2, '0')}`;
};

/**
 * Сдвигает ключ месяца на целое число месяцев.
 * @param month Ключ YYYY-MM
 * @param delta Сдвиг. 1 — следующий месяц
 * @returns Новый ключ либо null
 */
export const shiftRentMonth = (month: string, delta: number): string | null => {
    const parsed = parseRentMonth(month);
    if (!parsed) {
        return null;
    }
    const date = new Date(Date.UTC(parsed.year, parsed.month - 1 + delta, 1));
    const year = date.getUTCFullYear();
    const mon = date.getUTCMonth() + 1;
    return `${year}-${String(mon).padStart(2, '0')}`;
};

/**
 * Неоплаченный остаток просрочен только после 5-го числа этого месяца по Москве.
 * Само 5-е ещё срок, не просрочка. Будущий месяц не просрочен.
 * @param month Ключ YYYY-MM
 * @param now Опорный момент
 * @returns true, если московская дата строго позже 5-го
 */
export const isRentMonthOverdue = (month: string, now: Date): boolean => {
    const parsed = parseRentMonth(month);
    if (!parsed) {
        return false;
    }
    const today = getMoscowNowParts(now);
    const dueKey = parsed.year * 10000 + parsed.month * 100 + RENT_DUE_DAY;
    const todayKey = today.year * 10000 + today.month * 100 + today.day;
    return todayKey > dueKey;
};

/**
 * Ставка, которая действовала в месяце: последняя с effectiveMonth не позже него.
 * @param rates История ставок
 * @param month Месяц начисления
 * @returns Ставка или null, если к этому месяцу сумму ещё не задавали
 */
export const applicableRentRate = (
    rates: readonly RentRateView[],
    month: string,
): RentRateView | null => {
    let best: RentRateView | null = null;
    for (const rate of rates) {
        if (rate.effectiveMonth > month) {
            continue;
        }
        if (!best || rate.effectiveMonth > best.effectiveMonth) {
            best = rate;
        }
    }
    return best;
};

/**
 * Сводит сумму, платежи и списание к статусу месяца.
 * Списание обнуляет остаток, уже принятые деньги остаются в `paid`.
 * Просрочка ставится только если остаток больше нуля и 5-е этого месяца прошло.
 * @param input Снимок месяца и опорное «сейчас»
 * @returns Статус без списка платежей
 */
export const assessRentMonth = (input: {
    month: string;
    amountDue: number;
    paid: number;
    waived: boolean;
    now: Date;
}): Omit<RentMonthView, 'payments'> => {
    const amountDue = Math.max(0, Math.trunc(input.amountDue));
    const paid = Math.max(0, Math.trunc(input.paid));
    const outstanding = input.waived ? 0 : Math.max(0, amountDue - paid);
    let status: RentMonthStatus;
    if (input.waived) {
        status = 'waived';
    } else if (outstanding === 0) {
        status = 'paid';
    } else if (paid > 0) {
        status = 'partial';
    } else {
        status = 'unpaid';
    }
    return {
        month: input.month,
        amountDue,
        paid,
        outstanding,
        status,
        overdue: outstanding > 0 && isRentMonthOverdue(input.month, input.now),
        dueOn: `${input.month}-${String(RENT_DUE_DAY).padStart(2, '0')}`,
        waived: input.waived,
    };
};

/**
 * Сводит месяцы участников к итогам одного календарного месяца
 * и сравнивает их с целью аренды студии, если она задана.
 * Месяцы другого ключа пропускаются. Списанный месяц входит в начисление
 * своей `amountDue`, но его остаток уже ноль.
 * `standalone` — приходы, которые не лежат в начислениях. Их нельзя
 * передавать повторно из платежей долей: иначе сумма задвоится.
 * @param month Ключ YYYY-MM
 * @param months Месяцы журнала, можно сразу всех участников
 * @param targetRubles Цель на этот месяц или null, если её ещё не задавали
 * @param standalone Отдельные приходы. Чужой месяц в сумму не входит
 * @returns Итоги. Разрыв и «ещё нужно» null, пока нет цели
 */
export const summarizeRentMonth = (
    month: string,
    months: readonly Pick<RentMonthView, 'month' | 'amountDue' | 'paid' | 'outstanding' | 'overdue'>[],
    targetRubles: number | null,
    standalone: readonly { month: string; amountRubles: number }[] = [],
): RentCurrentSummary => {
    let billed = 0;
    let paid = 0;
    let outstanding = 0;
    let overdue = 0;
    for (const entry of months) {
        if (entry.month !== month) {
            continue;
        }
        billed += entry.amountDue;
        paid += entry.paid;
        outstanding += entry.outstanding;
        if (entry.overdue) {
            overdue += entry.outstanding;
        }
    }
    let extra = 0;
    for (const entry of standalone) {
        if (entry.month === month) {
            extra += entry.amountRubles;
        }
    }
    const income = paid + extra;
    return {
        month,
        billed,
        paid,
        outstanding,
        overdue,
        targetRubles,
        billedGap: targetRubles == null ? null : targetRubles - billed,
        paidGap: targetRubles == null ? null : targetRubles - paid,
        income,
        stillNeeded: targetRubles == null ? null : targetRubles - income,
    };
};

/**
 * Собирает общий журнал платежей из начислений и отдельных приходов.
 * Новые даты сверху. При равной дате выше строка с большим id.
 * @param charges Платежи внутри начислений, уже с именем плательщика
 * @param incomes Приходы не из начислений
 * @returns Строки журнала
 */
export const assembleRentPaymentLog = (
    charges: readonly {
        userId: string;
        month: string;
        payerName: string;
        payments: readonly {
            id: string;
            amountRubles: number;
            recordedAt: string;
            note?: string;
        }[];
    }[],
    incomes: readonly {
        id: string;
        month: string;
        amountRubles: number;
        paidOn: string;
        payerName: string;
        userId: string | null;
        note?: string;
    }[],
): RentPaymentLogEntry[] => {
    const rows: RentPaymentLogEntry[] = [];
    for (const charge of charges) {
        for (const payment of charge.payments) {
            rows.push({
                id: payment.id,
                source: 'charge',
                month: charge.month,
                amountRubles: payment.amountRubles,
                paidOn: payment.recordedAt,
                payerName: charge.payerName,
                userId: charge.userId,
                note: payment.note ?? '',
            });
        }
    }
    for (const income of incomes) {
        rows.push({
            id: income.id,
            source: 'income',
            month: income.month,
            amountRubles: income.amountRubles,
            paidOn: income.paidOn,
            payerName: income.payerName,
            userId: income.userId,
            note: income.note ?? '',
        });
    }
    rows.sort((left, right) => {
        if (left.paidOn !== right.paidOn) {
            return left.paidOn < right.paidOn ? 1 : -1;
        }
        return left.id < right.id ? 1 : -1;
    });
    return rows;
};

/**
 * Короткая русская подпись статуса для админки и личного экрана.
 * @param status Состояние месяца
 * @param overdue Остаток уже после 5-го
 * @returns Подпись
 */
export const rentStatusText = (status: RentMonthStatus, overdue: boolean): string => {
    if (status === 'paid') {
        return 'Оплачено';
    }
    if (status === 'waived') {
        return 'Списано';
    }
    if (status === 'partial') {
        return overdue ? 'Частично, просрочено' : 'Частично';
    }
    return overdue ? 'Просрочено' : 'К оплате';
};

/**
 * Имя для списка аренды. Пустое имя заменяется на username, затем на заглушку.
 * @param user Поля профиля
 * @returns Одна строка
 */
export const rentDisplayName = (user: {
    first_name?: string | null;
    last_name?: string | null;
    username?: string | null;
}): string => {
    const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
    return full || user.username || 'Без имени';
};

/**
 * «декабрь 2026».
 * @param month Ключ YYYY-MM
 * @returns Название месяца
 */
export const formatRentMonthTitle = (month: string): string => {
    const parsed = parseRentMonth(month);
    if (!parsed) {
        return month;
    }
    return `${NOMINATIVE[parsed.month - 1]} ${parsed.year}`;
};

/**
 * «с декабря 2026».
 * @param month Ключ YYYY-MM
 * @returns Предлог и месяц в родительном падеже
 */
export const formatRentMonthFrom = (month: string): string => {
    const parsed = parseRentMonth(month);
    if (!parsed) {
        return month;
    }
    return `с ${GENITIVE[parsed.month - 1]} ${parsed.year}`;
};

/**
 * «до 5 декабря 2026».
 * @param month Ключ YYYY-MM
 * @returns Срок этого месяца
 */
export const formatRentDueLabel = (month: string): string => {
    const parsed = parseRentMonth(month);
    if (!parsed) {
        return '';
    }
    return `до ${RENT_DUE_DAY} ${GENITIVE[parsed.month - 1]} ${parsed.year}`;
};

/**
 * Целые рубли с обычным пробелом между разрядами: «12 000 ₽».
 * @param amount Сумма в рублях
 * @returns Строка для интерфейса
 */
export const formatRubles = (amount: number): string => {
    const negative = amount < 0;
    const digits = String(Math.abs(Math.trunc(amount)));
    const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${negative ? '−' : ''}${grouped} ₽`;
};

/**
 * Сколько ещё нужно до цели студии по всем деньгам месяца.
 * @param stillNeeded Положительное — не хватает, отрицательное — пришло больше, ноль — цель закрыта
 * @returns Фраза для шапки админки
 */
export const formatRentStillNeeded = (stillNeeded: number): string => {
    if (stillNeeded === 0) {
        return 'Цель закрыта';
    }
    const amount = formatRubles(Math.abs(stillNeeded));
    return stillNeeded > 0
        ? `До цели ещё ${amount}`
        : `Больше цели на ${amount}`;
};

/**
 * Насколько начисления или принятые деньги отстают от цели студии.
 * @param kind Что сравниваем с целью
 * @param gap Положительное — не хватает, отрицательное — больше цели, ноль — совпало, null — цели нет
 * @returns Фраза для админки или пустая строка, если цели нет
 */
export const formatRentTargetGap = (
    kind: 'billed' | 'paid',
    gap: number | null,
): string => {
    if (gap == null) {
        return '';
    }
    if (gap === 0) {
        return kind === 'billed'
            ? 'Начисления совпадают с целью'
            : 'Принятое совпадает с целью';
    }
    const amount = formatRubles(Math.abs(gap));
    if (gap > 0) {
        return kind === 'billed'
            ? `Начислено меньше цели на ${amount}`
            : `Принято меньше цели на ${amount}`;
    }
    return kind === 'billed'
        ? `Начислено больше цели на ${amount}`
        : `Принято больше цели на ${amount}`;
};

/**
 * Целая сумма в допустимых пределах.
 * @param amount Значение из запроса
 * @returns true для положительного целого не выше потолка
 */
export const isRentAmount = (amount: number): boolean => (
    Number.isInteger(amount) && amount >= 1 && amount <= RENT_MAX_RUBLES
);
