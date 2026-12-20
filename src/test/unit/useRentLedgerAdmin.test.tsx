/**
 * @file Загрузка журнала аренды, повтор после 401 и правки: успех, отказ и pending.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { APIGetUsers } from '@/api/user.api.ts';
import {
    APIAddRentContributor,
    APICreateRentGoal,
    APIDeleteRentGoal,
    APIDeleteRentIncome,
    APIDeleteRentPayment,
    APIGetRentAdmin,
    APIRecordRentMovement,
    APIRemoveRentContributor,
    APIResetRentLedger,
    APIUpdateRentGoal,
} from '@/api/rent.api.ts';
import { useRentLedgerAdmin } from '@/hooks/useRentLedgerAdmin.ts';
import type { RentAdminResponse, RentGoalView } from '../../../shared/rentLedger.ts';

vi.mock('@/api/user.api.ts', () => ({
    APIGetUsers: vi.fn(),
}));

vi.mock('@/api/rent.api.ts', () => ({
    APIGetRentAdmin: vi.fn(),
    APICreateRentGoal: vi.fn(),
    APIUpdateRentGoal: vi.fn(),
    APIDeleteRentGoal: vi.fn(),
    APIAddRentContributor: vi.fn(),
    APIRemoveRentContributor: vi.fn(),
    APIDeleteRentPayment: vi.fn(),
    APIDeleteRentIncome: vi.fn(),
    APIRecordRentMovement: vi.fn(),
    APIResetRentLedger: vi.fn(),
    readRentError: vi.fn(async (response: Response, fallback: string) => {
        try {
            const data = await response.json() as { message?: string };
            return data.message || fallback;
        } catch {
            return fallback;
        }
    }),
}));

const annaId = 'a'.repeat(24);
const borisId = 'b'.repeat(24);
const guestId = 'c'.repeat(24);
const rentId = 'e'.repeat(24);
const gearId = 'f'.repeat(24);
const chargePaymentId = 'd'.repeat(24);
const incomePaymentId = '1'.repeat(24);

const rentGoal: RentGoalView = {
    id: rentId,
    title: 'Аренда',
    kind: 'permanent',
    main: true,
    openedMonth: '2026-12',
    retiredMonth: null,
    amounts: [{ amountRubles: 50000, effectiveMonth: '2026-12' }],
    sortOrder: 0,
};

const gearGoal: RentGoalView = {
    id: gearId,
    title: 'Оборудование',
    kind: 'oneoff',
    main: false,
    openedMonth: '2026-12',
    retiredMonth: null,
    amounts: [{ amountRubles: 20000, effectiveMonth: '2026-12' }],
    sortOrder: 1,
};

const ledger: RentAdminResponse = {
    currentMonth: '2026-12',
    nextMonth: '2027-01',
    ledgerStart: '2026-12',
    goals: [rentGoal],
    summary: {
        month: '2026-12',
        potRubles: 4000,
        goals: [],
        goalsTotalRubles: 0,
        incomeRubles: 0,
        stillNeededRubles: 0,
    },
    payments: [{
        id: chargePaymentId,
        source: 'charge',
        month: '2026-12',
        amountRubles: 4000,
        paidOn: '2026-12-06T09:00:00.000Z',
        payerName: 'Борис',
        userId: borisId,
        note: '',
    }],
    contributors: [
        {
            userId: annaId,
            displayName: 'Анна',
            username: 'anna',
            active: true,
            deleted: false,
        },
        {
            userId: borisId,
            displayName: 'Борис',
            username: 'boris',
            active: true,
            deleted: false,
        },
    ],
};

const nextLedger: RentAdminResponse = {
    ...ledger,
    goals: [rentGoal, gearGoal],
};

/**
 * Успешный JSON-ответ.
 * @param body Тело
 * @returns Response-подобный объект
 */
const ok = (body: unknown) => ({
    ok: true,
    status: 200,
    json: async () => body,
}) as Response;

/**
 * Отказ с JSON `{ message }`.
 * @param status HTTP-статус
 * @param message Текст ошибки
 * @returns Response-подобный объект
 */
const fail = (status: number, message: string) => ({
    ok: false,
    status,
    json: async () => ({ message }),
}) as Response;

/**
 * Ждёт, пока журнал откроется.
 * @param result Результат renderHook
 */
const waitForLedger = async (result: { current: ReturnType<typeof useRentLedgerAdmin> }) => {
    await waitFor(() => expect(result.current.ledger).toEqual(ledger));
};

describe('useRentLedgerAdmin', () => {
    beforeEach(() => {
        vi.mocked(APIGetUsers).mockReset();
        vi.mocked(APIGetRentAdmin).mockReset();
        vi.mocked(APICreateRentGoal).mockReset();
        vi.mocked(APIUpdateRentGoal).mockReset();
        vi.mocked(APIDeleteRentGoal).mockReset();
        vi.mocked(APIAddRentContributor).mockReset();
        vi.mocked(APIRemoveRentContributor).mockReset();
        vi.mocked(APIDeleteRentPayment).mockReset();
        vi.mocked(APIDeleteRentIncome).mockReset();
        vi.mocked(APIRecordRentMovement).mockReset();
        vi.mocked(APIResetRentLedger).mockReset();
        vi.mocked(APIGetUsers).mockResolvedValue(ok([
            { _id: annaId, first_name: 'Анна', role: 'user' },
            { _id: borisId, first_name: 'Борис', role: 'user' },
            { _id: guestId, first_name: 'Гость', role: 'guest' },
        ]));
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok(ledger));
        vi.mocked(APICreateRentGoal).mockResolvedValue(ok(nextLedger));
        vi.mocked(APIUpdateRentGoal).mockResolvedValue(ok(nextLedger));
        vi.mocked(APIDeleteRentGoal).mockResolvedValue(ok(ledger));
        vi.mocked(APIAddRentContributor).mockResolvedValue(ok(nextLedger));
        vi.mocked(APIRemoveRentContributor).mockResolvedValue(ok(nextLedger));
        vi.mocked(APIDeleteRentPayment).mockResolvedValue(ok(nextLedger));
        vi.mocked(APIDeleteRentIncome).mockResolvedValue(ok(nextLedger));
        vi.mocked(APIRecordRentMovement).mockResolvedValue(ok(nextLedger));
        vi.mocked(APIResetRentLedger).mockResolvedValue(ok(nextLedger));
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('loads the ledger and studio users', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        expect(result.current.loading).toBe(true);
        expect(result.current.ledger).toBeNull();

        await waitForLedger(result);
        expect(result.current.loading).toBe(false);
        expect(result.current.users).toHaveLength(3);
        expect(result.current.error).toBeNull();
        expect(APIGetRentAdmin).toHaveBeenCalledTimes(1);
        expect(APIGetUsers).toHaveBeenCalledTimes(1);
    });

    it('retries the ledger once after 401 and then opens it', async () => {
        vi.mocked(APIGetRentAdmin)
            .mockResolvedValueOnce(fail(401, 'нет сессии'))
            .mockResolvedValueOnce(ok(ledger));
        const { result } = renderHook(() => useRentLedgerAdmin());

        await waitForLedger(result);
        expect(APIGetRentAdmin).toHaveBeenCalledTimes(2);
        expect(result.current.error).toBeNull();
    });

    it('retries users once after 403', async () => {
        vi.mocked(APIGetUsers)
            .mockResolvedValueOnce(fail(403, 'нет прав'))
            .mockResolvedValueOnce(ok([
                { _id: annaId, first_name: 'Анна', role: 'user' },
            ]));
        const { result } = renderHook(() => useRentLedgerAdmin());

        await waitForLedger(result);
        expect(APIGetUsers).toHaveBeenCalledTimes(2);
        expect(result.current.users).toHaveLength(1);
    });

    it('shows the ledger error and keeps users empty when opening fails', async () => {
        vi.mocked(APIGetRentAdmin).mockResolvedValue(fail(500, 'журнал недоступен'));
        const { result } = renderHook(() => useRentLedgerAdmin());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.ledger).toBeNull();
        expect(result.current.error).toBe('журнал недоступен');
        expect(result.current.users).toEqual([]);
    });

    it('falls back when opening throws', async () => {
        vi.mocked(APIGetRentAdmin).mockRejectedValue(new Error('network'));
        const { result } = renderHook(() => useRentLedgerAdmin());

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.error).toBe('Не удалось открыть аренду');
        expect(result.current.ledger).toBeNull();
    });

    it('opens the ledger even if the users list fails', async () => {
        vi.mocked(APIGetUsers).mockResolvedValue(fail(500, 'люди недоступны'));
        const { result } = renderHook(() => useRentLedgerAdmin());

        await waitForLedger(result);
        expect(result.current.users).toEqual([]);
        expect(result.current.error).toBeNull();
    });

    it('saves a goal amount and shows the success notice', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        let saved = false;
        await act(async () => {
            saved = await result.current.saveGoalAmount(rentGoal, 55000, 'current');
        });

        expect(saved).toBe(true);
        expect(APIUpdateRentGoal).toHaveBeenCalledWith(rentId, {
            amountRubles: 55000,
            effectiveMonth: '2026-12',
        });
        expect(result.current.ledger).toEqual(nextLedger);
        expect(result.current.notice).toBe('Сумма сохранена.');
        expect(result.current.error).toBeNull();
        expect(result.current.busy).toBe(false);
    });

    it('rejects a non-integer goal amount without calling the API', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        let saved = true;
        await act(async () => {
            saved = await result.current.saveGoalAmount(rentGoal, 12.5, 'current');
        });

        expect(saved).toBe(false);
        expect(APIUpdateRentGoal).not.toHaveBeenCalled();
        expect(result.current.error).toBe('Укажите сумму в целых рублях');
        expect(result.current.ledger).toEqual(ledger);
    });

    it('creates a one-off goal from the current month', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        let saved = false;
        await act(async () => {
            saved = await result.current.createGoal({
                title: 'Оборудование',
                amountRubles: 20000,
                kind: 'oneoff',
                when: 'current',
                main: false,
            });
        });

        expect(saved).toBe(true);
        expect(APICreateRentGoal).toHaveBeenCalledWith({
            title: 'Оборудование',
            amountRubles: 20000,
            kind: 'oneoff',
            openedMonth: '2026-12',
        });
        expect(result.current.notice).toBe('Цель добавлена.');
        expect(result.current.ledger).toEqual(nextLedger);
    });

    it('stops a goal from the next month', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        await act(async () => {
            await result.current.stopGoal(gearGoal, 'next');
        });

        expect(APIUpdateRentGoal).toHaveBeenCalledWith(gearId, { retiredMonth: '2027-01' });
        expect(result.current.notice).toBe('Цель остановлена. Прошлый месяц её помнит.');
    });

    it('deletes a goal', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        await act(async () => {
            await result.current.deleteGoal(gearId);
        });

        expect(APIDeleteRentGoal).toHaveBeenCalledWith(gearId);
        expect(result.current.notice).toBe('Цель удалена.');
        expect(result.current.ledger).toEqual(ledger);
    });

    it('adds and removes a contributor', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        await act(async () => {
            await result.current.addPerson(guestId);
        });
        expect(APIAddRentContributor).toHaveBeenCalledWith({ userId: guestId });
        expect(result.current.notice).toBe('Человек добавлен в список участников.');

        await act(async () => {
            await result.current.removePerson(annaId);
        });
        expect(APIRemoveRentContributor).toHaveBeenCalledWith(annaId);
        expect(result.current.notice).toBe('Человек убран из списка. Платежи остаются в журнале.');
    });

    it('does not add a person when the id is empty', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        let saved = true;
        await act(async () => {
            saved = await result.current.addPerson('');
        });

        expect(saved).toBe(false);
        expect(APIAddRentContributor).not.toHaveBeenCalled();
    });

    it('deletes a charge payment and an income payment', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        await act(async () => {
            await result.current.deletePayment({
                source: 'charge',
                userId: borisId,
                month: '2026-12',
                paymentId: chargePaymentId,
            });
        });
        expect(APIDeleteRentPayment).toHaveBeenCalledWith(borisId, '2026-12', chargePaymentId);
        expect(result.current.notice).toBe('Платёж удалён.');

        await act(async () => {
            await result.current.deletePayment({
                source: 'income',
                userId: null,
                month: '2026-12',
                paymentId: incomePaymentId,
            });
        });
        expect(APIDeleteRentIncome).toHaveBeenCalledWith(incomePaymentId);
    });

    it('records a named payment and a studio member payment', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        await act(async () => {
            await result.current.recordPayment({
                month: '2026-12',
                payerChoice: 'other',
                payerName: 'Пётр',
                paymentAmount: '3 000',
                paymentDate: '',
                paymentNote: 'перевод',
            });
        });
        expect(APIRecordRentMovement).toHaveBeenCalledWith({
            month: '2026-12',
            amountRubles: 3000,
            payerName: 'Пётр',
            note: 'перевод',
        });
        expect(result.current.notice).toBe('Платёж записан.');

        await act(async () => {
            await result.current.recordPayment({
                month: '2027-01',
                payerChoice: annaId,
                payerName: '',
                paymentAmount: '1500',
                paymentDate: '2026-12-20',
                paymentNote: '',
            });
        });
        expect(APIRecordRentMovement).toHaveBeenLastCalledWith({
            month: '2027-01',
            amountRubles: 1500,
            userId: annaId,
            paidOn: '2026-12-20',
        });
    });

    it('asks for a whole amount and a payer before recording', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        await act(async () => {
            await result.current.recordPayment({
                month: '2026-12',
                payerChoice: annaId,
                payerName: '',
                paymentAmount: '12.5',
                paymentDate: '',
                paymentNote: '',
            });
        });
        expect(result.current.error).toBe('Укажите сумму в целых рублях');
        expect(APIRecordRentMovement).not.toHaveBeenCalled();

        await act(async () => {
            await result.current.recordPayment({
                month: '2026-12',
                payerChoice: '',
                payerName: '',
                paymentAmount: '1000',
                paymentDate: '',
                paymentNote: '',
            });
        });
        expect(result.current.error).toBe('Укажите, кто заплатил');

        await act(async () => {
            await result.current.recordPayment({
                month: '2026-12',
                payerChoice: 'other',
                payerName: '   ',
                paymentAmount: '1000',
                paymentDate: '',
                paymentNote: '',
            });
        });
        expect(result.current.error).toBe('Укажите, кто заплатил');
        expect(APIRecordRentMovement).not.toHaveBeenCalled();
    });

    it('resets the ledger and keeps the goals notice', async () => {
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        await act(async () => {
            await result.current.resetLedger();
        });

        expect(APIResetRentLedger).toHaveBeenCalledTimes(1);
        expect(result.current.notice).toBe('Журнал очищен. Цели на месте.');
        expect(result.current.ledger).toEqual(nextLedger);
    });

    it('keeps the previous ledger and shows the API error when a mutation fails', async () => {
        vi.mocked(APIUpdateRentGoal).mockResolvedValue(fail(400, 'сумма не принята'));
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        let saved = true;
        await act(async () => {
            saved = await result.current.saveGoalAmount(rentGoal, 55000, 'next');
        });

        expect(saved).toBe(false);
        expect(result.current.ledger).toEqual(ledger);
        expect(result.current.error).toBe('сумма не принята');
        expect(result.current.notice).toBeNull();
        expect(result.current.busy).toBe(false);
    });

    it('uses the fallback phrase when a mutation throws', async () => {
        vi.mocked(APIResetRentLedger).mockRejectedValue(new Error('offline'));
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        await act(async () => {
            await result.current.resetLedger();
        });

        expect(result.current.error).toBe('Не удалось очистить журнал');
        expect(result.current.ledger).toEqual(ledger);
        expect(result.current.busy).toBe(false);
    });

    it('sets busy while a mutation is in flight and clears a previous error', async () => {
        let resolveUpdate: ((value: Response) => void) | undefined;
        vi.mocked(APIUpdateRentGoal).mockImplementation(() => new Promise((resolve) => {
            resolveUpdate = resolve;
        }));
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        act(() => {
            result.current.showError('старая ошибка');
        });
        expect(result.current.error).toBe('старая ошибка');

        let pending: Promise<boolean> | undefined;
        act(() => {
            pending = result.current.saveGoalAmount(rentGoal, 55000, 'current');
        });
        await waitFor(() => expect(result.current.busy).toBe(true));
        expect(result.current.error).toBeNull();

        await act(async () => {
            resolveUpdate?.(ok(nextLedger));
            await pending;
        });
        expect(result.current.busy).toBe(false);
        expect(result.current.notice).toBe('Сумма сохранена.');
        expect(result.current.ledger).toEqual(nextLedger);
    });

    it('uses the mutation fallback when the error body has no message', async () => {
        vi.mocked(APIDeleteRentGoal).mockResolvedValue({
            ok: false,
            status: 500,
            json: async () => {
                throw new Error('no json');
            },
        } as unknown as Response);
        const { result } = renderHook(() => useRentLedgerAdmin());
        await waitForLedger(result);

        await act(async () => {
            await result.current.deleteGoal(gearId);
        });

        expect(result.current.error).toBe('Не удалось удалить цель');
        expect(result.current.ledger).toEqual(ledger);
    });
});
