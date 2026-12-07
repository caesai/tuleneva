/**
 * @file Главная админки: плитки разделов, которые уже есть.
 * Закрытый день живёт в расписании, отдельного экрана у него нет.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { useAuth } from '@/hooks/useAuth.ts';
import css from './AdminHomePage.module.css';

interface AdminNavCard {
    /** Адрес существующего экрана */
    to: string;
    /** Короткое имя раздела */
    title: string;
    /** Одна строка, зачем открывать */
    description: string;
    /** Обычный admin этот экран не открывает */
    superOnly?: boolean;
}

/** Разделы в том порядке, в каком их раньше находили из списка людей. */
const CARDS: AdminNavCard[] = [
    {
        to: '/admin/users',
        title: 'Участники',
        description: 'Роли, приглашения и кто в студии',
    },
    {
        to: '/admin/rent',
        title: 'Аренда',
        description: 'Взносы за студию и журнал платежей',
    },
    {
        to: '/admin/bookings',
        title: 'Брони',
        description: 'Часы и сессии в расписании',
    },
    {
        to: '/admin/music',
        title: 'Музыка',
        description: 'Записи, альбомы и плейлисты',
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
                            <span className={css.title}>{card.title}</span>
                            <span className={css.description}>{card.description}</span>
                        </Link>
                    ))}
                </nav>
            </div>
        </div>
    );
};
