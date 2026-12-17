/**
 * @file Главная админки: плитки разделов, которые уже есть.
 * Закрытый день живёт в расписании, отдельного экрана у него нет.
 * «Сообщения» видит только super_admin.
 */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { CalendarIcon, ChartIcon, MailIcon, MusicNoteIcon, PeopleIcon, RentIcon } from '@/components/Icons/Icons.tsx';
import { APIListContactMessages, readContactList } from '@/api/contact.api.ts';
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
    /** Число непрочитанных, если оно есть */
    unreadCount?: number;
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
    },
    {
        to: '/admin/stats',
        title: 'Статистика',
        description: 'Прослушивания, скачивания и источники',
        Icon: ChartIcon,
    },
];

/**
 * Навигация по админке. Разделы открыты admin и super_admin.
 * Письма с главной — только super_admin, с числом непрочитанных.
 * @returns Страница /admin
 */
export const AdminHomePage: React.FC = () => {
    const { capabilities } = useAuth();
    const [unreadCount, setUnreadCount] = useState(0);

    useEffect(() => {
        if (!capabilities.isSuperAdmin) {
            return undefined;
        }
        let cancelled = false;
        /**
         * Считает непрочитанные. Сбой не прячет плитку.
         */
        const loadUnread = async () => {
            try {
                const response = await APIListContactMessages();
                if (!response.ok || cancelled) {
                    return;
                }
                const data = await readContactList(response);
                if (!cancelled) {
                    setUnreadCount(data.unreadCount);
                }
            } catch (err) {
                console.error(err);
            }
        };
        void loadUnread();
        return () => {
            cancelled = true;
        };
    }, [capabilities.isSuperAdmin]);

    const cards: AdminNavCard[] = capabilities.isSuperAdmin
        ? [
            ...CARDS,
            {
                to: '/admin/messages',
                title: 'Сообщения',
                description: 'Письма с главной страницы',
                Icon: MailIcon,
                unreadCount,
            },
        ]
        : CARDS;

    return (
        <div className={css.page}>
            <AppHeader title="Админ-панель" backTo="/app" backLabel="К расписанию" />
            <div className={css.shell}>
                <nav className={css.cards} aria-label="Разделы студии">
                    {cards.map((card) => (
                        <Link key={card.to} className={css.card} to={card.to}>
                            <card.Icon className={css.icon} />
                            <span className={css.copy}>
                                <span className={css.titleRow}>
                                    <span className={css.title}>{card.title}</span>
                                    {card.unreadCount && card.unreadCount > 0 ? (
                                        <span className={css.badge}>{card.unreadCount}</span>
                                    ) : null}
                                </span>
                                <span className={css.description}>{card.description}</span>
                            </span>
                        </Link>
                    ))}
                </nav>
            </div>
        </div>
    );
};
