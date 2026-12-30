/**
 * @file Нижняя кнопка брони или отмены на расписании.
 * Остаётся у нижнего края видимого экрана, пока выбраны часы.
 */
import React from 'react';
import css from '@/components/BookingActionBar/BookingActionBar.module.css';

/** Какая кнопка закреплена. null — выбора часов нет, полосы нет. */
export type BookingActionMode = 'book' | 'cancel' | null;

/**
 * Свойства нижней полосы.
 */
export interface BookingActionBarProps {
    /** Забронировать, отменить или ничего. */
    mode: BookingActionMode;
    /** Открыть подтверждение брони. */
    onBook: () => void;
    /** Снять выбранные свои часы. */
    onCancel: () => void;
}

/**
 * «Забронировать» или «Отменить» у нижнего края колонки расписания.
 * Часы листаются выше, кнопка не уезжает за экран.
 * @param props Режим и обработчики
 * @returns Полоса или null
 */
export const BookingActionBar: React.FC<BookingActionBarProps> = ({
    mode,
    onBook,
    onCancel,
}) => {
    if (!mode) {
        return null;
    }

    return (
        <div className={css.dock} data-booking-dock="">
            {mode === 'book' ? (
                <button type="button" className={css.confirm} onClick={onBook}>
                    Забронировать
                </button>
            ) : (
                <button type="button" className={css.cancel} onClick={onCancel}>
                    Отменить
                </button>
            )}
        </div>
    );
};
