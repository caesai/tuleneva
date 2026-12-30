/**
 * @file Доступ к календарю /app: сессия и стелс-режим с GET /api/config.
 */
import { useEffect, useState } from 'react';
import { canSeeStudioCalendar } from '@/auth/calendarAuth.ts';

/**
 * Результат проверки, можно ли рисовать расписание.
 */
export interface IStudioCalendarAccess {
    /** Сессия и флаг стелса уже известны */
    accessReady: boolean;
    /** Календарь можно показать этому человеку */
    showCalendar: boolean;
}

/**
 * Читает стелс-режим и решает, виден ли календарь.
 * Пока ответ не пришёл, страница показывает скелетон. Сбой запроса включает стелс.
 *
 * @param user Текущая сессия
 * @param authLoading Сессия ещё читается
 * @returns Готовность проверки и видимость календаря
 */
export const useStudioCalendarAccess = (
    user: { _id?: string } | null | undefined,
    authLoading: boolean,
): IStudioCalendarAccess => {
    const [stealthMode, setStealthMode] = useState<boolean | null>(null);

    useEffect(() => {
        let cancelled = false;
        fetch('/api/config')
            .then(async (response) => {
                if (!response.ok) {
                    throw new Error('config');
                }
                return response.json() as Promise<{ stealthMode?: boolean }>;
            })
            .then((data) => {
                if (!cancelled) {
                    setStealthMode(data.stealthMode !== false);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setStealthMode(true);
                }
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const accessReady = !authLoading && stealthMode !== null;
    const showCalendar = accessReady && canSeeStudioCalendar(Boolean(stealthMode), user);
    return { accessReady, showCalendar };
};
