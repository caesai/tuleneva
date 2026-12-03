/**
 * @file Статус закрытого дня на экране расписания.
 * Кнопки закрытия и открытия — в шапке, не в этой плашке.
 */
import React from 'react';
import css from '@/components/ClosedDayNotice/ClosedDayNotice.module.css';

/**
 * Свойства плашки закрытого дня.
 */
export interface ClosedDayNoticeProps {
    /** День закрыт для новых броней. */
    isClosed: boolean;
    /** Короткий комментарий. Пустая строка не показывается. */
    note: string;
}

/**
 * Сообщение «студия закрыта» для всех, кто видит расписание.
 * Без кнопок: закрыть и открыть день можно только из шапки.
 * @param props Состояние выбранного дня
 * @returns Плашка или null, если день открыт
 */
export const ClosedDayNotice: React.FC<ClosedDayNoticeProps> = ({
    isClosed,
    note,
}) => {
    if (!isClosed) {
        return null;
    }

    return (
        <section className={css.banner} role="status" aria-label="Студия закрыта">
            <p className={css.title}>
                <span aria-hidden="true">🔒 </span>
                Студия закрыта
            </p>
            <p className={css.text}>
                Новые брони не принимаются. Уже стоящие брони сохраняются.
            </p>
            {note ? <p className={css.note}>{note}</p> : null}
        </section>
    );
};
