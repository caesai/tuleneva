/**
 * @file Личный статус аренды. Участник видит только свои месяцы.
 * Отметить оплату отсюда нельзя.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { APIGetMyRent, readRentError } from '@/api/rent.api.ts';
import { retryOnceIfUnauthorized } from '@/api/retryUnauthorized.ts';
import { useAuth } from '@/hooks/useAuth.ts';
import ui from '@/theme/ui.module.css';
import css from './RentPage.module.css';
import {
    formatRentDueLabel,
    formatRentMonthTitle,
    formatRubles,
    rentStatusText,
    type RentMeResponse,
    type RentMonthView,
} from '../../../shared/rentLedger.ts';

/**
 * Дата платежа по календарю Москвы.
 * @param iso Метка из журнала
 * @returns Короткая дата
 */
const formatPaidOn = (iso: string): string => (
    new Date(iso).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
);

/**
 * Цвет чипа, тот же смысл, что в админке.
 * @param month Месяц
 * @returns Классы
 */
const statusChipClass = (month: RentMonthView): string => {
    if (month.status === 'paid') {
        return `${ui.chip} ${ui.chipStatic} ${ui.chipShooting}`;
    }
    if (month.status === 'waived') {
        return `${ui.chip} ${ui.chipStatic} ${css.muted}`;
    }
    if (month.overdue) {
        return `${ui.chip} ${ui.chipStatic} ${ui.chipRecording}`;
    }
    return `${ui.chip} ${ui.chipStatic} ${ui.chipRehearsal}`;
};

/**
 * Один месяц в истории.
 * @param props.month Месяц журнала
 * @returns Строка
 */
const MonthLine: React.FC<{ month: RentMonthView }> = ({ month }) => (
    <li>
        <div className={css.line}>
            <strong>{formatRentMonthTitle(month.month)}</strong>
            <span className={statusChipClass(month)}>{rentStatusText(month.status, month.overdue)}</span>
        </div>
        <p className={css.due}>
            {formatRubles(month.amountDue)}
            {' · принято '}
            {formatRubles(month.paid)}
            {month.outstanding > 0 ? ` · остаток ${formatRubles(month.outstanding)}` : ''}
        </p>
        <p className={css.due}>{formatRentDueLabel(month.month)}</p>
        {month.payments.map((payment) => (
            <p key={`${payment.recordedAt}-${payment.amountRubles}`} className={css.due}>
                {formatRubles(payment.amountRubles)} · {formatPaidOn(payment.recordedAt)}
            </p>
        ))}
    </li>
);

/**
 * Личная страница аренды в Mini App и в браузере.
 * @returns Страница /app/rent
 */
export const RentPage: React.FC = () => {
    const { authStatus, isAuthenticated } = useAuth();
    const [ledger, setLedger] = useState<RentMeResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const response = await retryOnceIfUnauthorized(() => APIGetMyRent());
            if (!response.ok) {
                setError(await readRentError(response, 'Не удалось открыть аренду'));
                return;
            }
            setLedger(await response.json() as RentMeResponse);
            setError(null);
        } catch (err) {
            console.error(err);
            setError('Не удалось открыть аренду');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!isAuthenticated) {
            setLedger(null);
            return;
        }
        void load();
    }, [isAuthenticated, load]);

    const current = ledger?.months.find((month) => month.month === ledger.currentMonth) ?? null;
    const history = ledger?.months.filter((month) => month !== current) ?? [];

    return (
        <div className={css.page}>
            <AppHeader title="Аренда" backTo="/app" backLabel="К расписанию" />
            <div className={css.shell}>
                {authStatus === 'loading' || loading ? <p className={ui.lead}>Загрузка…</p> : null}
                {error ? <p className={ui.error} role="alert">{error}</p> : null}
                {authStatus !== 'loading' && !isAuthenticated ? (
                    <p className={ui.lead}>Войдите, чтобы увидеть свою аренду.</p>
                ) : null}
                {ledger && !ledger.contributor ? (
                    <p className={ui.lead}>
                        Вы не участвуете в оплате аренды. Студией можно пользоваться как обычно.
                    </p>
                ) : null}
                {ledger?.contributor ? (
                    <>
                        <p className={ui.lead}>Сумму отмечает администратор студии.</p>
                        {!ledger.active ? (
                            <p className={ui.lead}>Новые месяцы вам не начисляются. Ниже уже открытые.</p>
                        ) : null}
                        {current ? (
                            <section className={css.card} aria-label={formatRentMonthTitle(current.month)}>
                                <h2 className={css.month}>{formatRentMonthTitle(current.month)}</h2>
                                <p className={css.amount}>{formatRubles(current.amountDue)}</p>
                                <p className={css.due}>{formatRentDueLabel(current.month)}</p>
                                <span className={statusChipClass(current)}>
                                    {rentStatusText(current.status, current.overdue)}
                                </span>
                                <p className={css.due}>
                                    Принято {formatRubles(current.paid)}
                                    {current.outstanding > 0 ? ` · остаток ${formatRubles(current.outstanding)}` : ''}
                                </p>
                            </section>
                        ) : (
                            <p className={ui.lead}>За этот месяц начисления нет.</p>
                        )}
                        {history.length > 0 ? (
                            <section>
                                <h2 className={css.historyTitle}>История</h2>
                                <ul className={css.history}>
                                    {history.map((month) => (
                                        <MonthLine key={month.month} month={month} />
                                    ))}
                                </ul>
                            </section>
                        ) : null}
                    </>
                ) : null}
            </div>
        </div>
    );
};
