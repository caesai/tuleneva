/**
 * @file Движение денег за аренду студии.
 * Сверху — три плитки месяца: цель, что пришло и сколько ещё нужно.
 * Начислено, принято и остаток тише плиток. Журнал платежей плотнее.
 * Список долей ещё тише. Онлайн-оплаты нет.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import { APIGetUsers } from '@/api/user.api.ts';
import {
    APIAddRentContributor,
    APIDeleteRentIncome,
    APIDeleteRentMonth,
    APIDeleteRentPayment,
    APIGetRentAdmin,
    APIRecordRentMovement,
    APIRecordRentPayment,
    APIRemoveRentContributor,
    APIResetRentLedger,
    APISetRentRate,
    APISetRentTarget,
    APIWaiveRentMonth,
    readRentError,
} from '@/api/rent.api.ts';
import { retryOnceIfUnauthorized } from '@/api/retryUnauthorized.ts';
import type { IUser } from '@/types/user.types.ts';
import ui from '@/theme/ui.module.css';
import css from './AdminRentPage.module.css';
import {
    RENT_MAX_RUBLES,
    applicableRentRate,
    formatRentDueLabel,
    formatRentMonthFrom,
    formatRentMonthTitle,
    formatRentStillNeeded,
    formatRubles,
    rentDisplayName,
    rentStatusText,
    shiftRentMonth,
    summarizeRentMonth,
    type RentAdminResponse,
    type RentContributorView,
    type RentMonthView,
    type RentPaymentLogEntry,
    type SetRentRateResult,
} from '../../../shared/rentLedger.ts';

/** Диалог поверх журнала. */
type RentDialog =
    | { kind: 'partial'; userId: string; month: string; outstanding: number; name: string }
    | { kind: 'waive'; userId: string; month: string; name: string; title: string }
    | { kind: 'remove'; userId: string; name: string }
    | {
        kind: 'deletePayment';
        source: 'charge' | 'income';
        userId: string | null;
        month: string;
        paymentId: string;
        amount: number;
        name: string;
    }
    | { kind: 'deleteMonth'; userId: string; month: string; name: string; title: string }
    | { kind: 'reset' }
    | null;

/**
 * Дата платежа по календарю Москвы.
 * @param iso Метка из журнала
 * @returns Короткая дата
 */
const formatPaidOn = (iso: string): string => (
    new Date(iso).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
);

/**
 * Целые рубли из поля. Пустое и дробное значение не проходят.
 * @param raw Текст поля
 * @returns Сумма или null
 */
const parseRubles = (raw: string): number | null => {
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
 * Цвет чипа статуса. Списание серое, просрочка красная, оплата зелёная.
 * @param month Месяц
 * @returns Классы чипа
 */
const statusChipClass = (month: RentMonthView): string => {
    if (month.status === 'paid') {
        return `${ui.chip} ${ui.chipStatic} ${ui.chipShooting}`;
    }
    if (month.status === 'waived') {
        return `${ui.chip} ${ui.chipStatic} ${css.chipMuted}`;
    }
    if (month.overdue) {
        return `${ui.chip} ${ui.chipStatic} ${ui.chipRecording}`;
    }
    return `${ui.chip} ${ui.chipStatic} ${ui.chipRehearsal}`;
};

/**
 * Плитка «сколько ещё нужно до цели».
 * Слова те же, что у formatRentStillNeeded: сумма крупнее подписи.
 * Ноль показывает «Цель закрыта» без отдельной цифры.
 * @param stillNeeded Положительное — не хватает, отрицательное — пришло больше, ноль — цель закрыта
 * @returns Плитка итога
 */
const StillNeededTile: React.FC<{ stillNeeded: number }> = ({ stillNeeded }) => {
    const phrase = formatRentStillNeeded(stillNeeded);
    if (stillNeeded === 0) {
        return (
            <p className={css.stat}>
                <span className={`${css.statValue} ${css.statValuePhrase}`}>{phrase}</span>
            </p>
        );
    }
    const amount = formatRubles(Math.abs(stillNeeded));
    const label = phrase.endsWith(amount) ? phrase.slice(0, -amount.length).trim() : '';
    if (!label) {
        return (
            <p className={css.stat}>
                <span className={css.statValue}>{phrase}</span>
            </p>
        );
    }
    return (
        <p className={css.stat}>
            <span className={css.statLabel}>{`${label} `}</span>
            <span className={css.statValue}>{amount}</span>
        </p>
    );
};

/**
 * Журнал аренды для admin и super_admin.
 * @returns Страница /admin/rent
 */
export const AdminRentPage: React.FC = () => {
    const [ledger, setLedger] = useState<RentAdminResponse | null>(null);
    const [users, setUsers] = useState<IUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [amount, setAmount] = useState('');
    const [when, setWhen] = useState<'current' | 'next'>('next');
    const [targetAmount, setTargetAmount] = useState('');
    const [targetWhen, setTargetWhen] = useState<'current' | 'next'>('next');
    const [candidateId, setCandidateId] = useState('');
    const [waiveOnAdd, setWaiveOnAdd] = useState(false);
    const [busy, setBusy] = useState(false);
    const [dialog, setDialog] = useState<RentDialog>(null);
    const [partialAmount, setPartialAmount] = useState('');
    const [monthCursor, setMonthCursor] = useState<string | null>(null);
    const [payerChoice, setPayerChoice] = useState('');
    const [payerName, setPayerName] = useState('');
    const [paymentAmount, setPaymentAmount] = useState('');
    const [paymentDate, setPaymentDate] = useState('');
    const [paymentNote, setPaymentNote] = useState('');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const [ledgerResponse, usersResponse] = await Promise.all([
                retryOnceIfUnauthorized(() => APIGetRentAdmin()),
                retryOnceIfUnauthorized(() => APIGetUsers()),
            ]);
            if (!ledgerResponse.ok) {
                setError(await readRentError(ledgerResponse, 'Не удалось открыть аренду'));
                return;
            }
            setLedger(await ledgerResponse.json() as RentAdminResponse);
            if (usersResponse.ok) {
                setUsers(await usersResponse.json() as IUser[]);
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
            const response = await request();
            if (!response.ok) {
                setError(await readRentError(response, fallback));
                return null;
            }
            return await response.json();
        } catch (err) {
            console.error(err);
            setError(fallback);
            return null;
        } finally {
            setBusy(false);
        }
    };

    const saveRate = async () => {
        if (!ledger) {
            return;
        }
        const amountRubles = parseRubles(amount);
        if (amountRubles == null) {
            setError('Укажите сумму в целых рублях');
            return;
        }
        const effectiveMonth = ledger.rate
            ? (when === 'next' ? ledger.nextMonth : ledger.currentMonth)
            : (ledger.currentMonth < ledger.ledgerStart ? ledger.ledgerStart : ledger.currentMonth);
        const body = await apply(
            () => APISetRentRate({ amountRubles, effectiveMonth }),
            'Не удалось сохранить сумму',
        ) as SetRentRateResult | null;
        if (!body) {
            return;
        }
        setLedger(body.ledger);
        setAmount('');
        setNotice(body.keptCharges > 0
            ? 'Месяцы, где уже есть платёж или списание, остались при прежней сумме.'
            : 'Сумма сохранена.');
    };

    const saveTarget = async () => {
        if (!ledger) {
            return;
        }
        const amountRubles = parseRubles(targetAmount);
        if (amountRubles == null) {
            setError('Укажите сумму в целых рублях');
            return;
        }
        const effectiveMonth = ledger.target
            ? (targetWhen === 'next' ? ledger.nextMonth : ledger.currentMonth)
            : (ledger.currentMonth < ledger.ledgerStart ? ledger.ledgerStart : ledger.currentMonth);
        const body = await apply(
            () => APISetRentTarget({ amountRubles, effectiveMonth }),
            'Не удалось сохранить цель',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setTargetAmount('');
        setNotice('Цель аренды студии сохранена.');
    };

    const addPerson = async () => {
        if (!candidateId) {
            return;
        }
        const waive = waiveOnAdd;
        const body = await apply(
            () => APIAddRentContributor({ userId: candidateId, waiveCurrentMonth: waive }),
            'Не удалось добавить человека',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setCandidateId('');
        setWaiveOnAdd(false);
        setNotice(waive
            ? 'Человек добавлен, текущий месяц списан.'
            : 'Человек добавлен. Текущий месяц включён.');
    };

    const markPaid = async (person: RentContributorView, month: RentMonthView) => {
        const body = await apply(
            () => APIRecordRentPayment(person.userId, month.month, month.outstanding),
            'Не удалось отметить оплату',
        ) as RentAdminResponse | null;
        if (body) {
            setLedger(body);
            setNotice(`${person.displayName}: ${formatRentMonthTitle(month.month)} оплачен.`);
        }
    };

    const submitPartial = async () => {
        if (!dialog || dialog.kind !== 'partial') {
            return;
        }
        const amountRubles = parseRubles(partialAmount);
        if (amountRubles == null) {
            setError('Укажите сумму в целых рублях');
            return;
        }
        if (amountRubles > dialog.outstanding) {
            setError('Сумма больше остатка');
            return;
        }
        const body = await apply(
            () => APIRecordRentPayment(dialog.userId, dialog.month, amountRubles),
            'Не удалось записать платёж',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setPartialAmount('');
        setNotice('Платёж записан.');
    };

    const submitWaive = async () => {
        if (!dialog || dialog.kind !== 'waive') {
            return;
        }
        const body = await apply(
            () => APIWaiveRentMonth(dialog.userId, dialog.month),
            'Не удалось списать месяц',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice('Месяц списан. Уже принятые деньги остаются в истории.');
    };

    const submitRemove = async (eraseHistory: boolean) => {
        if (!dialog || dialog.kind !== 'remove') {
            return;
        }
        const body = await apply(
            () => APIRemoveRentContributor(dialog.userId, { eraseHistory }),
            'Не удалось убрать человека',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice(eraseHistory
            ? 'Человек убран из списка, его начисления и платежи удалены.'
            : 'Новые месяцы этому человеку не откроются. Уже открытый месяц на месте.');
    };

    const submitDeletePayment = async () => {
        if (!dialog || dialog.kind !== 'deletePayment') {
            return;
        }
        const body = await apply(
            () => (dialog.source === 'income'
                ? APIDeleteRentIncome(dialog.paymentId)
                : APIDeleteRentPayment(dialog.userId ?? '', dialog.month, dialog.paymentId)),
            'Не удалось удалить платёж',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice(dialog.source === 'income'
            ? 'Платёж удалён.'
            : 'Платёж удалён. Остаток пересчитан.');
    };

    const submitMovement = async () => {
        if (!ledger) {
            return;
        }
        const amountRubles = parseRubles(paymentAmount);
        if (amountRubles == null) {
            setError('Укажите сумму в целых рублях');
            return;
        }
        const month = monthCursor ?? ledger.currentMonth;
        const note = paymentNote.trim();
        const paidOn = paymentDate.trim();
        const payload = {
            month,
            amountRubles,
            ...(note ? { note } : {}),
            ...(paidOn ? { paidOn } : {}),
        };
        let request: () => Promise<Response>;
        if (payerChoice === 'other') {
            const name = payerName.trim();
            if (!name) {
                setError('Укажите, кто заплатил');
                return;
            }
            request = () => APIRecordRentMovement({ ...payload, payerName: name });
        } else if (payerChoice) {
            request = () => APIRecordRentMovement({ ...payload, userId: payerChoice });
        } else {
            setError('Укажите, кто заплатил');
            return;
        }
        const body = await apply(request, 'Не удалось записать платёж') as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setPayerChoice('');
        setPayerName('');
        setPaymentAmount('');
        setPaymentDate('');
        setPaymentNote('');
        setNotice('Платёж записан.');
    };

    const submitDeleteMonth = async () => {
        if (!dialog || dialog.kind !== 'deleteMonth') {
            return;
        }
        const body = await apply(
            () => APIDeleteRentMonth(dialog.userId, dialog.month),
            'Не удалось удалить месяц',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice('Месяц удалён и сам не откроется снова.');
    };

    const submitReset = async () => {
        const body = await apply(
            () => APIResetRentLedger(),
            'Не удалось очистить журнал',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice('Журнал очищен. Доля каждого и цель аренды студии на месте.');
    };

    const activeIds = new Set(
        (ledger?.contributors ?? []).filter((person) => person.active).map((person) => person.userId),
    );
    const candidates = users.filter((person) => person._id && !activeIds.has(person._id));
    const payers = users
        .filter((person) => person._id)
        .slice()
        .sort((left, right) => rentDisplayName(left).localeCompare(rentDisplayName(right), 'ru'));
    const viewedMonth = monthCursor ?? ledger?.currentMonth ?? '';
    const monthFloor = ledger
        ? (ledger.currentMonth < ledger.ledgerStart ? ledger.currentMonth : ledger.ledgerStart)
        : '';
    const monthCeiling = ledger
        ? [
            ledger.nextMonth,
            ledger.currentMonth,
            ...(ledger.payments ?? []).map((payment) => payment.month),
            ...ledger.targets.map((target) => target.effectiveMonth),
        ].reduce((max, month) => (month > max ? month : max), ledger.currentMonth)
        : '';
    const summary = ledger && viewedMonth
        ? summarizeRentMonth(
            viewedMonth,
            ledger.contributors.flatMap((person) => person.months),
            applicableRentRate(ledger.targets, viewedMonth)?.amountRubles ?? null,
            (ledger.payments ?? []).filter((payment) => payment.source === 'income'),
        )
        : null;
    const monthPayments = (ledger?.payments ?? []).filter((payment) => payment.month === viewedMonth);
    const previousMonth = viewedMonth ? shiftRentMonth(viewedMonth, -1) : null;
    const followingMonth = viewedMonth ? shiftRentMonth(viewedMonth, 1) : null;

    const askDeletePayment = (payment: RentPaymentLogEntry) => {
        setDialog({
            kind: 'deletePayment',
            source: payment.source,
            userId: payment.userId,
            month: payment.month,
            paymentId: payment.id,
            amount: payment.amountRubles,
            name: payment.payerName,
        });
    };

    return (
        <div className={css.page}>
            <AppHeader title="Аренда" backTo="/admin" backLabel="К пользователям" />
            <div className={css.shell}>
                <p className={ui.lead}>
                    Деньги за аренду студии за выбранный месяц: цель, что уже пришло
                    и сколько ещё нужно. В журнал попадает каждый платёж, в том числе
                    от тех, кого нет в списке. Ниже — кто делит долю.
                    Часы репетиций на сумму не влияют. Оплата здесь только отмечается.
                </p>
                {error ? <p className={ui.error} role="alert">{error}</p> : null}
                {notice ? <p className={ui.lead}>{notice}</p> : null}
                {loading && !ledger ? <p className={ui.lead}>Загрузка…</p> : null}
                {ledger && summary ? (
                    <>
                        <section className={css.summary} aria-label="Итоги месяца">
                            <div className={css.monthNav}>
                                <button
                                    type="button"
                                    className={ui.secondary}
                                    aria-label="Предыдущий месяц"
                                    disabled={busy || !previousMonth || previousMonth < monthFloor}
                                    onClick={() => previousMonth && setMonthCursor(previousMonth)}
                                >
                                    ‹
                                </button>
                                <h2 className={css.viewTitle}>{formatRentMonthTitle(summary.month)}</h2>
                                <button
                                    type="button"
                                    className={ui.secondary}
                                    aria-label="Следующий месяц"
                                    disabled={busy || !followingMonth || followingMonth > monthCeiling}
                                    onClick={() => followingMonth && setMonthCursor(followingMonth)}
                                >
                                    ›
                                </button>
                            </div>
                            <div className={css.stats}>
                                <p className={css.stat}>
                                    <span className={css.statLabel}>Аренда студии целиком </span>
                                    {summary.targetRubles == null ? (
                                        <span className={`${css.statValue} ${css.statValuePhrase}`}>ещё не задана</span>
                                    ) : (
                                        <span className={css.statValue}>{formatRubles(summary.targetRubles)}</span>
                                    )}
                                </p>
                                <p className={css.stat}>
                                    <span className={css.statLabel}>Пришло </span>
                                    <span className={css.statValue}>{formatRubles(summary.income)}</span>
                                </p>
                                {summary.stillNeeded != null ? (
                                    <StillNeededTile stillNeeded={summary.stillNeeded} />
                                ) : null}
                            </div>
                            <div className={css.quiet}>
                                <p className={css.figures}>Начислено {formatRubles(summary.billed)}</p>
                                <p className={css.figures}>Принято {formatRubles(summary.paid)}</p>
                                <p className={css.figures}>Осталось {formatRubles(summary.outstanding)}</p>
                            </div>
                            {summary.overdue > 0 ? (
                                <p className={css.due}>Из них просрочено {formatRubles(summary.overdue)}</p>
                            ) : null}
                        </section>

                        <section className={css.card} aria-label="Платежи">
                            <h2>Платежи</h2>
                            <p className={ui.lead}>
                                За {formatRentMonthTitle(viewedMonth).toLowerCase()}.
                                Если у человека из списка есть открытый долг за этот месяц,
                                платёж закроет его. Иначе сумма просто входит в приход месяца.
                            </p>
                            {monthPayments.length === 0 ? (
                                <p className={ui.lead}>За этот месяц платежей нет.</p>
                            ) : (
                                <ul className={css.payments}>
                                    {monthPayments.map((payment) => (
                                        <li key={`${payment.source}-${payment.id}`} className={css.payment}>
                                            <div>
                                                <p className={css.totals}>{formatRubles(payment.amountRubles)}</p>
                                                <p className={css.logMeta}>
                                                    {payment.payerName}
                                                    {' · '}
                                                    {formatPaidOn(payment.paidOn)}
                                                    {' · '}
                                                    {formatRentMonthTitle(payment.month)}
                                                </p>
                                                {payment.note ? <p className={css.logMeta}>{payment.note}</p> : null}
                                            </div>
                                            <button
                                                type="button"
                                                className={ui.secondary}
                                                disabled={busy}
                                                aria-label={`Удалить платёж ${formatRubles(payment.amountRubles)}, ${payment.payerName}`}
                                                onClick={() => askDeletePayment(payment)}
                                            >
                                                Удалить
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            <form
                                className={ui.stack}
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void submitMovement();
                                }}
                            >
                                <label className={ui.label}>
                                    Кто заплатил
                                    <select
                                        className={ui.field}
                                        aria-label="Кто заплатил"
                                        value={payerChoice}
                                        onChange={(event) => setPayerChoice(event.target.value)}
                                    >
                                        <option value="">Выберите человека</option>
                                        {payers.map((person) => (
                                            <option key={person._id} value={person._id}>
                                                {rentDisplayName(person)}
                                            </option>
                                        ))}
                                        <option value="other">Нет в списке</option>
                                    </select>
                                </label>
                                {payerChoice === 'other' ? (
                                    <label className={ui.label}>
                                        Имя
                                        <input
                                            className={ui.field}
                                            aria-label="Имя"
                                            autoComplete="off"
                                            maxLength={200}
                                            value={payerName}
                                            onChange={(event) => setPayerName(event.target.value)}
                                        />
                                    </label>
                                ) : null}
                                <label className={ui.label}>
                                    Сумма, ₽
                                    <input
                                        className={ui.field}
                                        inputMode="numeric"
                                        autoComplete="off"
                                        aria-label="Сумма платежа, рубли"
                                        value={paymentAmount}
                                        onChange={(event) => setPaymentAmount(event.target.value)}
                                    />
                                </label>
                                <label className={ui.label}>
                                    Дата платежа
                                    <input
                                        className={ui.field}
                                        type="date"
                                        aria-label="Дата платежа"
                                        value={paymentDate}
                                        onChange={(event) => setPaymentDate(event.target.value)}
                                    />
                                </label>
                                <label className={ui.label}>
                                    Заметка
                                    <input
                                        className={ui.field}
                                        aria-label="Заметка"
                                        autoComplete="off"
                                        maxLength={500}
                                        value={paymentNote}
                                        onChange={(event) => setPaymentNote(event.target.value)}
                                    />
                                </label>
                                <p className={css.due}>Пустая дата — сегодня. Сумму подставлять не нужно.</p>
                                <div className={ui.actions}>
                                    <button type="submit" className={ui.primary} disabled={busy}>
                                        Записать платёж
                                    </button>
                                </div>
                            </form>
                        </section>

                        <section className={css.card}>
                            <h2>Доля каждого</h2>
                            <p className={ui.lead}>
                                Одинаковая сумма с каждого человека в списке.
                                Начисления {formatRentMonthFrom(ledger.ledgerStart)}. Более ранние месяцы не создаются.
                                Значение по умолчанию не подставляем.
                            </p>
                            {ledger.rate ? (
                                <p className={css.totals}>
                                    Сейчас {formatRubles(ledger.rate.amountRubles)} с человека, {formatRentMonthFrom(ledger.rate.effectiveMonth)}
                                </p>
                            ) : (
                                <p className={ui.lead}>Сумма ещё не задана. Пока её нет, начислений нет.</p>
                            )}
                            {ledger.rates.length > 0 ? (
                                <ul className={css.rates}>
                                    {ledger.rates.map((rate) => (
                                        <li key={rate.effectiveMonth}>
                                            {formatRentMonthFrom(rate.effectiveMonth)} — {formatRubles(rate.amountRubles)}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                            <form
                                className={ui.stack}
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void saveRate();
                                }}
                            >
                                <label className={ui.label}>
                                    Новая сумма, ₽
                                    <input
                                        className={ui.field}
                                        inputMode="numeric"
                                        autoComplete="off"
                                        value={amount}
                                        onChange={(event) => setAmount(event.target.value)}
                                        aria-label="Сумма в месяц, рубли"
                                    />
                                </label>
                                {ledger.rate ? (
                                    <fieldset className={css.choice}>
                                        <label>
                                            <input
                                                type="radio"
                                                name="rent-when"
                                                checked={when === 'current'}
                                                onChange={() => setWhen('current')}
                                            />
                                            С этого месяца
                                        </label>
                                        <label>
                                            <input
                                                type="radio"
                                                name="rent-when"
                                                checked={when === 'next'}
                                                onChange={() => setWhen('next')}
                                            />
                                            Со следующего месяца
                                        </label>
                                    </fieldset>
                                ) : null}
                                <div className={ui.actions}>
                                    <button type="submit" className={ui.primary} disabled={busy}>
                                        Сохранить
                                    </button>
                                </div>
                            </form>
                        </section>

                        <section className={css.card} aria-label="Аренда студии целиком">
                            <h2>Аренда студии целиком</h2>
                            <p className={ui.lead}>
                                Сумма, которую взносы должны закрыть. Она может отличаться от доли каждого.
                                Значение по умолчанию не подставляем. Прошлый месяц хранит свою цель.
                            </p>
                            {ledger.target ? (
                                <p className={css.totals}>
                                    Сейчас {formatRubles(ledger.target.amountRubles)}, {formatRentMonthFrom(ledger.target.effectiveMonth)}
                                </p>
                            ) : (
                                <p className={ui.lead}>Цель ещё не задана.</p>
                            )}
                            {ledger.targets.length > 0 ? (
                                <ul className={css.rates}>
                                    {ledger.targets.map((target) => (
                                        <li key={target.effectiveMonth}>
                                            {formatRentMonthFrom(target.effectiveMonth)} — {formatRubles(target.amountRubles)}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                            <form
                                className={ui.stack}
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    void saveTarget();
                                }}
                            >
                                <label className={ui.label}>
                                    Цель, ₽
                                    <input
                                        className={ui.field}
                                        inputMode="numeric"
                                        autoComplete="off"
                                        value={targetAmount}
                                        onChange={(event) => setTargetAmount(event.target.value)}
                                        aria-label="Цель аренды студии, рубли"
                                    />
                                </label>
                                {ledger.target ? (
                                    <fieldset className={css.choice}>
                                        <label>
                                            <input
                                                type="radio"
                                                name="rent-target-when"
                                                checked={targetWhen === 'current'}
                                                onChange={() => setTargetWhen('current')}
                                            />
                                            С этого месяца
                                        </label>
                                        <label>
                                            <input
                                                type="radio"
                                                name="rent-target-when"
                                                checked={targetWhen === 'next'}
                                                onChange={() => setTargetWhen('next')}
                                            />
                                            Со следующего месяца
                                        </label>
                                    </fieldset>
                                ) : null}
                                <div className={ui.actions}>
                                    <button type="submit" className={ui.primary} disabled={busy}>
                                        Сохранить цель
                                    </button>
                                </div>
                            </form>
                        </section>

                        <section className={css.card} aria-label="Кто делит долю">
                            <h2>Кто делит долю</h2>
                            <p className={ui.lead}>
                                Одинаковая сумма с каждого в этом списке.
                                Остальные пользуются студией и долю не получают.
                                Их перевод записывается в платежах выше и начислением не становится.
                                Новый человек получает текущий месяц, если его не списать.
                            </p>
                            {!ledger.rate ? (
                                <p className={ui.lead}>Сначала сохраните сумму.</p>
                            ) : (
                                <form
                                    className={ui.stack}
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        void addPerson();
                                    }}
                                >
                                    <label className={ui.label}>
                                        Добавить
                                        <select
                                            className={ui.field}
                                            aria-label="Кого добавить"
                                            value={candidateId}
                                            onChange={(event) => setCandidateId(event.target.value)}
                                        >
                                            <option value="">Выберите человека</option>
                                            {candidates.map((person) => (
                                                <option key={person._id} value={person._id}>
                                                    {rentDisplayName(person)}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    <label className={css.check}>
                                        <input
                                            type="checkbox"
                                            checked={waiveOnAdd}
                                            onChange={(event) => setWaiveOnAdd(event.target.checked)}
                                        />
                                        Списать текущий месяц
                                    </label>
                                    <div className={ui.actions}>
                                        <button type="submit" className={ui.primary} disabled={busy || !candidateId}>
                                            Добавить
                                        </button>
                                    </div>
                                </form>
                            )}
                        </section>

                        {ledger.contributors.length === 0 ? (
                            <p className={ui.lead}>В списке пока никого. Доля никому не начисляется.</p>
                        ) : (
                            <div className={css.roster}>
                            {ledger.contributors.map((person) => (
                            <article key={person.userId} className={css.person} aria-label={person.displayName}>
                                <div className={css.personHead}>
                                    <div>
                                        <h3>{person.displayName}</h3>
                                        {person.username ? <p className={css.handle}>@{person.username}</p> : null}
                                        {!person.active ? <p className={css.handle}>Больше не платит</p> : null}
                                        {person.deleted ? <p className={css.handle}>Пользователь удалён</p> : null}
                                    </div>
                                    <p className={css.figures}>остаток {formatRubles(person.outstanding)}</p>
                                </div>
                                {person.active ? (
                                    <div className={ui.actions}>
                                        <button
                                            type="button"
                                            className={ui.secondary}
                                            disabled={busy}
                                            onClick={() => setDialog({
                                                kind: 'remove',
                                                userId: person.userId,
                                                name: person.displayName,
                                            })}
                                        >
                                            Убрать из списка
                                        </button>
                                    </div>
                                ) : null}
                                {person.months.map((month) => (
                                    <div key={month.month} className={css.month}>
                                        <div className={css.monthHead}>
                                            <h4 className={css.monthTitle}>{formatRentMonthTitle(month.month)}</h4>
                                            <span className={statusChipClass(month)}>
                                                {rentStatusText(month.status, month.overdue)}
                                            </span>
                                        </div>
                                        <p className={css.figures}>
                                            {formatRubles(month.amountDue)}
                                            {' · принято '}
                                            {formatRubles(month.paid)}
                                            {' · остаток '}
                                            {formatRubles(month.outstanding)}
                                        </p>
                                        <p className={css.due}>{formatRentDueLabel(month.month)}</p>
                                        {month.payments.length > 0 ? (
                                            <ul className={css.payments}>
                                                {month.payments.map((payment) => (
                                                    <li key={payment.id} className={css.payment}>
                                                        <span>
                                                            {formatRubles(payment.amountRubles)}
                                                            {' · '}
                                                            {formatPaidOn(payment.recordedAt)}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className={ui.secondary}
                                                            disabled={busy}
                                                            aria-label={`Удалить платёж ${formatRubles(payment.amountRubles)}`}
                                                            onClick={() => setDialog({
                                                                kind: 'deletePayment',
                                                                source: 'charge',
                                                                userId: person.userId,
                                                                month: month.month,
                                                                paymentId: payment.id,
                                                                amount: payment.amountRubles,
                                                                name: person.displayName,
                                                            })}
                                                        >
                                                            Удалить платёж
                                                        </button>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : null}
                                        <div className={ui.actions}>
                                            {month.outstanding > 0 ? (
                                                <>
                                                    <button
                                                        type="button"
                                                        className={ui.primary}
                                                        disabled={busy}
                                                        onClick={() => void markPaid(person, month)}
                                                    >
                                                        Оплачено
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={ui.secondary}
                                                        disabled={busy}
                                                        onClick={() => {
                                                            setPartialAmount('');
                                                            setDialog({
                                                                kind: 'partial',
                                                                userId: person.userId,
                                                                month: month.month,
                                                                outstanding: month.outstanding,
                                                                name: person.displayName,
                                                            });
                                                        }}
                                                    >
                                                        Частично
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={ui.secondary}
                                                        disabled={busy}
                                                        onClick={() => setDialog({
                                                            kind: 'waive',
                                                            userId: person.userId,
                                                            month: month.month,
                                                            name: person.displayName,
                                                            title: formatRentMonthTitle(month.month),
                                                        })}
                                                    >
                                                        Списать
                                                    </button>
                                                </>
                                            ) : null}
                                            <button
                                                type="button"
                                                className={ui.danger}
                                                disabled={busy}
                                                aria-label={`Удалить ${formatRentMonthTitle(month.month)}, ${person.displayName}`}
                                                onClick={() => setDialog({
                                                    kind: 'deleteMonth',
                                                    userId: person.userId,
                                                    month: month.month,
                                                    name: person.displayName,
                                                    title: formatRentMonthTitle(month.month),
                                                })}
                                            >
                                                Удалить месяц
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </article>
                            ))}
                            </div>
                        )}

                        <section className={css.card} aria-label="Очистить журнал">
                            <h2>Очистить журнал</h2>
                            <p className={ui.lead}>
                                Удаляет начисления, все платежи — и от тех, кого нет в списке, —
                                списания и список платящих.
                                Доля каждого и цель аренды студии остаются.
                            </p>
                            <div className={ui.actions}>
                                <button
                                    type="button"
                                    className={ui.danger}
                                    disabled={busy}
                                    onClick={() => setDialog({ kind: 'reset' })}
                                >
                                    Очистить журнал
                                </button>
                            </div>
                        </section>
                    </>
                ) : null}
            </div>

            <ModalPopup
                isOpen={dialog?.kind === 'partial'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'partial' ? `Платёж от ${dialog.name}` : undefined}
            >
                {dialog?.kind === 'partial' ? (
                    <form
                        className={ui.stack}
                        onSubmit={(event) => {
                            event.preventDefault();
                            void submitPartial();
                        }}
                    >
                        <p className={ui.lead}>Не больше {formatRubles(dialog.outstanding)}.</p>
                        <label className={ui.label}>
                            Сколько приняли, ₽
                            <input
                                className={ui.field}
                                inputMode="numeric"
                                autoComplete="off"
                                value={partialAmount}
                                onChange={(event) => setPartialAmount(event.target.value)}
                            />
                        </label>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="submit" className={ui.primary} disabled={busy}>
                                Записать
                            </button>
                        </div>
                    </form>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'waive'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'waive' ? `Списать ${dialog.title}?` : undefined}
            >
                {dialog?.kind === 'waive' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            Остаток {dialog.name} больше не числится. Уже принятые деньги остаются в истории.
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.primary} disabled={busy} onClick={() => void submitWaive()}>
                                Списать месяц
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'remove'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'remove' ? `Убрать ${dialog.name} из аренды?` : undefined}
            >
                {dialog?.kind === 'remove' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            Новые месяцы не начисляются.
                            «Оставить историю» сохраняет уже открытые месяцы.
                            «Стереть историю» удаляет начисления, платежи и списания, и они сами не возвращаются.
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.secondary} disabled={busy} onClick={() => void submitRemove(false)}>
                                Оставить историю
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitRemove(true)}>
                                Стереть историю
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'deletePayment'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'deletePayment' ? `Удалить платёж ${formatRubles(dialog.amount)}?` : undefined}
            >
                {dialog?.kind === 'deletePayment' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            {dialog.source === 'income'
                                ? `Платёж ${dialog.name} будет удалён. В сумму месяца он больше не входит.`
                                : `Платёж ${dialog.name} будет удалён. Остаток и статус месяца пересчитаются.`}
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitDeletePayment()}>
                                Удалить платёж
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'deleteMonth'}
                onClose={() => setDialog(null)}
                title={dialog?.kind === 'deleteMonth' ? `Удалить ${dialog.title}?` : undefined}
            >
                {dialog?.kind === 'deleteMonth' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            {dialog.title} {dialog.name} исчезнет вместе с платежами и списанием.
                            Этот месяц сам снова не откроется, даже если человек остаётся в списке.
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitDeleteMonth()}>
                                Да, удалить
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={dialog?.kind === 'reset'}
                onClose={() => setDialog(null)}
                title="Очистить журнал?"
            >
                {dialog?.kind === 'reset' ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>
                            Начисления, все платежи, списания и список платящих будут удалены.
                            Доля каждого и цель аренды студии останутся. Вернуть удалённое нельзя.
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitReset()}>
                                Да, очистить
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>
        </div>
    );
};
