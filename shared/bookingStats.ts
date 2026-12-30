/**
 * @file Сводка броней за календарный месяц Москвы.
 * Слоты читаются из документов `Rehearsal`. Отдельной коллекции и связи с арендой нет:
 * часы здесь не меняют взнос. Явки нет: отменённый слот в данных уже отсутствует.
 */
import { getMoscowNowParts, parseDdMmYyyy } from './studioHours';

/** Типы, которые форма брони уже пишет в слот. Новый тип сюда не добавляется. */
const KNOWN_BOOKING_TYPES = ['rehearsal', 'recording', 'shooting'] as const;

const TYPE_LABELS: Record<string, string> = {
    rehearsal: 'Репетиция',
    recording: 'Запись',
    shooting: 'Съемка',
};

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

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Часы и сессии одного типа. */
export interface BookingTypeTotals {
    /** Как записано в слоте: rehearsal, recording, shooting или редкая старая строка. */
    type: string;
    /** Подпись для админки. */
    label: string;
    /** Число слотов. Один слот — один час. */
    hours: number;
    /** Непрерывные отрезки этого типа. */
    sessions: number;
}

/** Имя человека, если он ещё есть в пользователях. */
export interface BookingMemberName {
    displayName: string;
    username: string | null;
}

/** Брони одного человека за месяц. Нулевые строки сюда не попадают. */
export interface BookingMemberStats {
    userId: string;
    displayName: string;
    username: string | null;
    hours: number;
    sessions: number;
    byType: BookingTypeTotals[];
}

/** Итог студии и список тех, у кого в этом месяце остались брони. */
export interface BookingMonthStats {
    /** YYYY-MM, календарь Europe/Moscow. */
    month: string;
    hours: number;
    sessions: number;
    byType: BookingTypeTotals[];
    members: BookingMemberStats[];
}

/**
 * Один ещё существующий слот.
 * День — студийная дата DD/MM/YYYY, не метка UTC «когда забронировали».
 */
export interface BookingStatSlot {
    day: string;
    /** Начало слота, «HH:00». Длительность слота — один час. */
    hour: string;
    userId: string;
    username: string;
    /** Пустая строка считается репетицией: так book пишет слот без типа. */
    rehearsalType: string;
}

/**
 * Разбирает ключ месяца.
 * @param month YYYY-MM
 * @returns Год и месяц либо null
 */
export const parseBookingMonth = (
    month: string,
): { year: number; month: number } | null => {
    const match = MONTH_RE.exec(month);
    if (!match) {
        return null;
    }
    return { year: Number(match[1]), month: Number(match[2]) };
};

/**
 * Строка является ключом месяца.
 * @param month Произвольная строка
 * @returns true для YYYY-MM
 */
export const isBookingMonthKey = (month: string): boolean => parseBookingMonth(month) !== null;

/**
 * Текущий календарный месяц в Москве.
 * Граница — полночь Москвы, не сутки UTC на VPS.
 * @param now Опорный момент
 * @returns YYYY-MM
 */
export const bookingMonthKey = (now: Date = new Date()): string => {
    const parts = getMoscowNowParts(now);
    return `${parts.year}-${String(parts.month).padStart(2, '0')}`;
};

/**
 * Месяц из query. Пустое значение — текущий месяц Москвы.
 * @param raw Параметр month
 * @param now Опорный момент для значения по умолчанию
 * @returns Месяц либо отказ, если строка не YYYY-MM
 */
export const resolveBookingStatsMonth = (
    raw: unknown,
    now: Date = new Date(),
): { ok: true; month: string } | { ok: false } => {
    if (raw == null || raw === '') {
        return { ok: true, month: bookingMonthKey(now) };
    }
    if (typeof raw !== 'string' || !isBookingMonthKey(raw)) {
        return { ok: false };
    }
    return { ok: true, month: raw };
};

/**
 * Сдвигает ключ месяца.
 * @param month YYYY-MM
 * @param delta Число месяцев. 1 — следующий
 * @returns Новый ключ либо null
 */
export const shiftBookingMonth = (month: string, delta: number): string | null => {
    const parsed = parseBookingMonth(month);
    if (!parsed || !Number.isInteger(delta)) {
        return null;
    }
    const date = new Date(Date.UTC(parsed.year, parsed.month - 1 + delta, 1));
    const year = date.getUTCFullYear();
    const mon = date.getUTCMonth() + 1;
    return `${year}-${String(mon).padStart(2, '0')}`;
};

/**
 * Границы месяца для поля `Rehearsal.date`.
 * В Mongo лежит полночь UTC календарного числа Москвы, как у закрытого дня.
 * Московская полночь была бы 21:00 предыдущих суток UTC и попала бы не в тот месяц.
 * @param month YYYY-MM
 * @returns Начало и конец суток UTC этого календарного месяца либо null
 */
export const bookingMonthUtcBounds = (
    month: string,
): { start: Date; end: Date } | null => {
    const parsed = parseBookingMonth(month);
    if (!parsed) {
        return null;
    }
    return {
        start: new Date(Date.UTC(parsed.year, parsed.month - 1, 1, 0, 0, 0, 0)),
        end: new Date(Date.UTC(parsed.year, parsed.month, 0, 23, 59, 59, 999)),
    };
};

/**
 * «декабрь 2026».
 * @param month YYYY-MM
 * @returns Название месяца
 */
export const formatBookingMonthTitle = (month: string): string => {
    const parsed = parseBookingMonth(month);
    if (!parsed) {
        return month;
    }
    return `${NOMINATIVE[parsed.month - 1]} ${parsed.year}`;
};

/**
 * Русская форма слова по числу.
 * @param count Целое число
 * @param one Форма для 1
 * @param few Форма для 2–4
 * @param many Форма для 5–0 и 11–14
 * @returns Одно из трёх слов
 */
export const ruPlural = (count: number, one: string, few: string, many: string): string => {
    const n = Math.abs(count) % 100;
    const last = n % 10;
    if (n > 10 && n < 20) {
        return many;
    }
    if (last === 1) {
        return one;
    }
    if (last >= 2 && last <= 4) {
        return few;
    }
    return many;
};

/**
 * «1 час», «2 часа», «5 часов».
 * @param count Число слотов
 * @returns Число и слово
 */
export const formatBookedHours = (count: number): string => (
    `${count} ${ruPlural(count, 'час', 'часа', 'часов')}`
);

/**
 * «1 сессия», «2 сессии», «5 сессий».
 * Сессия здесь — непрерывный отрезок часов, не явка.
 * @param count Число отрезков
 * @returns Число и слово
 */
export const formatBookedSessions = (count: number): string => (
    `${count} ${ruPlural(count, 'сессия', 'сессии', 'сессий')}`
);

/**
 * Месяц студийного дня.
 * @param day DD/MM/YYYY
 * @returns YYYY-MM либо null
 */
const monthKeyOfStudioDay = (day: string): string | null => {
    const parsed = parseDdMmYyyy(day.trim());
    if (!parsed || parsed.month < 1 || parsed.month > 12 || parsed.day < 1 || parsed.day > 31) {
        return null;
    }
    return `${parsed.year}-${String(parsed.month).padStart(2, '0')}`;
};

/**
 * Час сетки. Минуты кроме :00 не считаем: слот хранится как целый час.
 * @param hour «HH:00»
 * @returns 0–23 либо null
 */
const parseSlotHour = (hour: string): number | null => {
    const match = /^(\d{1,2}):00$/.exec(hour.trim());
    if (!match) {
        return null;
    }
    const value = Number(match[1]);
    if (value < 0 || value > 23) {
        return null;
    }
    return value;
};

/**
 * Сколько непрерывных отрезков в отсортированных уникальных часах.
 * 14 и 15 — один отрезок, 14 и 16 — два. Час 23 не склеивается со следующим днём.
 * @param hours Часы начала слотов
 * @returns Число сессий и число часов
 */
const summarizeHourRun = (hours: number[]): { hours: number; sessions: number } => {
    const unique = [...new Set(hours)].sort((left, right) => left - right);
    if (unique.length === 0) {
        return { hours: 0, sessions: 0 };
    }
    let sessions = 1;
    for (let index = 1; index < unique.length; index += 1) {
        if (unique[index] !== unique[index - 1] + 1) {
            sessions += 1;
        }
    }
    return { hours: unique.length, sessions };
};

/**
 * Подпись типа. Известные три — по-русски, остальное — как записано в слоте.
 * @param type Значение rehearsalType
 * @returns Подпись
 */
const typeLabel = (type: string): string => TYPE_LABELS[type] ?? type;

/**
 * Порядок разбивки: репетиция, запись, съёмка, затем редкие старые строки.
 * @param type Значение rehearsalType
 * @returns Позиция
 */
const typeRank = (type: string): number => {
    const index = KNOWN_BOOKING_TYPES.indexOf(type as (typeof KNOWN_BOOKING_TYPES)[number]);
    return index === -1 ? KNOWN_BOOKING_TYPES.length : index;
};

/**
 * Собирает итог месяца из слотов, которые ещё лежат в документах дней.
 * Сессия — подряд идущие часы одного человека и одного типа в один студийный день.
 * Название коллектива сессию не делит: сводка про человека, а не про подпись карточки.
 * Слот другого месяца не входит, даже если его час по UTC уже перешёл через полночь.
 * @param month YYYY-MM
 * @param slots Существующие слоты. Отменённых здесь уже нет
 * @param names Имена из коллекции пользователей. Нет человека — берётся имя со слота
 * @returns Итог студии и те, у кого есть хотя бы один час
 */
export const summarizeBookingMonth = (
    month: string,
    slots: BookingStatSlot[],
    names: ReadonlyMap<string, BookingMemberName> = new Map(),
): BookingMonthStats => {
    interface Run {
        userId: string;
        type: string;
        hours: number[];
        username: string;
    }

    const runs = new Map<string, Run>();
    for (const slot of slots) {
        if (monthKeyOfStudioDay(slot.day) !== month) {
            continue;
        }
        const hour = parseSlotHour(slot.hour);
        if (hour == null) {
            continue;
        }
        const userId = slot.userId.trim() || `legacy:${slot.username.trim() || 'unknown'}`;
        const type = slot.rehearsalType.trim() || 'rehearsal';
        const key = `${userId}\0${slot.day.trim()}\0${type}`;
        const run = runs.get(key) ?? {
            userId,
            type,
            hours: [],
            username: '',
        };
        run.hours.push(hour);
        if (!run.username && slot.username.trim()) {
            run.username = slot.username.trim();
        }
        runs.set(key, run);
    }

    interface MemberAcc {
        userId: string;
        username: string;
        hours: number;
        sessions: number;
        byType: Map<string, { hours: number; sessions: number }>;
    }

    const members = new Map<string, MemberAcc>();
    for (const run of runs.values()) {
        const counted = summarizeHourRun(run.hours);
        if (counted.hours === 0) {
            continue;
        }
        const member = members.get(run.userId) ?? {
            userId: run.userId,
            username: '',
            hours: 0,
            sessions: 0,
            byType: new Map(),
        };
        member.hours += counted.hours;
        member.sessions += counted.sessions;
        if (!member.username && run.username) {
            member.username = run.username;
        }
        const typeTotals = member.byType.get(run.type) ?? { hours: 0, sessions: 0 };
        typeTotals.hours += counted.hours;
        typeTotals.sessions += counted.sessions;
        member.byType.set(run.type, typeTotals);
        members.set(run.userId, member);
    }

    const toTypeRows = (source: Map<string, { hours: number; sessions: number }>): BookingTypeTotals[] => (
        [...source.entries()]
            .map(([type, totals]) => ({
                type,
                label: typeLabel(type),
                hours: totals.hours,
                sessions: totals.sessions,
            }))
            .filter((row) => row.hours > 0)
            .sort((left, right) => typeRank(left.type) - typeRank(right.type) || left.type.localeCompare(right.type))
    );

    const memberRows: BookingMemberStats[] = [...members.values()].map((member) => {
        const known = names.get(member.userId);
        const username = known?.username ?? (member.username || null);
        const displayName = known?.displayName
            || member.username
            || 'Без имени';
        return {
            userId: member.userId,
            displayName,
            username,
            hours: member.hours,
            sessions: member.sessions,
            byType: toTypeRows(member.byType),
        };
    });
    memberRows.sort((left, right) => (
        right.hours - left.hours
        || right.sessions - left.sessions
        || left.displayName.localeCompare(right.displayName, 'ru')
    ));

    const studioTypes = new Map<string, { hours: number; sessions: number }>();
    for (const member of memberRows) {
        for (const row of member.byType) {
            const totals = studioTypes.get(row.type) ?? { hours: 0, sessions: 0 };
            totals.hours += row.hours;
            totals.sessions += row.sessions;
            studioTypes.set(row.type, totals);
        }
    }

    return {
        month,
        hours: memberRows.reduce((sum, member) => sum + member.hours, 0),
        sessions: memberRows.reduce((sum, member) => sum + member.sessions, 0),
        byType: toTypeRows(studioTypes),
        members: memberRows,
    };
};
