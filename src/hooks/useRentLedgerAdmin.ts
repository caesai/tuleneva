/**
 * @file Журнал аренды для админки: загрузка, правки и сообщения на экране.
 * Страница рисует итоги и окна; запросы, pending и ошибки живут здесь.
 */
import { useCallback, useEffect, useState } from 'react';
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
import { requestJson } from '@/api/requestJson.ts';
import type { IUser } from '@/types/user.types.ts';
import {
    RENT_MAX_RUBLES,
    type RentAdminResponse,
    type RentGoalKind,
    type RentGoalView,
} from '../../shared/rentLedger.ts';

/**
 * Целые рубли из поля. Пустое и дробное значение не проходят.
 * @param raw Текст поля
 * @returns Сумма или null
 */
export const parseRubles = (raw: string): number | null => {
    const trimmed = raw.trim().replace(/\s+/g, '');
    if (!/^\d+$/.test(trimmed)) {
        return null;
    }
    const value = Number(trimmed);
    if (!Number.isInteger(value) || value < 1 || value > RENT_MAX_RUBLES) {
        return null;
    }
    return value;
};

/**
 * Месяц для новой суммы: не раньше декабря 2026.
 * @param when С этого месяца или со следующего
 * @param ledger Журнал
 * @returns Ключ YYYY-MM
 */
export const monthChoice = (when: 'current' | 'next', ledger: RentAdminResponse): string => {
    const current = ledger.currentMonth < ledger.ledgerStart
        ? ledger.ledgerStart
        : ledger.currentMonth;
    if (when === 'current') {
        return current;
    }
    return ledger.nextMonth < current ? current : ledger.nextMonth;
};

/** Поля формы «Отметить платёж». */
export interface RentPaymentDraft {
    /** Просматриваемый месяц YYYY-MM */
    month: string;
    /** Id человека, `other` или пустая строка */
    payerChoice: string;
    /** Имя, если человека нет в списке */
    payerName: string;
    /** Сумма из поля */
    paymentAmount: string;
    /** Дата YYYY-MM-DD или пусто */
    paymentDate: string;
    /** Заметка или пусто */
    paymentNote: string;
}

/** Удаление строки журнала: старое начисление или платёж котла. */
export interface RentPaymentDelete {
    source: 'charge' | 'income';
    userId: string | null;
    month: string;
    paymentId: string;
}

/**
 * Состояние журнала и правки админа.
 */
export interface IUseRentLedgerAdminResult {
    /** Журнал или null, пока не открыт */
    ledger: RentAdminResponse | null;
    /** Люди студии для карточек и выбора */
    users: IUser[];
    /** Первая загрузка ещё идёт */
    loading: boolean;
    /** Идёт сохранение правки */
    busy: boolean;
    /** Ошибка загрузки, проверки или правки */
    error: string | null;
    /** Короткое подтверждение после успешной правки */
    notice: string | null;
    /**
     * Показать ошибку проверки формы.
     * @param message Текст на экране
     */
    showError: (message: string) => void;
    /**
     * Сохранить новую сумму постоянной цели.
     * @param goal Цель
     * @param amountRubles Сумма в целых рублях
     * @param when С этого месяца или со следующего
     * @returns true, если журнал обновлён
     */
    saveGoalAmount: (
        goal: RentGoalView,
        amountRubles: number,
        when: 'current' | 'next',
    ) => Promise<boolean>;
    /**
     * Добавить цель.
     * @param input Название, сумма, вид, месяц и признак аренды
     * @returns true, если журнал обновлён
     */
    createGoal: (input: {
        title: string;
        amountRubles: number;
        kind: RentGoalKind;
        when: 'current' | 'next';
        main: boolean;
    }) => Promise<boolean>;
    /**
     * Остановить цель с выбранного месяца.
     * @param goal Цель
     * @param when С этого месяца или со следующего
     * @returns true, если журнал обновлён
     */
    stopGoal: (goal: RentGoalView, when: 'current' | 'next') => Promise<boolean>;
    /**
     * Удалить цель, которая ещё не вошла в прошлый месяц.
     * @param goalId Id цели
     * @returns true, если журнал обновлён
     */
    deleteGoal: (goalId: string) => Promise<boolean>;
    /**
     * Добавить человека в список участников.
     * @param userId Id пользователя
     * @returns true, если журнал обновлён
     */
    addPerson: (userId: string) => Promise<boolean>;
    /**
     * Убрать человека из списка. Платежи остаются.
     * @param userId Id пользователя
     * @returns true, если журнал обновлён
     */
    removePerson: (userId: string) => Promise<boolean>;
    /**
     * Удалить платёж из журнала.
     * @param payment Источник, месяц и id
     * @returns true, если журнал обновлён
     */
    deletePayment: (payment: RentPaymentDelete) => Promise<boolean>;
    /**
     * Записать платёж в котёл просматриваемого месяца.
     * @param draft Поля формы
     * @returns true, если журнал обновлён
     */
    recordPayment: (draft: RentPaymentDraft) => Promise<boolean>;
    /**
     * Очистить платежи и список участников. Цели остаются.
     * @returns true, если журнал обновлён
     */
    resetLedger: () => Promise<boolean>;
}

/**
 * Подставляет свежий журнал после правки.
 * @param body Ответ сервера
 * @returns Журнал
 */
const asLedger = (body: unknown): RentAdminResponse => body as RentAdminResponse;

/**
 * Журнал целей, платежей и участников для admin и super_admin.
 * При 401/403 загрузка повторяется один раз. Правка подставляет ответ сервера.
 *
 * @returns Журнал, люди студии, сообщения и действия
 */
export const useRentLedgerAdmin = (): IUseRentLedgerAdminResult => {
    const [ledger, setLedger] = useState<RentAdminResponse | null>(null);
    const [users, setUsers] = useState<IUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [ledgerResult, usersResult] = await Promise.all([
                requestJson<RentAdminResponse>(
                    () => APIGetRentAdmin(),
                    'Не удалось открыть аренду',
                    { retryUnauthorized: true },
                ),
                requestJson<IUser[]>(
                    () => APIGetUsers(),
                    'Не удалось открыть аренду',
                    { retryUnauthorized: true },
                ),
            ]);
            const networkCause = ledgerResult.cause ?? usersResult.cause;
            if (networkCause !== undefined) {
                console.error(networkCause);
                setError('Не удалось открыть аренду');
                return;
            }
            if (!ledgerResult.ok) {
                setError(ledgerResult.error);
                return;
            }
            setLedger(ledgerResult.data);
            if (usersResult.ok) {
                setUsers(usersResult.data);
            }
            setError(null);
        } catch (err) {
            console.error(err);
            setError('Не удалось открыть аренду');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    /**
     * Выполняет правку и подставляет свежий журнал.
     * @param request Запрос
     * @param fallback Фраза при сбое
     * @returns Тело или null
     */
    const apply = async (request: () => Promise<Response>, fallback: string): Promise<unknown> => {
        setBusy(true);
        setError(null);
        try {
            const result = await requestJson<unknown>(request, fallback);
            if (!result.ok) {
                if (result.cause !== undefined) {
                    console.error(result.cause);
                }
                setError(result.error);
                return null;
            }
            return result.data;
        } catch (err) {
            console.error(err);
            setError(fallback);
            return null;
        } finally {
            setBusy(false);
        }
    };

    /**
     * Принимает журнал после успешной правки.
     * @param body Ответ или null
     * @param successNotice Текст после успеха
     * @returns true, если журнал обновлён
     */
    const commit = (body: unknown, successNotice: string): boolean => {
        if (!body) {
            return false;
        }
        setLedger(asLedger(body));
        setNotice(successNotice);
        return true;
    };

    const showError = (message: string) => {
        setError(message);
    };

    const saveGoalAmount = async (
        goal: RentGoalView,
        amountRubles: number,
        when: 'current' | 'next',
    ): Promise<boolean> => {
        if (!ledger) {
            return false;
        }
        if (!Number.isInteger(amountRubles)) {
            setError('Укажите сумму в целых рублях');
            return false;
        }
        const body = await apply(
            () => APIUpdateRentGoal(goal.id, {
                amountRubles,
                effectiveMonth: monthChoice(when, ledger),
            }),
            'Не удалось сохранить сумму',
        );
        return commit(body, 'Сумма сохранена.');
    };

    const createGoal = async (input: {
        title: string;
        amountRubles: number;
        kind: RentGoalKind;
        when: 'current' | 'next';
        main: boolean;
    }): Promise<boolean> => {
        if (!ledger) {
            return false;
        }
        const body = await apply(
            () => APICreateRentGoal({
                title: input.title,
                amountRubles: input.amountRubles,
                kind: input.kind,
                openedMonth: monthChoice(input.when, ledger),
                ...(input.main ? { main: true } : {}),
            }),
            'Не удалось добавить цель',
        );
        return commit(body, 'Цель добавлена.');
    };

    const stopGoal = async (goal: RentGoalView, when: 'current' | 'next'): Promise<boolean> => {
        if (!ledger) {
            return false;
        }
        const body = await apply(
            () => APIUpdateRentGoal(goal.id, { retiredMonth: monthChoice(when, ledger) }),
            'Не удалось остановить цель',
        );
        return commit(body, 'Цель остановлена. Прошлый месяц её помнит.');
    };

    const deleteGoal = async (goalId: string): Promise<boolean> => {
        const body = await apply(
            () => APIDeleteRentGoal(goalId),
            'Не удалось удалить цель',
        );
        return commit(body, 'Цель удалена.');
    };

    const addPerson = async (userId: string): Promise<boolean> => {
        if (!userId) {
            return false;
        }
        const body = await apply(
            () => APIAddRentContributor({ userId }),
            'Не удалось добавить человека',
        );
        return commit(body, 'Человек добавлен в список участников.');
    };

    const removePerson = async (userId: string): Promise<boolean> => {
        const body = await apply(
            () => APIRemoveRentContributor(userId),
            'Не удалось убрать человека',
        );
        return commit(body, 'Человек убран из списка. Платежи остаются в журнале.');
    };

    const deletePayment = async (payment: RentPaymentDelete): Promise<boolean> => {
        const body = await apply(
            () => (payment.source === 'income'
                ? APIDeleteRentIncome(payment.paymentId)
                : APIDeleteRentPayment(payment.userId ?? '', payment.month, payment.paymentId)),
            'Не удалось удалить платёж',
        );
        return commit(body, 'Платёж удалён.');
    };

    const recordPayment = async (draft: RentPaymentDraft): Promise<boolean> => {
        if (!ledger) {
            return false;
        }
        const amountRubles = parseRubles(draft.paymentAmount);
        if (amountRubles == null) {
            setError('Укажите сумму в целых рублях');
            return false;
        }
        const note = draft.paymentNote.trim();
        const paidOn = draft.paymentDate.trim();
        const payload = {
            month: draft.month,
            amountRubles,
            ...(note ? { note } : {}),
            ...(paidOn ? { paidOn } : {}),
        };
        let request: () => Promise<Response>;
        if (draft.payerChoice === 'other') {
            const name = draft.payerName.trim();
            if (!name) {
                setError('Укажите, кто заплатил');
                return false;
            }
            request = () => APIRecordRentMovement({ ...payload, payerName: name });
        } else if (draft.payerChoice) {
            request = () => APIRecordRentMovement({ ...payload, userId: draft.payerChoice });
        } else {
            setError('Укажите, кто заплатил');
            return false;
        }
        const body = await apply(request, 'Не удалось записать платёж');
        return commit(body, 'Платёж записан.');
    };

    const resetLedger = async (): Promise<boolean> => {
        const body = await apply(
            () => APIResetRentLedger(),
            'Не удалось очистить журнал',
        );
        return commit(body, 'Журнал очищен. Цели на месте.');
    };

    return {
        ledger,
        users,
        loading,
        busy,
        error,
        notice,
        showError,
        saveGoalAmount,
        createGoal,
        stopGoal,
        deleteGoal,
        addPerson,
        removePerson,
        deletePayment,
        recordPayment,
        resetLedger,
    };
};
