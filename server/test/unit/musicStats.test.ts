/**
 * @file Период сводки музыки — календарь Москвы, не сутки UTC на VPS.
 * Полночь Москвы приходится на 21:00 предыдущих суток UTC.
 */
import { describe, expect, it } from 'vitest';
import {
    dayBucketsForRange,
    formatMusicDayLabel,
    formatMusicMonthLabel,
    monthSpanKeys,
    moscowDayKey,
    moscowDayStart,
    resolveMusicStatsRange,
    shiftDayKey,
} from '../../../shared/musicStats';

describe('music stats period', () => {
    it('режет полночь Москвы, а не полночь UTC', () => {
        expect(moscowDayKey(new Date('2026-12-16T20:59:59.999Z'))).toBe('2026-12-16');
        expect(moscowDayKey(new Date('2026-12-16T21:00:00.000Z'))).toBe('2026-12-17');
        expect(moscowDayStart(2026, 6, 1).toISOString()).toBe('2026-05-31T21:00:00.000Z');
        expect(moscowDayStart(2026, 7, 1).toISOString()).toBe('2026-06-30T21:00:00.000Z');
    });

    it('7 дней включают сегодня Москвы и не захватывают восьмые сутки', () => {
        const stillToday = new Date('2026-12-16T20:59:59.999Z');
        const nextDay = new Date('2026-12-16T21:00:00.000Z');
        const before = resolveMusicStatsRange({ period: '7d' }, stillToday);
        const after = resolveMusicStatsRange({}, nextDay);
        expect(before.ok && after.ok).toBe(true);
        if (!before.ok || !after.ok) {
            return;
        }
        expect(before.range.kind).toBe('7d');
        expect(before.range.granularity).toBe('day');
        expect(before.range.from?.toISOString()).toBe('2026-12-09T21:00:00.000Z');
        expect(before.range.to.toISOString()).toBe('2026-12-16T21:00:00.000Z');
        expect(dayBucketsForRange(before.range.from!, before.range.to)).toEqual([
            '2026-12-10',
            '2026-12-11',
            '2026-12-12',
            '2026-12-13',
            '2026-12-14',
            '2026-12-15',
            '2026-12-16',
        ]);
        expect(dayBucketsForRange(after.range.from!, after.range.to)[0]).toBe('2026-12-11');
        expect(dayBucketsForRange(after.range.from!, after.range.to).at(-1)).toBe('2026-12-17');
        expect(after.range.month).toBeUndefined();
    });

    it('30 дней — тридцать суток, включая сегодня', () => {
        const now = new Date('2026-12-17T10:00:00.000Z');
        const resolved = resolveMusicStatsRange({ period: '30d' }, now);
        expect(resolved.ok).toBe(true);
        if (!resolved.ok) {
            return;
        }
        const buckets = dayBucketsForRange(resolved.range.from!, resolved.range.to);
        expect(buckets).toHaveLength(30);
        expect(buckets[0]).toBe('2026-11-18');
        expect(buckets.at(-1)).toBe('2026-12-17');
        expect(resolved.range.from?.toISOString()).toBe('2026-11-17T21:00:00.000Z');
        expect(resolved.range.to.toISOString()).toBe('2026-12-17T21:00:00.000Z');
    });

    it('месяц по умолчанию — текущий в Москве, явный YYYY-MM режется по полуночи', () => {
        const stillNovember = new Date('2026-11-30T20:30:00.000Z');
        const alreadyDecember = new Date('2026-11-30T21:30:00.000Z');
        const implied = resolveMusicStatsRange({ period: 'month' }, alreadyDecember);
        const blank = resolveMusicStatsRange({ period: 'month', month: '' }, stillNovember);
        const june = resolveMusicStatsRange({ period: 'month', month: '2026-06' }, alreadyDecember);
        expect(implied.ok && implied.range.month).toBe('2026-12');
        expect(blank.ok && blank.range.month).toBe('2026-11');
        expect(june.ok).toBe(true);
        if (!june.ok) {
            return;
        }
        expect(june.range.from?.toISOString()).toBe('2026-05-31T21:00:00.000Z');
        expect(june.range.to.toISOString()).toBe('2026-06-30T21:00:00.000Z');
        const days = dayBucketsForRange(june.range.from!, june.range.to);
        expect(days).toHaveLength(30);
        expect(days[0]).toBe('2026-06-01');
        expect(days.at(-1)).toBe('2026-06-30');
        expect(days).toContain('2026-06-15');
        const leap = resolveMusicStatsRange({ period: 'month', month: '2024-02' }, alreadyDecember);
        expect(leap.ok && dayBucketsForRange(leap.range.from!, leap.range.to)).toHaveLength(29);
    });

    it('отклоняет период и месяц, которые нельзя разобрать', () => {
        const now = new Date('2026-12-17T00:00:00.000Z');
        expect(resolveMusicStatsRange({ period: 'week' }, now)).toEqual({
            ok: false,
            message: 'Неизвестный период.',
        });
        expect(resolveMusicStatsRange({ period: ['7d', '30d'] }, now).ok).toBe(false);
        expect(resolveMusicStatsRange({ period: 'month', month: '2026-13' }, now)).toEqual({
            ok: false,
            message: 'Некорректный месяц.',
        });
        expect(resolveMusicStatsRange({ period: 'month', month: '2026-6' }, now).ok).toBe(false);
        expect(resolveMusicStatsRange({ period: 'month', month: 'июнь' }, now).ok).toBe(false);
        const ignored = resolveMusicStatsRange({ period: '7d', month: 'нет' }, now);
        expect(ignored.ok && ignored.range.kind).toBe('7d');
    });

    it('всё время без нижней границы, пустая шкала и дырка между месяцами', () => {
        const now = new Date('2026-12-17T12:00:00.000Z');
        const resolved = resolveMusicStatsRange({ period: 'all' }, now);
        expect(resolved.ok && resolved.range.from).toBeNull();
        expect(resolved.ok && resolved.range.to).toBe(now);
        expect(resolved.ok && resolved.range.granularity).toBe('month');
        expect(monthSpanKeys([], now)).toEqual([]);
        expect(monthSpanKeys(['2026-03', '2026-01'], now)).toEqual([
            '2026-01',
            '2026-02',
            '2026-03',
            '2026-04',
            '2026-05',
            '2026-06',
            '2026-07',
            '2026-08',
            '2026-09',
            '2026-10',
            '2026-11',
            '2026-12',
        ]);
        expect(formatMusicDayLabel('2026-12-17')).toBe('17 дек');
        expect(formatMusicMonthLabel('2026-12')).toBe('дек 2026');
        expect(shiftDayKey('2026-12-31', 1)).toBe('2027-01-01');
    });
});
