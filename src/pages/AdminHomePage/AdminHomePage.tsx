/**
 * @file Главная админки: плитки разделов, которые уже есть.
 * Закрытый день живёт в расписании, отдельного экрана у него нет.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { CalendarIcon, ChartIcon, MusicNoteIcon, PeopleIcon, RentIcon } from '@/components/Icons/Icons.tsx';
import { useAuth } from '@/hooks/useAuth.ts';
import css from './AdminHomePage.module.css';

interface AdminNavCard {
    /** Адрес существующего экрана */
    to: string;
    /** Короткое имя раздела */
    title: string;
    /** Одна строка, зачем открывать */
    description: string;
    /** Линейный значок слева от названия */
    Icon: React.FC<{ className?: string }>;
    /** Обычный admin этот экран не открывает */
    superOnly?: boolean;
}

/** Разделы в том порядке, в каком их раньше находили из списка людей. */
const CARDS: AdminNavCard[] = [
    {
        to: '/admin/users',
        title: 'Участники',
        description: 'Роли, приглашения и кто в студии',
        Icon: PeopleIcon,
    },
    {
        to: '/admin/rent',
        title: 'Аренда',
        description: 'Взносы за студию и журнал платежей',
        Icon: RentIcon,
    },
    {
        to: '/admin/bookings',
        title: 'Брони',
        description: 'Часы и сессии в расписании',
        Icon: CalendarIcon,
    },
    {
        to: '/admin/music',
        title: 'Музыка',
        description: 'Записи, альбомы и плейлисты',
        Icon: MusicNoteIcon,
        superOnly: true,
    },
    {
        to: '/admin/stats',
        title: 'Статистика',
        description: 'Прослушивания, скачивания и источники',
        Icon: ChartIcon,
        superOnly: true,
    },
];

/**
 * Навигация по админке. Карточка есть только у экрана, который эта роль открывает.
 * @returns Страница /admin
 */
export const AdminHomePage: React.FC = () => {
    const { capabilities } = useAuth();
    const cards = CARDS.filter((card) => !card.superOnly || capabilities.isSuperAdmin);

    return (
        <div className={css.page}>
            <AppHeader title="Админ-панель" backTo="/app" backLabel="К расписанию" />
            <div className={css.shell}>
                <nav className={css.cards} aria-label="Разделы студии">
                    {cards.map((card) => (
                        <Link key={card.to} className={css.card} to={card.to}>
                            <card.Icon className={css.icon} />
                            <span className={css.copy}>
                                <span className={css.title}>{card.title}</span>
                                <span className={css.description}>{card.description}</span>
                            </span>
                        </Link>
                    ))}
                </nav>
            </div>
        </div>
    );
};
