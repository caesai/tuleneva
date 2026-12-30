/**
 * @file Кнопка входа в админку на /app.
 * Точка непрочитанных писем — только у super_admin и не задерживает расписание.
 */
import React, { useEffect, useState } from 'react';
import { ShieldIcon } from '@/components/Icons/Icons.tsx';
import { APIUnreadContactCount, readUnreadCount } from '@/api/contact.api.ts';
import { useAuth } from '@/hooks/useAuth.ts';
import css from './TimeTable.module.css';

interface AdminEntryButtonProps {
    /** Открывает /admin. Навигацию держит страница расписания. */
    onOpen: () => void;
}

/**
 * Щит в шапке расписания.
 * У super_admin, если есть непрочитанные письма с главной, на кнопке точка.
 * Обычный admin запрос не делает. Сбой запроса кнопку не прячет.
 * @param props Обработчик перехода
 * @returns Кнопка «Админ-панель»
 */
export const AdminEntryButton: React.FC<AdminEntryButtonProps> = ({ onOpen }) => {
    const { capabilities } = useAuth();
    const [hasUnread, setHasUnread] = useState(false);

    useEffect(() => {
        if (!capabilities.isSuperAdmin) {
            return undefined;
        }
        let cancelled = false;
        APIUnreadContactCount()
            .then(async (response) => {
                if (!response.ok || cancelled) {
                    return;
                }
                const data = await readUnreadCount(response);
                if (!cancelled) {
                    setHasUnread(data.unreadCount > 0);
                }
            })
            .catch(() => {
                // Расписание уже на экране. Точка просто не появляется.
            });
        return () => {
            cancelled = true;
        };
    }, [capabilities.isSuperAdmin]);

    const label = hasUnread
        ? 'Админ-панель, есть непрочитанные'
        : 'Админ-панель';

    return (
        <button
            type="button"
            className={css.headerButton}
            onClick={onOpen}
            aria-label={label}
            title={label}
        >
            <ShieldIcon className={css.headerIcon} />
            {hasUnread ? <span className={css.unreadDot} aria-hidden="true" /> : null}
        </button>
    );
};
