/**
 * @file Статистика студии. Сейчас здесь музыка; брони остаются на /admin/bookings.
 * Страницу видит admin и super_admin, как библиотеку музыки.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { useAuth } from '@/hooks/useAuth.ts';
import { MusicStatsSection } from './MusicStatsSection.tsx';
import { StatsSkeleton } from '@/components/Skeleton/layouts.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import css from './AdminStatsPage.module.css';

/**
 * Сводка активности. Графики музыки подгружаются вместе с этим экраном.
 * @returns Страница /admin/stats
 */
export const AdminStatsPage: React.FC = () => {
    const { capabilities, isLoading, authStatus } = useAuth();

    if (isLoading || authStatus === 'loading') {
        return (
            <main className={css.page}>
                <AppHeader title="Статистика" backTo="/admin" backLabel="К разделам" />
                <div className={css.shell}>
                    <SkeletonSlot pending label="Загрузка статистики" skeleton={<StatsSkeleton />} />
                </div>
            </main>
        );
    }

    if (!capabilities.isAdmin) {
        return (
            <main className={css.page}>
                <p>Статистику видит только администратор.</p>
                <Link to="/admin">К разделам</Link>
            </main>
        );
    }

    return (
        <main className={css.page}>
            <AppHeader title="Статистика" backTo="/admin" backLabel="К разделам" />
            <div className={css.shell}>
                <MusicStatsSection />
            </div>
        </main>
    );
};
