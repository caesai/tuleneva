/**
 * @file Календарь аренды: срок до 5-го по Москве и ставка, которая действовала в том месяце.
 */
import { describe, expect, it } from 'vitest';
import {
    RENT_DUE_DAY,
    RENT_LEDGER_START_MONTH,
    applicableRentRate,
    assembleRentPaymentLog,
    assessRentMonth,
    formatRentStillNeeded,
    formatRentTargetGap,
    formatRubles,
    isRentMonthOverdue,
    moscowMonthKey,
    shiftRentMonth,
    summarizeRentMonth,
} from '../../../shared/rentLedger';

describe('rent month status', () => {
    const december = '2026-12';

    it('keeps the 5th as the due day and starts the ledger in December 2026', () => {
        expect(RENT_DUE_DAY).toBe(5);
        expect(RENT_LEDGER_START_MONTH).toBe('2026-12');
        expect(shiftRentMonth('2026-12', 1)).toBe('2027-01');
        expect(shiftRentMonth('2026-12', -1)).toBe('2026-11');
    });

    it('is due through the Moscow 5th and overdue from the 6th', () => {
        const dec3 = new Date('2026-12-03T09:00:00.000Z');
        const dec5Evening = new Date('2026-12-05T20:59:00.000Z');
        const dec6Midnight = new Date('2026-12-05T21:00:00.000Z');
        const dec5Morning = new Date('2026-12-04T21:00:00.000Z');

        expect(moscowMonthKey(dec3)).toBe('2026-12');
        expect(isRentMonthOverdue(december, dec3)).toBe(false);
        expect(isRentMonthOverdue(december, dec5Morning)).toBe(false);
        expect(isRentMonthOverdue(december, dec5Evening)).toBe(false);
        expect(isRentMonthOverdue(december, dec6Midnight)).toBe(true);

        const unpaid = { month: december, amountDue: 10000, paid: 0, waived: false };
        expect(assessRentMonth({ ...unpaid, now: dec3 })).toMatchObject({
            status: 'unpaid',
            overdue: false,
            outstanding: 10000,
            dueOn: '2026-12-05',
        });
        expect(assessRentMonth({ ...unpaid, now: dec5Evening }).overdue).toBe(false);
        expect(assessRentMonth({ ...unpaid, now: dec6Midnight })).toMatchObject({
            status: 'unpaid',
            overdue: true,
        });
    });

    it('marks a partial month overdue only after the 5th and clears a paid or waived month', () => {
        const dec3 = new Date('2026-12-03T09:00:00.000Z');
        const dec6 = new Date('2026-12-05T21:00:00.000Z');
        const partial = { month: december, amountDue: 10000, paid: 4000, waived: false };

        expect(assessRentMonth({ ...partial, now: dec3 })).toMatchObject({
            status: 'partial',
            overdue: false,
            outstanding: 6000,
            paid: 4000,
        });
        expect(assessRentMonth({ ...partial, now: dec6 })).toMatchObject({
            status: 'partial',
            overdue: true,
            outstanding: 6000,
        });
        expect(assessRentMonth({
            month: december,
            amountDue: 10000,
            paid: 10000,
            waived: false,
            now: dec6,
        })).toMatchObject({
            status: 'paid',
            overdue: false,
            outstanding: 0,
        });
        expect(assessRentMonth({
            month: december,
            amountDue: 10000,
            paid: 4000,
            waived: true,
            now: dec6,
        })).toMatchObject({
            status: 'waived',
            overdue: false,
            outstanding: 0,
            paid: 4000,
        });
    });

    it('uses the rate that was already in force and ignores a later one', () => {
        const rates = [
            { effectiveMonth: '2026-12', amountRubles: 10000 },
            { effectiveMonth: '2027-02', amountRubles: 15000 },
        ];
        expect(applicableRentRate(rates, '2026-11')).toBeNull();
        expect(applicableRentRate(rates, '2026-12')?.amountRubles).toBe(10000);
        expect(applicableRentRate(rates, '2027-01')?.amountRubles).toBe(10000);
        expect(applicableRentRate(rates, '2027-02')?.amountRubles).toBe(15000);
        expect(applicableRentRate(rates, '2027-03')?.amountRubles).toBe(15000);
    });

    it('formats whole rubles', () => {
        expect(formatRubles(12000)).toBe('12 000 ₽');
        expect(formatRubles(0)).toBe('0 ₽');
    });

    it('sums the current month and says how far it is from the studio target', () => {
        const months = [
            { month: december, amountDue: 10000, paid: 4000, outstanding: 6000, overdue: true },
            { month: december, amountDue: 10000, paid: 0, outstanding: 0, overdue: false },
            { month: '2027-01', amountDue: 15000, paid: 0, outstanding: 15000, overdue: false },
        ];
        expect(summarizeRentMonth(december, months, 50000)).toEqual({
            month: december,
            billed: 20000,
            paid: 4000,
            outstanding: 6000,
            overdue: 6000,
            targetRubles: 50000,
            billedGap: 30000,
            paidGap: 46000,
            income: 4000,
            stillNeeded: 46000,
        });
        expect(summarizeRentMonth(december, months, null)).toMatchObject({
            targetRubles: null,
            billedGap: null,
            paidGap: null,
            billed: 20000,
            income: 4000,
            stillNeeded: null,
        });
        expect(summarizeRentMonth(december, months, 15000).billedGap).toBe(-5000);
        expect(summarizeRentMonth(december, months, 50000, [
            { month: december, amountRubles: 10000 },
            { month: '2027-01', amountRubles: 9000 },
        ])).toMatchObject({
            paid: 4000,
            paidGap: 46000,
            income: 14000,
            stillNeeded: 36000,
        });
        expect(formatRentTargetGap('billed', 30000)).toBe('Начислено меньше цели на 30 000 ₽');
        expect(formatRentTargetGap('paid', -1000)).toBe('Принято больше цели на 1 000 ₽');
        expect(formatRentTargetGap('billed', 0)).toBe('Начисления совпадают с целью');
        expect(formatRentTargetGap('paid', 0)).toBe('Принятое совпадает с целью');
        expect(formatRentTargetGap('paid', null)).toBe('');
        expect(formatRentStillNeeded(46000)).toBe('До цели ещё 46 000 ₽');
        expect(formatRentStillNeeded(0)).toBe('Цель закрыта');
        expect(formatRentStillNeeded(-1000)).toBe('Больше цели на 1 000 ₽');
    });

    it('puts the newest payment first and keeps a standalone row separate', () => {
        const rows = assembleRentPaymentLog(
            [{
                userId: 'a'.repeat(24),
                month: december,
                payerName: 'Анна',
                payments: [{
                    id: 'b'.repeat(24),
                    amountRubles: 4000,
                    recordedAt: '2026-12-03T09:00:00.000Z',
                    note: 'доля',
                }],
            }],
            [{
                id: 'c'.repeat(24),
                month: december,
                amountRubles: 1500,
                paidOn: '2026-12-06T09:00:00.000Z',
                payerName: 'Пётр',
                userId: null,
                note: '',
            }],
        );
        expect(rows.map((row) => row.payerName)).toEqual(['Пётр', 'Анна']);
        expect(rows[0]).toMatchObject({ source: 'income', userId: null, amountRubles: 1500 });
        expect(rows[1]).toMatchObject({ source: 'charge', note: 'доля', userId: 'a'.repeat(24) });
    });
});
