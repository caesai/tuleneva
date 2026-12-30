/**
 * @file Месяц броней — календарь Москвы, сессия — непрерывные часы одного типа.
 * Отменённый legacy-слот в сводку не входит.
 */
import { describe, expect, it } from 'vitest';
import {
    bookingMonthKey,
    bookingMonthUtcBounds,
    formatBookedHours,
    formatBookedSessions,
    resolveBookingStatsMonth,
    shiftBookingMonth,
    summarizeBookingMonth,
    type BookingStatSlot,
} from '../../../shared/bookingStats';
import { storedHoursToSlots } from '../../booking/stats';

const slot = (
    day: string,
    hour: string,
    userId: string,
    rehearsalType = 'rehearsal',
    username = userId,
): BookingStatSlot => ({
    day,
    hour,
    userId,
    username,
    rehearsalType,
});

describe('booking month', () => {
    it('uses the Moscow calendar month, not the UTC date on the VPS', () => {
        const stillNovember = new Date('2026-11-30T20:30:00.000Z');
        const alreadyDecember = new Date('2026-11-30T21:30:00.000Z');

        expect(bookingMonthKey(stillNovember)).toBe('2026-11');
        expect(bookingMonthKey(alreadyDecember)).toBe('2026-12');
        expect(resolveBookingStatsMonth(undefined, alreadyDecember)).toEqual({
            ok: true,
            month: '2026-12',
        });
        expect(resolveBookingStatsMonth('', alreadyDecember)).toEqual({
            ok: true,
            month: '2026-12',
        });
        expect(resolveBookingStatsMonth('2026-05', alreadyDecember)).toEqual({
            ok: true,
            month: '2026-05',
        });
        expect(resolveBookingStatsMonth('2026-13', alreadyDecember)).toEqual({ ok: false });
        expect(resolveBookingStatsMonth('12/2026', alreadyDecember)).toEqual({ ok: false });
    });

    it('bounds a month by the UTC midnight of the studio calendar date', () => {
        const bounds = bookingMonthUtcBounds('2026-12');
        expect(bounds?.start.toISOString()).toBe('2026-12-01T00:00:00.000Z');
        expect(bounds?.end.toISOString()).toBe('2026-12-31T23:59:59.999Z');
        expect(shiftBookingMonth('2026-12', -1)).toBe('2026-11');
        expect(shiftBookingMonth('2026-12', 1)).toBe('2027-01');
        expect(bookingMonthUtcBounds('2026-13')).toBeNull();
    });
});

describe('summarizeBookingMonth', () => {
    const names = new Map([
        ['anna', { displayName: 'Анна Смирнова', username: 'anna' }],
    ]);

    it('counts hours as slots and a session as one consecutive run of one type', () => {
        const stats = summarizeBookingMonth('2026-12', [
            slot('01/12/2026', '14:00', 'anna'),
            slot('01/12/2026', '15:00', 'anna'),
            slot('01/12/2026', '16:00', 'anna'),
            slot('01/12/2026', '19:00', 'anna'),
            slot('01/12/2026', '20:00', 'anna', 'recording'),
            slot('02/12/2026', '12:00', 'boris', 'shooting', 'boris'),
        ], names);

        expect(stats.hours).toBe(6);
        expect(stats.sessions).toBe(4);
        expect(stats.byType).toEqual([
            { type: 'rehearsal', label: 'Репетиция', hours: 4, sessions: 2 },
            { type: 'recording', label: 'Запись', hours: 1, sessions: 1 },
            { type: 'shooting', label: 'Съемка', hours: 1, sessions: 1 },
        ]);
        expect(stats.members.map((member) => ({
            userId: member.userId,
            displayName: member.displayName,
            hours: member.hours,
            sessions: member.sessions,
        }))).toEqual([
            { userId: 'anna', displayName: 'Анна Смирнова', hours: 5, sessions: 3 },
            { userId: 'boris', displayName: 'boris', hours: 1, sessions: 1 },
        ]);
        expect(stats.members[0].byType.map((row) => row.type)).toEqual(['rehearsal', 'recording']);
        const memberHours = stats.members.reduce((sum, member) => sum + member.hours, 0);
        const typeHours = stats.byType.reduce((sum, row) => sum + row.hours, 0);
        expect(memberHours).toBe(stats.hours);
        expect(typeHours).toBe(stats.hours);
    });

    it('keeps a late slot on its studio day and drops the neighbouring months', () => {
        const stats = summarizeBookingMonth('2026-12', [
            slot('30/11/2026', '23:00', 'anna'),
            slot('01/12/2026', '12:00', 'anna'),
            slot('31/12/2026', '23:00', 'anna'),
            slot('01/01/2027', '12:00', 'anna'),
        ], names);

        expect(stats.hours).toBe(2);
        expect(stats.sessions).toBe(2);
        expect(stats.members).toHaveLength(1);
        expect(stats.members[0].hours).toBe(2);
    });

    it('does not invent a row for someone with no slots left in the month', () => {
        const stats = summarizeBookingMonth('2026-12', [
            slot('01/11/2026', '14:00', 'anna'),
        ], names);

        expect(stats).toMatchObject({ hours: 0, sessions: 0, byType: [], members: [] });
    });

    it('counts a duplicate hour once and an empty type as a rehearsal', () => {
        const stats = summarizeBookingMonth('2026-12', [
            slot('03/12/2026', '14:00', 'anna', ''),
            slot('03/12/2026', '14:00', 'anna', ''),
            slot('03/12/2026', '15:00', 'anna', 'rehearsal'),
        ], names);

        expect(stats.hours).toBe(2);
        expect(stats.sessions).toBe(1);
        expect(stats.byType).toEqual([
            { type: 'rehearsal', label: 'Репетиция', hours: 2, sessions: 1 },
        ]);
    });

    it('keeps an unknown stored type instead of dropping those hours', () => {
        const stats = summarizeBookingMonth('2026-12', [
            slot('04/12/2026', '18:00', 'anna', 'workshop'),
        ], names);

        expect(stats.byType).toEqual([
            { type: 'workshop', label: 'workshop', hours: 1, sessions: 1 },
        ]);
    });

    it('pluralises hours and sessions', () => {
        expect(formatBookedHours(1)).toBe('1 час');
        expect(formatBookedHours(2)).toBe('2 часа');
        expect(formatBookedHours(5)).toBe('5 часов');
        expect(formatBookedHours(11)).toBe('11 часов');
        expect(formatBookedHours(21)).toBe('21 час');
        expect(formatBookedSessions(1)).toBe('1 сессия');
        expect(formatBookedSessions(2)).toBe('2 сессии');
        expect(formatBookedSessions(5)).toBe('5 сессий');
    });
});

describe('storedHoursToSlots', () => {
    it('drops legacy hours that are not BOOKED and keeps a booked one', () => {
        const slots = storedHoursToSlots('01/12/2026', {
            '14:00': {
                status: 'BOOKED',
                owner: 'anna',
                userId: 'anna-id',
                rehearsalType: 'recording',
            },
            '15:00': {
                status: 'CANCELED',
                owner: 'anna',
                userId: 'anna-id',
            },
            '16:00': {
                status: 'FREE',
            },
        });

        expect(slots).toEqual([
            {
                day: '01/12/2026',
                hour: '14:00',
                userId: 'anna-id',
                username: 'anna',
                rehearsalType: 'recording',
            },
        ]);
    });
});
