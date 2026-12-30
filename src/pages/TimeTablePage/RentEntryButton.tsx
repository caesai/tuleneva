/**
 * @file Кнопка входа в журнал аренды на /app.
 * Иконка появляется только у участника целей. Колонка расписания от этого не меняется.
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RentIcon } from '@/components/Icons/Icons.tsx';
import { APIGetMyRent } from '@/api/rent.api.ts';
import { useAuth } from '@/hooks/useAuth.ts';
import css from './TimeTable.module.css';

/**
 * Щит аренды в шапке расписания.
 * Запрос идёт только при живой сессии со списочным пользователем.
 * Отказ и сбой прячут кнопку, расписание остаётся на месте.
 * @returns Кнопка «Аренда» или null
 */
export const RentEntryButton: React.FC = () => {
    const navigate = useNavigate();
    const { user, isAuthenticated } = useAuth();
    const currentUserId = user?._id ? String(user._id) : '';
    const [showRentLink, setShowRentLink] = useState(false);

    useEffect(() => {
        if (!isAuthenticated || !currentUserId) {
            setShowRentLink(false);
            return;
        }
        let cancelled = false;
        APIGetMyRent()
            .then(async (response) => {
                if (!response.ok) {
                    return;
                }
                const data = await response.json() as { contributor?: boolean };
                if (!cancelled) {
                    setShowRentLink(data.contributor === true);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setShowRentLink(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [isAuthenticated, currentUserId]);

    if (!showRentLink) {
        return null;
    }

    return (
        <button
            type="button"
            className={css.headerButton}
            onClick={() => navigate('/app/rent')}
            aria-label="Аренда"
            title="Аренда"
        >
            <RentIcon className={css.headerIcon} />
        </button>
    );
};
