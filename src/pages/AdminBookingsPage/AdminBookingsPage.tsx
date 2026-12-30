/**
 * @file Сводка броней за месяц. Только admin и super_admin.
 * Часы и сессии — компактные плитки со значками, типы слота — чипы и серая полоска.
 * Пояснения сверху нет. Цифры не связаны с взносом и не говорят, пришёл ли человек.
 */
import React, { useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { ClockIcon, SessionsIcon } from '@/components/Icons/Icons.tsx';
import { APIGetBookingStats } from '@/api/bookings.api.ts';
import { BookingsAdminSkeleton } from '@/components/Skeleton/layouts.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import { requestJson } from '@/api/requestJson.ts';
import { rehearsalTypeChipClass } from '@/theme/rehearsalChips.ts';
import type { TRehearsalType } from '@/types/timetable.types.ts';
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
 * Цвет чипа как у слота в расписании. Незнакомый тип остаётся серым.
 * @param type Значение из слота
 * @returns Классы чипа
 */
const typeChipClass = (type: string): string => {
    const known: Record<string, TRehearsalType | undefined> = {
        rehearsal: 'rehearsal',
        recording: 'recording',
        shooting: 'shooting',
    };
    const slot = known[type];
    if (slot) {
        return `${ui.chip} ${ui.chipStatic} ${rehearsalTypeChipClass(slot)}`;
    }
    return `${ui.chip} ${ui.chipStatic} ${css.chipMuted}`;
};

/**
 * Серая полоска часов по типам слота. Те же числа, что в чипах, без новой метрики.
 * @param rows Типы, в которых есть часы
 * @returns Полоска или null
 */
const TypeSplit: React.FC<{ rows: BookingTypeTotals[] }> = ({ rows }) => {
    const tones = [css.splitInk, css.splitMid, css.splitSoft];
    const parts = rows.filter((row) => row.hours > 0);
    if (parts.length === 0) {
        return null;
    }
    const label = parts
        .map((row) => `${row.label} ${formatBookedHours(row.hours)}`)
        .join(', ');
    return (
        <div className={css.split} role="img" aria-label={`Часы по типам: ${label}`}>
            {parts.map((row, index) => (
                <span
                    key={row.type}
                    className={tones[index % tones.length]}
                    style={{ flexGrow: row.hours }}
                />
            ))}
        </div>
    );
};

/**
 * Разбивка по типам слота теми же словами, что раньше в одной строке.
 * Каждый тип — отдельный чип цвета репетиции, записи или съёмки.
 * @param rows Типы, в которых есть часы
 * @returns Чипы или null, если разбивки нет
 */
const TypeChips: React.FC<{ rows: BookingTypeTotals[] }> = ({ rows }) => {
    if (rows.length === 0) {
        return null;
    }
    return (
        <div className={css.typeRow}>
            {rows.map((row) => (
                <span key={row.type} className={typeChipClass(row.type)}>
                    {`${row.label}: ${formatBookedHours(row.hours)} · ${formatBookedSessions(row.sessions)}`}
                </span>
            ))}
        </div>
    );
};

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
                const result = await requestJson<BookingMonthStats>(
                    () => APIGetBookingStats(cursor),
                    'Не удалось загрузить брони',
                    { retryUnauthorized: true },
                );
                if (cancelled) {
                    return;
                }
                if (!result.ok) {
                    if (result.cause !== undefined) {
                        console.error(result.cause);
                    }
                    setError(result.error);
                    return;
                }
                setStats(result.data);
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
            <AppHeader title="Брони" backTo="/admin" backLabel="К разделам" />
            <div className={css.shell}>
                {error ? <p className={ui.error} role="alert">{error}</p> : null}
                {loading && !stats ? (
                    <SkeletonSlot pending label="Загрузка броней" skeleton={<BookingsAdminSkeleton />} />
                ) : null}
                {stats ? (
                    <>
                        <section className={css.summary} aria-label="Итоги месяца">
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
                            <div className={css.stats}>
                                <p className={css.stat}>
                                    <ClockIcon className={css.statIcon} />
                                    <span className={css.statLabel}>Часы</span>
                                    <span className={css.statValue}>{formatBookedHours(stats.hours)}</span>
                                </p>
                                <p className={css.stat}>
                                    <SessionsIcon className={css.statIcon} />
                                    <span className={css.statLabel}>Сессии</span>
                                    <span className={css.statValue}>{formatBookedSessions(stats.sessions)}</span>
                                </p>
                            </div>
                            <TypeSplit rows={stats.byType} />
                            <TypeChips rows={stats.byType} />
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
                                        <TypeChips rows={member.byType} />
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
