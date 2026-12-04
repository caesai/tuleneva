/**
 * @file Общая аренда студии: ставка, список платящих и отметки оплаты.
 * Часы репетиций на сумму не влияют. Онлайн-оплаты нет.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import { APIGetUsers } from '@/api/user.api.ts';
import {
    APIAddRentContributor,
    APIGetRentAdmin,
    APIRecordRentPayment,
    APIRemoveRentContributor,
    APISetRentRate,
    APIWaiveRentMonth,
    readRentError,
} from '@/api/rent.api.ts';
import { retryOnceIfUnauthorized } from '@/api/retryUnauthorized.ts';
import type { IUser } from '@/types/user.types.ts';
import ui from '@/theme/ui.module.css';
import css from './AdminRentPage.module.css';
import {
    RENT_MAX_RUBLES,
    formatRentDueLabel,
    formatRentMonthFrom,
    formatRentMonthTitle,
    formatRubles,
    rentDisplayName,
    rentStatusText,
    type RentAdminResponse,
    type RentContributorView,
    type RentMonthView,
    type SetRentRateResult,
} from '../../../shared/rentLedger.ts';

/** Диалог поверх журнала. */
type RentDialog =
    | { kind: 'partial'; userId: string; month: string; outstanding: number; name: string }
    | { kind: 'waive'; userId: string; month: string; name: string; title: string }
    | { kind: 'remove'; userId: string; name: string }
    | null;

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
    const [candidateId, setCandidateId] = useState('');
    const [waiveOnAdd, setWaiveOnAdd] = useState(false);
    const [busy, setBusy] = useState(false);
    const [dialog, setDialog] = useState<RentDialog>(null);
    const [partialAmount, setPartialAmount] = useState('');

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

    const submitRemove = async () => {
        if (!dialog || dialog.kind !== 'remove') {
            return;
        }
        const body = await apply(
            () => APIRemoveRentContributor(dialog.userId),
            'Не удалось убрать человека',
        ) as RentAdminResponse | null;
        if (!body) {
            return;
        }
        setLedger(body);
        setDialog(null);
        setNotice('Новые месяцы этому человеку не откроются. Уже открытый месяц на месте.');
    };

    const activeIds = new Set(
        (ledger?.contributors ?? []).filter((person) => person.active).map((person) => person.userId),
    );
    const candidates = users.filter((person) => person._id && !activeIds.has(person._id));
    const outstanding = (ledger?.contributors ?? []).reduce((sum, person) => sum + person.outstanding, 0);
    const received = (ledger?.contributors ?? []).reduce(
        (sum, person) => sum + person.months.reduce((inner, month) => inner + month.paid, 0),
        0,
    );

    return (
        <div className={css.page}>
            <AppHeader title="Аренда" backTo="/admin" backLabel="К пользователям" />
            <div className={css.shell}>
                <p className={ui.lead}>
                    Общая сумма за студию. Платят только те, кого вы добавите.
                    Часы репетиций на сумму не влияют. Оплата здесь только отмечается.
                </p>
                {error ? <p className={ui.error} role="alert">{error}</p> : null}
                {notice ? <p className={ui.lead}>{notice}</p> : null}
                {loading && !ledger ? <p className={ui.lead}>Загрузка…</p> : null}
                {ledger ? (
                    <>
                        <section className={css.card}>
                            <h2>Сумма в месяц</h2>
                            <p className={ui.lead}>
                                Начисления {formatRentMonthFrom(ledger.ledgerStart)}. Более ранние месяцы не создаются.
                                Сумму по умолчанию не подставляем.
                            </p>
                            {ledger.rate ? (
                                <p className={css.totals}>
                                    Сейчас {formatRubles(ledger.rate.amountRubles)} в месяц, {formatRentMonthFrom(ledger.rate.effectiveMonth)}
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

                        <section className={css.card}>
                            <h2>Кто платит</h2>
                            <p className={ui.lead}>
                                Остальные пользуются студией и аренду не платят.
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

                        <p className={css.totals}>
                            Осталось получить {formatRubles(outstanding)} · принято {formatRubles(received)}
                        </p>

                        {ledger.contributors.length === 0 ? (
                            <p className={ui.lead}>Пока никого. Остальные пользуются студией и аренду не платят.</p>
                        ) : ledger.contributors.map((person) => (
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
                                        {month.outstanding > 0 ? (
                                            <div className={ui.actions}>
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
                                            </div>
                                        ) : null}
                                    </div>
                                ))}
                            </article>
                        ))}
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
                            Новые месяцы не начисляются. Уже открытый месяц остаётся, его можно списать.
                        </p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDialog(null)}>
                                Отмена
                            </button>
                            <button type="button" className={ui.danger} disabled={busy} onClick={() => void submitRemove()}>
                                Убрать
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>
        </div>
    );
};
