/**
 * @file Сводка броней за месяц. Только admin и super_admin.
 * Цифры не связаны с взносом и не говорят, пришёл ли человек.
 */
import React, { useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { APIGetBookingStats, readBookingStatsError } from '@/api/bookings.api.ts';
import { retryOnceIfUnauthorized } from '@/api/retryUnauthorized.ts';
import ui from '@/theme/ui.module.css';
import css from './AdminBookingsPage.module.css';
import {
    formatBookedHours,
    formatBookedSessions,
    formatBookingMonthTitle,
    shiftBookingMonth,
    type BookingMonthStats,
    type BookingTypeTotals,
} from '../../../shared/bookingStats.ts';

/**
 * Короткая строка разбивки по типам слота.
 * @param rows Типы, в которых есть часы
 * @returns Подписи через запятую
 */
const formatTypeLine = (rows: BookingTypeTotals[]): string => (
    rows
        .map((row) => `${row.label}: ${formatBookedHours(row.hours)} · ${formatBookedSessions(row.sessions)}`)
        .join(', ')
);

/**
 * Обзор броней выбранного месяца.
 * @returns Страница /admin/bookings
 */
export const AdminBookingsPage: React.FC = () => {
    const [cursor, setCursor] = useState<string | null>(null);
    const [stats, setStats] = useState<BookingMonthStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;

        /**
         * Загружает месяц. Пустой курсор — текущий месяц Москвы на сервере.
         */
        const load = async () => {
            setLoading(true);
            setError(null);
            try {
                const response = await retryOnceIfUnauthorized(() => APIGetBookingStats(cursor));
                if (cancelled) {
                    return;
                }
                if (!response.ok) {
                    setError(await readBookingStatsError(response));
                    return;
                }
                setStats(await response.json() as BookingMonthStats);
            } catch (err) {
                console.error(err);
                if (!cancelled) {
                    setError('Не удалось загрузить брони');
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        void load();
        return () => {
            cancelled = true;
        };
    }, [cursor]);

    const viewedMonth = stats?.month ?? '';
    const previousMonth = viewedMonth ? shiftBookingMonth(viewedMonth, -1) : null;
    const followingMonth = viewedMonth ? shiftBookingMonth(viewedMonth, 1) : null;

    return (
        <div className={css.page}>
            <AppHeader title="Брони" backTo="/admin" backLabel="К пользователям" />
            <div className={css.shell}>
                <p className={ui.lead}>
                    Часы и сессии, которые ещё стоят в расписании. Месяц — календарь Москвы.
                    Сессия — подряд идущие часы одного типа в один день. Отмена снимает слот,
                    и он сюда не входит. Это брони, не явка: по календарю не видно, состоялись
                    ли они. Взнос за аренду от этих цифр не меняется.
                </p>
                {error ? <p className={ui.error} role="alert">{error}</p> : null}
                {loading && !stats ? <p className={ui.lead}>Загрузка…</p> : null}
                {stats ? (
                    <>
                        <section className={css.card} aria-label="Итоги месяца">
                            <div className={css.monthNav}>
                                <button
                                    type="button"
                                    className={ui.secondary}
                                    aria-label="Предыдущий месяц"
                                    disabled={loading || !previousMonth}
                                    onClick={() => previousMonth && setCursor(previousMonth)}
                                >
                                    ‹
                                </button>
                                <h2 className={css.viewTitle}>{formatBookingMonthTitle(stats.month)}</h2>
                                <button
                                    type="button"
                                    className={ui.secondary}
                                    aria-label="Следующий месяц"
                                    disabled={loading || !followingMonth}
                                    onClick={() => followingMonth && setCursor(followingMonth)}
                                >
                                    ›
                                </button>
                            </div>
                            <p className={css.hero}>{formatBookedHours(stats.hours)}</p>
                            <p className={css.hero}>{formatBookedSessions(stats.sessions)}</p>
                            {stats.byType.length > 0 ? (
                                <p className={css.figures}>{formatTypeLine(stats.byType)}</p>
                            ) : null}
                        </section>
                        {stats.members.length === 0 ? (
                            <p className={ui.lead}>В этом месяце броней нет.</p>
                        ) : (
                            <ul className={css.people}>
                                {stats.members.map((member) => (
                                    <li key={member.userId} className={css.person} aria-label={member.displayName}>
                                        <h3>{member.displayName}</h3>
                                        {member.username ? (
                                            <p className={css.handle}>@{member.username}</p>
                                        ) : null}
                                        <p className={css.figures}>
                                            {formatBookedHours(member.hours)}
                                            {' · '}
                                            {formatBookedSessions(member.sessions)}
                                        </p>
                                        {member.byType.length > 0 ? (
                                            <p className={css.figures}>{formatTypeLine(member.byType)}</p>
                                        ) : null}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </>
                ) : null}
            </div>
        </div>
    );
};
