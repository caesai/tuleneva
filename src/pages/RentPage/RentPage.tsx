/**
 * @file Личная страница участника целей студии.
 * Чужих платежей и имён здесь нет. Отметить перевод отсюда нельзя.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { APIGetMyRent } from '@/api/rent.api.ts';
import { requestJson } from '@/api/requestJson.ts';
import { useAuth } from '@/hooks/useAuth.ts';
import ui from '@/theme/ui.module.css';
import css from './RentPage.module.css';
import {
    formatRentIncome,
    formatRentMonthTitle,
    formatRentShortfall,
    formatRubles,
    rentGoalKindText,
    type RentGoalProgress,
    type RentMeResponse,
} from '../../../shared/rentLedger.ts';

/**
 * Дата перевода по календарю Москвы.
 * @param iso Метка из журнала
 * @returns Короткая дата
 */
const formatPaidOn = (iso: string): string => (
    new Date(iso).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
);

/**
 * Полоска одной цели. Сумма — общая, без имён.
 * @param props.goal Прогресс месяца
 * @returns Карточка
 */
const GoalCard: React.FC<{ goal: RentGoalProgress }> = ({ goal }) => {
    const percent = Math.max(0, Math.min(100, (goal.coveredRubles / goal.amountRubles) * 100));
    const remain = goal.remainingRubles === 0
        ? 'закрыта'
        : `ещё ${formatRubles(goal.remainingRubles)}`;
    return (
        <article className={css.card} aria-label={goal.title}>
            <h2 className={css.month}>{goal.title}</h2>
            <p className={css.kind}>{rentGoalKindText(goal)}</p>
            <p className={css.amount}>
                {formatRubles(goal.coveredRubles)}
                {' из '}
                {formatRubles(goal.amountRubles)}
            </p>
            <div
                className={css.track}
                role="progressbar"
                aria-label={goal.title}
                aria-valuemin={0}
                aria-valuemax={goal.amountRubles}
                aria-valuenow={goal.coveredRubles}
                aria-valuetext={remain}
            >
                <div className={css.fill} style={{ width: `${percent}%` }} />
            </div>
            <p className={css.due}>{remain}</p>
        </article>
    );
};

/**
 * Личная страница в Mini App и в браузере.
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
            const result = await requestJson<RentMeResponse>(
                () => APIGetMyRent(),
                'Не удалось открыть аренду',
                { retryUnauthorized: true },
            );
            if (!result.ok) {
                if (result.cause !== undefined) {
                    console.error(result.cause);
                }
                setError(result.error);
                return;
            }
            setLedger(result.data);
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

    const summary = ledger?.summary ?? null;

    return (
        <div className={css.page}>
            <AppHeader title="Аренда" backTo="/app" backLabel="К расписанию" />
            <div className={css.shell}>
                {authStatus === 'loading' || loading ? <p className={ui.lead}>Загрузка…</p> : null}
                {error ? <p className={ui.error} role="alert">{error}</p> : null}
                {authStatus !== 'loading' && !isAuthenticated ? (
                    <p className={ui.lead}>Войдите, чтобы открыть страницу.</p>
                ) : null}
                {ledger && !ledger.contributor ? (
                    <p className={ui.lead}>
                        Вы не в списке участников. Студией можно пользоваться как обычно.
                    </p>
                ) : null}
                {ledger?.contributor ? (
                    <>
                        {ledger.active ? (
                            <p className={ui.lead}>Вы в списке участников.</p>
                        ) : (
                            <p className={ui.lead}>Вы больше не в списке участников.</p>
                        )}
                        {summary ? (
                            summary.goals.length === 0 ? (
                                <p className={ui.lead}>Целей на этот месяц нет.</p>
                            ) : (
                                <section aria-label={formatRentMonthTitle(summary.month)}>
                                    <h2 className={css.month}>{formatRentMonthTitle(summary.month)}</h2>
                                    <div className={css.goals}>
                                        {summary.goals.map((goal) => (
                                            <GoalCard key={goal.id} goal={goal} />
                                        ))}
                                    </div>
                                    <p className={css.income}>{formatRentIncome(summary.incomeRubles)}</p>
                                    <p className={css.due}>{formatRentShortfall(summary.stillNeededRubles)}</p>
                                </section>
                            )
                        ) : null}
                        {ledger.transfers.length > 0 ? (
                            <section>
                                <h2 className={css.historyTitle}>Ваши переводы</h2>
                                <ul className={css.history}>
                                    {ledger.transfers.map((transfer) => (
                                        <li key={transfer.id}>
                                            <p className={css.due}>
                                                {formatRentMonthTitle(transfer.month)}
                                                {' · '}
                                                {formatRubles(transfer.amountRubles)}
                                                {' · '}
                                                {formatPaidOn(transfer.paidOn)}
                                            </p>
                                        </li>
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
