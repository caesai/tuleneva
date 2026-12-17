/**
 * @file Период сводки /music: календарь Europe/Moscow.
 * 7 и 30 дней — календарные сутки, включая сегодня, а не скользящие часы.
 * Месяц — тот же ключ YYYY-MM, что у броней.
 */
import { bookingMonthKey, parseBookingMonth, shiftBookingMonth } from './bookingStats';
import { MUSIC_STATS_DAYS } from './musicListen';
import { MOSCOW_TZ, getMoscowNowParts } from './studioHours';

/** Периоды GET /api/music/admin/stats. */
export const MUSIC_STATS_PERIODS = ['7d', '30d', 'month', 'all'] as const;

/** Выбранный период сводки. */
export type MusicStatsPeriodKind = (typeof MUSIC_STATS_PERIODS)[number];

/** Шаг шкалы: сутки или календарный месяц. */
export type MusicStatsGranularity = 'day' | 'month';

/** Окно, по которому собирается сводка. */
export interface MusicStatsRange {
    kind: MusicStatsPeriodKind;
    /** Только у `month`. */
    month?: string;
    /** Начало, включительно. null — с первой записи. */
    from: Date | null;
    /**
     * Конец окна.
     * Для 7d, 30d и месяца этот миг не входит: это полночь следующих суток Москвы.
     * Для «всё время» это момент запроса, события с createdAt не позже него входят.
     */
    to: Date;
    granularity: MusicStatsGranularity;
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const SHORT_MONTHS = [
    'янв',
    'фев',
    'мар',
    'апр',
    'май',
    'июн',
    'июл',
    'авг',
    'сен',
    'окт',
    'ноя',
    'дек',
] as const;

const ROLLING_DAYS: Record<'7d' | '30d', number> = {
    '7d': MUSIC_STATS_DAYS,
    '30d': 30,
};

/**
 * Две цифры.
 * @param value Число
 * @returns Строка с ведущим нулём
 */
const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * Сдвиг Europe/Moscow относительно UTC в этот миг, в миллисекундах.
 * Положительный, если местные сутки впереди UTC.
 * @param instant Момент
 * @returns Смещение
 */
const moscowOffsetMs = (instant: Date): number => {
    const formatted = new Intl.DateTimeFormat('en-US', {
        timeZone: MOSCOW_TZ,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    }).formatToParts(instant);
    const map: Record<string, string> = {};
    for (const part of formatted) {
        if (part.type !== 'literal') {
            map[part.type] = part.value;
        }
    }
    let hour = Number(map.hour);
    if (hour === 24) {
        hour = 0;
    }
    const asUtc = Date.UTC(
        Number(map.year),
        Number(map.month) - 1,
        Number(map.day),
        hour,
        Number(map.minute),
        Number(map.second),
    );
    return asUtc - instant.getTime();
};

/**
 * Календарный день Москвы, YYYY-MM-DD.
 * @param instant Момент
 * @returns Ключ суток
 */
export const moscowDayKey = (instant: Date): string => {
    const parts = getMoscowNowParts(instant);
    return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
};

/**
 * Календарный месяц Москвы, YYYY-MM.
 * @param instant Момент
 * @returns Ключ месяца
 */
export const moscowMonthKey = (instant: Date): string => bookingMonthKey(instant);

/**
 * Полночь календарных суток Москвы.
 * 1 июня 2026 00:00 MSK — это 2026-05-31T21:00:00.000Z.
 * @param year Год
 * @param month Месяц 1–12
 * @param day День
 * @returns Момент полуночи
 */
export const moscowDayStart = (year: number, month: number, day: number): Date => {
    const guess = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    const offset = moscowOffsetMs(guess);
    let start = new Date(guess.getTime() - offset);
    const offsetAtStart = moscowOffsetMs(start);
    if (offsetAtStart !== offset) {
        start = new Date(guess.getTime() - offsetAtStart);
    }
    return start;
};

/**
 * Полночь суток по ключу YYYY-MM-DD. Несуществующий день — null.
 * @param dayKey Ключ суток
 * @returns Полночь Москвы или null
 */
export const moscowDayStartFromKey = (dayKey: string): Date | null => {
    const match = DAY_RE.exec(dayKey);
    if (!match) {
        return null;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }
    const start = moscowDayStart(year, month, day);
    if (moscowDayKey(start) !== dayKey) {
        return null;
    }
    return start;
};

/**
 * Сдвигает ключ суток на целое число календарных дней.
 * @param dayKey YYYY-MM-DD
 * @param delta Дней. 1 — завтра
 * @returns Новый ключ или null
 */
export const shiftDayKey = (dayKey: string, delta: number): string | null => {
    const match = DAY_RE.exec(dayKey);
    if (!match || !Number.isInteger(delta)) {
        return null;
    }
    const date = new Date(Date.UTC(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]) + delta,
    ));
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};

/**
 * Сутки от начала до конца включительно. Дырок нет.
 * @param startKey Первый день
 * @param endKey Последний день
 * @returns Ключи по порядку
 */
export const dayKeysBetween = (startKey: string, endKey: string): string[] => {
    if (!DAY_RE.test(startKey) || !DAY_RE.test(endKey) || startKey > endKey) {
        return [];
    }
    const keys: string[] = [];
    let cursor: string | null = startKey;
    for (let guard = 0; guard < 400 && cursor; guard += 1) {
        keys.push(cursor);
        if (cursor === endKey) {
            break;
        }
        cursor = shiftDayKey(cursor, 1);
    }
    return keys;
};

/**
 * Месяцы от начала до конца включительно.
 * @param start YYYY-MM
 * @param end YYYY-MM
 * @returns Ключи по порядку
 */
export const monthKeysBetween = (start: string, end: string): string[] => {
    if (!parseBookingMonth(start) || !parseBookingMonth(end) || start > end) {
        return [];
    }
    const keys: string[] = [];
    let cursor: string | null = start;
    for (let guard = 0; guard < 240 && cursor; guard += 1) {
        keys.push(cursor);
        if (cursor === end) {
            break;
        }
        cursor = shiftBookingMonth(cursor, 1);
    }
    return keys;
};

/**
 * Сутки выбранного окна, включая сегодня и дни без событий.
 * `to` не входит в окно.
 * @param from Начало, включительно
 * @param toExclusive Конец, не включая
 * @returns Ключи YYYY-MM-DD
 */
export const dayBucketsForRange = (from: Date, toExclusive: Date): string[] => {
    if (!(from < toExclusive)) {
        return [];
    }
    const start = moscowDayKey(from);
    const end = moscowDayKey(new Date(toExclusive.getTime() - 1));
    return dayKeysBetween(start, end);
};

/**
 * Месяцы «всего времени»: от самого раннего события до текущего месяца Москвы.
 * Если событие позже текущего месяца, шкала доходит и до него.
 * Пустой список событий — пустая шкала.
 * @param eventMonthKeys Месяцы, в которых есть события
 * @param now Опорный момент
 * @returns Ключи YYYY-MM
 */
export const monthSpanKeys = (eventMonthKeys: string[], now: Date = new Date()): string[] => {
    const sorted = [...eventMonthKeys].filter((key) => parseBookingMonth(key)).sort();
    if (sorted.length === 0) {
        return [];
    }
    const current = bookingMonthKey(now);
    const earliest = sorted[0];
    const latest = sorted[sorted.length - 1];
    const start = earliest < current ? earliest : current;
    const end = latest > current ? latest : current;
    return monthKeysBetween(start, end);
};

/**
 * Короткая подпись суток: «17 дек».
 * @param dayKey YYYY-MM-DD
 * @returns Подпись оси
 */
export const formatMusicDayLabel = (dayKey: string): string => {
    const match = DAY_RE.exec(dayKey);
    if (!match) {
        return dayKey;
    }
    const month = SHORT_MONTHS[Number(match[2]) - 1];
    if (!month) {
        return dayKey;
    }
    return `${Number(match[3])} ${month}`;
};

/**
 * Короткая подпись месяца: «дек 2026».
 * @param monthKey YYYY-MM
 * @returns Подпись оси
 */
export const formatMusicMonthLabel = (monthKey: string): string => {
    const parsed = parseBookingMonth(monthKey);
    if (!parsed) {
        return monthKey;
    }
    return `${SHORT_MONTHS[parsed.month - 1]} ${parsed.year}`;
};

/**
 * Разбирает query сводки.
 * Пустой или отсутствующий `period` — 7 дней.
 * Пустой `month` при `period=month` — текущий месяц Москвы.
 * @param query Параметры запроса
 * @param now Опорный момент
 * @returns Окно либо текст ошибки для 400
 */
export const resolveMusicStatsRange = (
    query: { period?: unknown; month?: unknown },
    now: Date = new Date(),
): { ok: true; range: MusicStatsRange } | { ok: false; message: string } => {
    const periodRaw = query.period;
    let kind: MusicStatsPeriodKind = '7d';
    if (periodRaw != null && periodRaw !== '') {
        if (typeof periodRaw !== 'string' || !(MUSIC_STATS_PERIODS as readonly string[]).includes(periodRaw)) {
            return { ok: false, message: 'Неизвестный период.' };
        }
        kind = periodRaw as MusicStatsPeriodKind;
    }

    if (kind === '7d' || kind === '30d') {
        const today = moscowDayKey(now);
        const startKey = shiftDayKey(today, -(ROLLING_DAYS[kind] - 1));
        const tomorrow = shiftDayKey(today, 1);
        const from = startKey ? moscowDayStartFromKey(startKey) : null;
        const to = tomorrow ? moscowDayStartFromKey(tomorrow) : null;
        if (!from || !to) {
            return { ok: false, message: 'Неизвестный период.' };
        }
        return {
            ok: true,
            range: { kind, from, to, granularity: 'day' },
        };
    }

    if (kind === 'month') {
        const monthRaw = query.month;
        let month: string;
        if (monthRaw == null || monthRaw === '') {
            month = bookingMonthKey(now);
        } else if (typeof monthRaw !== 'string' || !parseBookingMonth(monthRaw)) {
            return { ok: false, message: 'Некорректный месяц.' };
        } else {
            month = monthRaw;
        }
        const parsed = parseBookingMonth(month);
        const next = shiftBookingMonth(month, 1);
        const nextParsed = next ? parseBookingMonth(next) : null;
        if (!parsed || !nextParsed) {
            return { ok: false, message: 'Некорректный месяц.' };
        }
        return {
            ok: true,
            range: {
                kind,
                month,
                from: moscowDayStart(parsed.year, parsed.month, 1),
                to: moscowDayStart(nextParsed.year, nextParsed.month, 1),
                granularity: 'day',
            },
        };
    }

    return {
        ok: true,
        range: { kind: 'all', from: null, to: now, granularity: 'month' },
    };
};
