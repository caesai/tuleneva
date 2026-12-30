/**
 * @file Компактный замок в шапке расписания, рядом с почтой и щитом админки.
 */
import React from 'react';
import { LockIcon } from '@/components/Icons/Icons.tsx';
import { canShowScheduleDayLock } from '@/components/ScheduleDayLock/canShowScheduleDayLock.ts';
import css from '@/components/ScheduleDayLock/ScheduleDayLock.module.css';

/**
 * Свойства замка выбранного дня.
 */
export interface ScheduleDayLockProps {
    /** admin или super_admin. */
    isAdmin: boolean;
    /** Выбранный день закрыт. */
    isClosed: boolean;
    /** День раньше сегодняшнего по Москве. */
    isPast: boolean;
    /** Слоты дня уже известны. */
    isDayKnown: boolean;
    /** Диалог подтверждения открыт. */
    open: boolean;
    /** Запрос закрытия или открытия ещё идёт. */
    pending: boolean;
    /** Открыть диалог закрытия или открытия. */
    onClick: () => void;
}

/**
 * Кнопка 44×44: закрыть открытый день или открыть закрытый.
 * Обычный участник и прошлый открытый день кнопку не получают.
 * @param props Правила видимости и состояние дня
 * @returns Кнопка или null
 */
export const ScheduleDayLock: React.FC<ScheduleDayLockProps> = ({
    isAdmin,
    isClosed,
    isPast,
    isDayKnown,
    open,
    pending,
    onClick,
}) => {
    if (!canShowScheduleDayLock(isAdmin, isClosed, isPast, isDayKnown)) {
        return null;
    }

    const label = isClosed ? 'Открыть день' : 'Закрыть день';
    return (
        <button
            type="button"
            className={isClosed ? `${css.button} ${css.buttonClosed}` : css.button}
            aria-label={label}
            aria-haspopup="dialog"
            aria-expanded={open}
            title={label}
            disabled={pending}
            onClick={onClick}
        >
            <LockIcon className={css.icon} />
        </button>
    );
};
