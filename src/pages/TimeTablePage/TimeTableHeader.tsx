/**
 * @file Шапка расписания: аренда, почта, замок дня и вход в админку.
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { MailIcon } from '@/components/Icons/Icons.tsx';
import { ScheduleDayLock } from '@/components/ScheduleDayLock/ScheduleDayLock.tsx';
import { AdminEntryButton } from '@/pages/TimeTablePage/AdminEntryButton.tsx';
import { RentEntryButton } from '@/pages/TimeTablePage/RentEntryButton.tsx';
import css from '@/pages/TimeTablePage/TimeTable.module.css';

/**
 * Свойства шапки расписания.
 */
export interface TimeTableHeaderProps {
    /** admin или super_admin */
    isAdmin: boolean;
    /** Показать кнопку привязки почты */
    showEmailLink: boolean;
    /** Открыть окно привязки почты */
    onOpenEmailLink: () => void;
    /** Выбранный день закрыт */
    dayClosed: boolean;
    /** День раньше сегодняшнего по Москве */
    isPast: boolean;
    /** Слоты выбранного дня уже известны */
    isDayKnown: boolean;
    /** Диалог закрытия или открытия открыт */
    dialogOpen: boolean;
    /** Запрос закрытия или открытия ещё идёт */
    pending: boolean;
    /** Открыть диалог замка */
    onOpenDayLock: () => void;
}

/**
 * Шапка /app с действиями справа.
 * Аренда сама решает, показывать ли иконку. Точка непрочитанных — у кнопки админки.
 * @param props Роль, почта и состояние замка дня
 * @returns Шапка расписания
 */
export const TimeTableHeader: React.FC<TimeTableHeaderProps> = ({
    isAdmin,
    showEmailLink,
    onOpenEmailLink,
    dayClosed,
    isPast,
    isDayKnown,
    dialogOpen,
    pending,
    onOpenDayLock,
}) => {
    const navigate = useNavigate();

    return (
        <div className={css.headerSlot}>
            <AppHeader title="Расписание">
                <RentEntryButton />
                {showEmailLink && (
                    <button
                        type="button"
                        className={css.headerButton}
                        onClick={onOpenEmailLink}
                        aria-label="Вход в браузере"
                        title="Вход в браузере"
                    >
                        <MailIcon className={css.headerIcon} />
                    </button>
                )}
                <ScheduleDayLock
                    isAdmin={isAdmin}
                    isClosed={dayClosed}
                    isPast={isPast}
                    isDayKnown={isDayKnown}
                    open={dialogOpen}
                    pending={pending}
                    onClick={onOpenDayLock}
                />
                {isAdmin && (
                    <AdminEntryButton onOpen={() => navigate('/admin')} />
                )}
            </AppHeader>
        </div>
    );
};
