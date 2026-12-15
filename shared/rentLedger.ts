/**
 * @file Цели студии и общий котёл платежей.
 * Аренда — основная постоянная цель. Разовая цель, например оборудование,
 * живёт, пока котёл её не закроет, и остаток переносится на следующие месяцы.
 * Платежи не привязаны к цели: за месяц сначала закрывается аренда, затем
 * остальные цели в порядке добавления. Что осталось после целей — доход.
 * Месяц — календарь Europe/Moscow. Цели раньше декабря 2026 не открываются.
 */
import { getMoscowNowParts } from './studioHours';

/** Первый месяц, с которого вообще можно вести цели. */
export const RENT_LEDGER_START_MONTH = '2026-12' as const;

/** Верхняя граница суммы в рублях: защита от случайного ввода, не бизнес-лимит. */
export const RENT_MAX_RUBLES = 10_000_000;

/** Постоянная цель повторяется каждый месяц. Разовая закрывается один раз. */
export type RentGoalKind = 'permanent' | 'oneoff';

/** Сумма цели, действующая с месяца включительно. */
export interface RentAmountPoint {
    amountRubles: number;
    effectiveMonth: string;
}

/** Цель так, как её видит админ. Прогресс месяца считается отдельно. */
export interface RentGoalView {
    id: string;
    title: string;
    kind: RentGoalKind;
    /** Аренда. В месяце закрывается первой и не удаляется. */
    main: boolean;
    openedMonth: string;
    /** Месяц, с которого цель больше не входит в котёл. null — ещё действует. */
    retiredMonth: string | null;
    amounts: RentAmountPoint[];
    sortOrder: number;
}

/** Сколько общий котёл закрыл у одной цели в конкретном месяце. */
export interface RentGoalProgress {
    id: string;
    title: string;
    kind: RentGoalKind;
    main: boolean;
    /** Сколько эта цель просит в этом месяце. У разовой — ещё не закрытый остаток. */
    amountRubles: number;
    coveredRubles: number;
    remainingRubles: number;
}

/**
 * Итог одного месяца по общему котлу.
 * `incomeRubles` — что осталось после всех целей. Пока целей нет, доход не объявляется.
 */
export interface RentMonthSummary {
    month: string;
    potRubles: number;
    goals: RentGoalProgress[];
    goalsTotalRubles: number;
    incomeRubles: number;
    stillNeededRubles: number;
}

/**
 * Строка общего журнала платежей.
 * `charge` — старая отметка в начислении. `income` — платёж в общий котёл.
 * Оба входят в котёл месяца и остаются в журнале.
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

/** Участник целей. Это не долг и не месячная доля. */
export interface RentParticipantView {
    userId: string;
    displayName: string;
    username: string | null;
    active: boolean;
    deleted: boolean;
}

/** Свой перевод участника. Чужих имён и сумм здесь нет. */
export interface RentTransferView {
    id: string;
    month: string;
    amountRubles: number;
    paidOn: string;
}

/**
 * Личная страница. Активный участник видит прогресс целей без имён плательщиков.
 * Неактивный видит только свои прежние переводы.
 */
export interface RentMeResponse {
    contributor: boolean;
    currentMonth: string;
    active: boolean;
    summary: RentMonthSummary | null;
    transfers: RentTransferView[];
}

/** Журнал для admin / super_admin. */
export interface RentAdminResponse {
    currentMonth: string;
    nextMonth: string;
    ledgerStart: typeof RENT_LEDGER_START_MONTH;
    goals: RentGoalView[];
    summary: RentMonthSummary;
    /** Все платежи, новые сверху. Страница фильтрует их по месяцу сама. */
    payments: RentPaymentLogEntry[];
    contributors: RentParticipantView[];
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
 * Сумма, которая действовала в месяце: последняя с effectiveMonth не позже него.
 * @param amounts История сумм цели
 * @param month Месяц
 * @returns Точка или null, если к этому месяцу сумму ещё не задавали
 */
export const applicableRentAmount = (
    amounts: readonly RentAmountPoint[],
    month: string,
): RentAmountPoint | null => {
    let best: RentAmountPoint | null = null;
    for (const point of amounts) {
        if (point.effectiveMonth > month) {
            continue;
        }
        if (!best || point.effectiveMonth > best.effectiveMonth) {
            best = point;
        }
    }
    return best;
};

/**
 * Полная сумма разовой цели. Она задаётся один раз, в месяц открытия.
 * @param goal Цель
 * @returns Рубли или 0, если суммы нет
 */
const oneOffTotal = (goal: RentGoalView): number => {
    const point = goal.amounts.find((item) => item.effectiveMonth === goal.openedMonth)
        ?? goal.amounts[0];
    return point?.amountRubles ?? 0;
};

/**
 * Сколько постоянная цель просит в этом месяце.
 * @param goal Цель
 * @param month Ключ YYYY-MM
 * @returns Сумма или null, если в этом месяце цели нет
 */
const permanentNeed = (goal: RentGoalView, month: string): number | null => {
    if (goal.openedMonth > month) {
        return null;
    }
    if (goal.retiredMonth && month >= goal.retiredMonth) {
        return null;
    }
    return applicableRentAmount(goal.amounts, month)?.amountRubles ?? null;
};

/**
 * Аренда первая, дальше цели в порядке добавления.
 * @param left Цель
 * @param right Цель
 * @returns Порядок закрытия котлом
 */
const compareGoalPriority = (left: RentGoalView, right: RentGoalView): number => {
    if (left.main !== right.main) {
        return left.main ? -1 : 1;
    }
    if (left.sortOrder !== right.sortOrder) {
        return left.sortOrder - right.sortOrder;
    }
    if (left.openedMonth !== right.openedMonth) {
        return left.openedMonth < right.openedMonth ? -1 : 1;
    }
    return left.id < right.id ? -1 : 1;
};

/**
 * Раскладывает общий котёл месяца по целям.
 * Доход прошлого месяца вперёд не переносится. Незакрытый остаток разовой цели
 * переносится и в следующем месяце снова встаёт после аренды.
 * Пока целей нет, пришедшие деньги не называются доходом.
 * @param month Ключ YYYY-MM
 * @param goals Все цели, не только этого месяца
 * @param payments Все платежи журнала. Чужой месяц в котёл этого месяца не входит
 * @returns Прогресс целей и доход
 */
export const allocateRentMonth = (
    month: string,
    goals: readonly RentGoalView[],
    payments: readonly { month: string; amountRubles: number }[],
): RentMonthSummary => {
    const empty: RentMonthSummary = {
        month,
        potRubles: 0,
        goals: [],
        goalsTotalRubles: 0,
        incomeRubles: 0,
        stillNeededRubles: 0,
    };
    if (!isRentMonthKey(month)) {
        return empty;
    }
    const pots = new Map<string, number>();
    for (const payment of payments) {
        if (!isRentMonthKey(payment.month)) {
            continue;
        }
        const amount = Math.max(0, Math.trunc(payment.amountRubles));
        pots.set(payment.month, (pots.get(payment.month) ?? 0) + amount);
    }
    const relevant = goals.filter((goal) => goal.openedMonth <= month);
    if (relevant.length === 0) {
        return { ...empty, potRubles: pots.get(month) ?? 0 };
    }
    const start = relevant.reduce(
        (earliest, goal) => (goal.openedMonth < earliest ? goal.openedMonth : earliest),
        relevant[0].openedMonth,
    );
    const remaining = new Map<string, number>();
    for (const goal of goals) {
        if (goal.kind === 'oneoff') {
            remaining.set(goal.id, oneOffTotal(goal));
        }
    }
    const ordered = [...goals].sort(compareGoalPriority);
    let cursor: string | null = start;
    let guard = 0;
    while (cursor && cursor <= month && guard < 480) {
        guard += 1;
        const original = pots.get(cursor) ?? 0;
        let pot = original;
        const progress: RentGoalProgress[] = [];
        for (const goal of ordered) {
            let need: number | null;
            if (goal.kind === 'permanent') {
                need = permanentNeed(goal, cursor);
            } else if (goal.openedMonth > cursor || (goal.retiredMonth && cursor >= goal.retiredMonth)) {
                need = null;
            } else {
                const left = remaining.get(goal.id) ?? 0;
                need = left > 0 ? left : null;
            }
            if (need == null || need <= 0) {
                continue;
            }
            const covered = Math.min(need, pot);
            pot -= covered;
            if (goal.kind === 'oneoff') {
                remaining.set(goal.id, need - covered);
            }
            if (cursor === month) {
                progress.push({
                    id: goal.id,
                    title: goal.title,
                    kind: goal.kind,
                    main: goal.main,
                    amountRubles: need,
                    coveredRubles: covered,
                    remainingRubles: need - covered,
                });
            }
        }
        if (cursor === month) {
            const goalsTotalRubles = progress.reduce((sum, goal) => sum + goal.amountRubles, 0);
            const stillNeededRubles = progress.reduce((sum, goal) => sum + goal.remainingRubles, 0);
            return {
                month,
                potRubles: original,
                goals: progress,
                goalsTotalRubles,
                incomeRubles: progress.length === 0 ? 0 : pot,
                stillNeededRubles,
            };
        }
        cursor = shiftRentMonth(cursor, 1);
    }
    return { ...empty, potRubles: pots.get(month) ?? 0 };
};

/**
 * Собирает общий журнал платежей из старых начислений и платежей котла.
 * Новые даты сверху. При равной дате выше строка с большим id.
 * @param charges Платежи внутри старых начислений, уже с именем
 * @param incomes Платежи общего котла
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
 * Короткая подпись вида цели.
 * @param goal Цель или её прогресс
 * @returns «основная», «постоянная» или «разовая»
 */
export const rentGoalKindText = (goal: { kind: RentGoalKind; main: boolean }): string => {
    if (goal.main) {
        return 'основная';
    }
    return goal.kind === 'permanent' ? 'постоянная' : 'разовая';
};

/**
 * Имя для списка участников. Пустое имя заменяется на username, затем на заглушку.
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
 * Доход месяца после целей.
 * @param incomeRubles Остаток котла. Ноль — цели ещё не закрыты или денег не осталось
 * @returns Фраза для шапки
 */
export const formatRentIncome = (incomeRubles: number): string => (
    `Доход ${formatRubles(incomeRubles)}`
);

/**
 * Хватает ли котла на все цели месяца.
 * @param stillNeededRubles Сколько целям ещё не хватает
 * @returns «До целей ещё …» или «Цели закрыты»
 */
export const formatRentShortfall = (stillNeededRubles: number): string => (
    stillNeededRubles > 0
        ? `До целей ещё ${formatRubles(stillNeededRubles)}`
        : 'Цели закрыты'
);

/**
 * Целая сумма в допустимых пределах.
 * @param amount Значение из запроса
 * @returns true для положительного целого не выше потолка
 */
export const isRentAmount = (amount: number): boolean => (
    Number.isInteger(amount) && amount >= 1 && amount <= RENT_MAX_RUBLES
);
