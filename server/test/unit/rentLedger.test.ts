/**
 * @file Котёл месяца: аренда закрывается первой, остаток после целей — доход.
 */
import { describe, expect, it } from 'vitest';
import {
    RENT_LEDGER_START_MONTH,
    allocateRentMonth,
    applicableRentAmount,
    assembleRentPaymentLog,
    formatRentIncome,
    formatRentShortfall,
    formatRubles,
    moscowMonthKey,
    shiftRentMonth,
    type RentGoalView,
} from '../../../shared/rentLedger';

const rent = (over: Partial<RentGoalView> = {}): RentGoalView => ({
    id: 'a'.repeat(24),
    title: 'Аренда',
    kind: 'permanent',
    main: true,
    openedMonth: '2026-12',
    retiredMonth: null,
    amounts: [{ effectiveMonth: '2026-12', amountRubles: 50000 }],
    sortOrder: 0,
    ...over,
});

const gear = (over: Partial<RentGoalView> = {}): RentGoalView => ({
    id: 'b'.repeat(24),
    title: 'Оборудование',
    kind: 'oneoff',
    main: false,
    openedMonth: '2026-12',
    retiredMonth: null,
    amounts: [{ effectiveMonth: '2026-12', amountRubles: 20000 }],
    sortOrder: 1,
    ...over,
});

describe('rent goals and the shared pot', () => {
    it('keeps December 2026 as the first month', () => {
        expect(RENT_LEDGER_START_MONTH).toBe('2026-12');
        expect(shiftRentMonth('2026-12', 1)).toBe('2027-01');
        expect(shiftRentMonth('2026-12', -1)).toBe('2026-11');
        expect(moscowMonthKey(new Date('2026-12-03T09:00:00.000Z'))).toBe('2026-12');
        expect(formatRubles(12000)).toBe('12 000 ₽');
        expect(formatRubles(0)).toBe('0 ₽');
    });

    it('uses the amount already in force and ignores a later one', () => {
        const amounts = [
            { effectiveMonth: '2026-12', amountRubles: 50000 },
            { effectiveMonth: '2027-02', amountRubles: 60000 },
        ];
        expect(applicableRentAmount(amounts, '2026-11')).toBeNull();
        expect(applicableRentAmount(amounts, '2026-12')?.amountRubles).toBe(50000);
        expect(applicableRentAmount(amounts, '2027-01')?.amountRubles).toBe(50000);
        expect(applicableRentAmount(amounts, '2027-02')?.amountRubles).toBe(60000);
    });

    it('fills rent first, then the other goal, and calls the surplus income', () => {
        const december = allocateRentMonth('2026-12', [gear(), rent()], [
            { month: '2026-12', amountRubles: 80000 },
        ]);
        expect(december.goals.map((goal) => goal.title)).toEqual(['Аренда', 'Оборудование']);
        expect(december.goals[0]).toMatchObject({ coveredRubles: 50000, remainingRubles: 0 });
        expect(december.goals[1]).toMatchObject({ coveredRubles: 20000, remainingRubles: 0 });
        expect(december).toMatchObject({
            potRubles: 80000,
            goalsTotalRubles: 70000,
            incomeRubles: 10000,
            stillNeededRubles: 0,
        });
        expect(formatRentIncome(10000)).toBe('Доход 10 000 ₽');
        expect(formatRentShortfall(0)).toBe('Цели закрыты');
    });

    it('carries an uncovered one-off and does not carry last month’s income', () => {
        const goals = [rent(), gear()];
        const short = allocateRentMonth('2026-12', goals, [
            { month: '2026-12', amountRubles: 60000 },
        ]);
        expect(short.goals[1]).toMatchObject({ coveredRubles: 10000, remainingRubles: 10000 });
        expect(short.incomeRubles).toBe(0);
        expect(formatRentShortfall(10000)).toBe('До целей ещё 10 000 ₽');
        expect(formatRentIncome(0)).toBe('Доход 0 ₽');

        const january = allocateRentMonth('2027-01', goals, [
            { month: '2026-12', amountRubles: 60000 },
            { month: '2027-01', amountRubles: 70000 },
        ]);
        expect(january.potRubles).toBe(70000);
        expect(january.goals.map((goal) => [goal.title, goal.amountRubles, goal.coveredRubles])).toEqual([
            ['Аренда', 50000, 50000],
            ['Оборудование', 10000, 10000],
        ]);
        expect(january.incomeRubles).toBe(10000);

        const covered = allocateRentMonth('2027-01', goals, [
            { month: '2026-12', amountRubles: 80000 },
            { month: '2027-01', amountRubles: 55000 },
        ]);
        expect(covered.goals.map((goal) => goal.title)).toEqual(['Аренда']);
        expect(covered.incomeRubles).toBe(5000);
        expect(covered.potRubles).toBe(55000);
    });

    it('keeps a past permanent amount and drops a retired goal', () => {
        const changing = rent({
            amounts: [
                { effectiveMonth: '2026-12', amountRubles: 50000 },
                { effectiveMonth: '2027-02', amountRubles: 60000 },
            ],
        });
        expect(allocateRentMonth('2027-01', [changing], []).goals[0].amountRubles).toBe(50000);
        expect(allocateRentMonth('2027-02', [changing], []).goals[0].amountRubles).toBe(60000);

        const stopped = rent({ retiredMonth: '2027-02' });
        expect(allocateRentMonth('2027-01', [stopped], []).goals).toHaveLength(1);
        expect(allocateRentMonth('2027-02', [stopped], [
            { month: '2027-02', amountRubles: 1000 },
        ])).toMatchObject({
            goals: [],
            potRubles: 1000,
            incomeRubles: 0,
        });
    });

    it('does not call money income while there are no goals', () => {
        expect(allocateRentMonth('2026-12', [], [
            { month: '2026-12', amountRubles: 4000 },
        ])).toEqual({
            month: '2026-12',
            potRubles: 4000,
            goals: [],
            goalsTotalRubles: 0,
            incomeRubles: 0,
            stillNeededRubles: 0,
        });
    });

    it('puts the newest payment first and keeps an old charge row', () => {
        const rows = assembleRentPaymentLog(
            [{
                userId: 'a'.repeat(24),
                month: '2026-12',
                payerName: 'Анна',
                payments: [{
                    id: 'b'.repeat(24),
                    amountRubles: 4000,
                    recordedAt: '2026-12-03T09:00:00.000Z',
                    note: 'старое',
                }],
            }],
            [{
                id: 'c'.repeat(24),
                month: '2026-12',
                amountRubles: 1500,
                paidOn: '2026-12-06T09:00:00.000Z',
                payerName: 'Пётр',
                userId: null,
                note: '',
            }],
        );
        expect(rows.map((row) => row.payerName)).toEqual(['Пётр', 'Анна']);
        expect(rows[0]).toMatchObject({ source: 'income', userId: null, amountRubles: 1500 });
        expect(rows[1]).toMatchObject({ source: 'charge', note: 'старое', userId: 'a'.repeat(24) });
    });
});
