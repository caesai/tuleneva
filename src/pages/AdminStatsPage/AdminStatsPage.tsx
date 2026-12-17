/**
 * @file Статистика студии. Сейчас здесь музыка; брони остаются на /admin/bookings.
 * Страницу видит только супер-админ, как библиотеку музыки.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { useAuth } from '@/hooks/useAuth.ts';
import ui from '@/theme/ui.module.css';
import { MusicStatsSection } from './MusicStatsSection.tsx';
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
                    <p className={ui.lead}>Загрузка…</p>
                </div>
            </main>
        );
    }

    if (!capabilities.isSuperAdmin) {
        return (
            <main className={css.page}>
                <p>Статистику видит только супер-админ.</p>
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
