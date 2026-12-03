/**
 * @file Закрытый день на экране расписания.
 * Сообщение в Telegram уходит только с кнопки «Закрыть и уведомить».
 */
import React, { useState } from 'react';
import css from '@/components/ClosedDayNotice/ClosedDayNotice.module.css';

/** Максимальная длина комментария к закрытию, как на сервере. */
const NOTE_MAX = 200;

/**
 * Свойства плашки закрытого дня.
 */
export interface ClosedDayNoticeProps {
    /** День закрыт для новых броней. */
    isClosed: boolean;
    /** Короткий комментарий. Пустая строка не показывается. */
    note: string;
    /** admin или super_admin. */
    isAdmin: boolean;
    /** Можно закрыть: день не в прошлом и ещё открыт. */
    canClose: boolean;
    /** На выбранный день уже есть хотя бы одна бронь. */
    hasBookings: boolean;
    /** Запрос закрытия или открытия ещё идёт. */
    pending: boolean;
    /**
     * Закрыть день.
     * @param note Комментарий
     * @param notify true только с кнопки «Закрыть и уведомить»
     */
    onCloseDay: (note: string, notify: boolean) => void;
    /** Открыть день. Уведомление не отправляется. */
    onReopen: () => void;
}

/**
 * Плашка «студия закрыта» и подтверждение закрытия для администратора.
 * Обычный участник видит только состояние дня, без кнопок.
 * @param props Состояние выбранного дня
 * @returns Плашка, форма или null, если день открыт и закрывать его некому
 */
export const ClosedDayNotice: React.FC<ClosedDayNoticeProps> = ({
    isClosed,
    note,
    isAdmin,
    canClose,
    hasBookings,
    pending,
    onCloseDay,
    onReopen,
}) => {
    const [draft, setDraft] = useState('');
    const [confirming, setConfirming] = useState(false);

    if (isClosed) {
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
                {isAdmin ? (
                    <div className={css.actions}>
                        <button
                            type="button"
                            className={css.secondary}
                            disabled={pending}
                            onClick={onReopen}
                        >
                            Открыть день
                        </button>
                    </div>
                ) : null}
            </section>
        );
    }

    if (!isAdmin || !canClose) {
        return null;
    }

    if (!confirming) {
        return (
            <div className={css.adminRow}>
                <button
                    type="button"
                    className={css.secondary}
                    onClick={() => setConfirming(true)}
                >
                    Закрыть день
                </button>
            </div>
        );
    }

    return (
        <form
            className={css.form}
            aria-busy={pending}
            onSubmit={(event) => {
                event.preventDefault();
                onCloseDay(draft.trim(), false);
            }}
        >
            <p className={css.text}>
                День закроется целиком. Уже стоящие брони останутся.
                {hasBookings
                    ? ' Сообщение в Telegram уйдёт только записавшимся на этот день и только по кнопке «Закрыть и уведомить».'
                    : ' На этот день броней нет, уведомлять некого.'}
            </p>
            <label className={css.label}>
                Комментарий, если нужен
                <textarea
                    className={css.noteField}
                    maxLength={NOTE_MAX}
                    rows={2}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                />
            </label>
            <div className={css.actions}>
                <button type="submit" className={css.primary} disabled={pending}>
                    Закрыть без уведомления
                </button>
                {hasBookings ? (
                    <button
                        type="button"
                        className={css.secondary}
                        disabled={pending}
                        onClick={() => onCloseDay(draft.trim(), true)}
                    >
                        Закрыть и уведомить
                    </button>
                ) : null}
                <button
                    type="button"
                    className={css.quiet}
                    disabled={pending}
                    onClick={() => setConfirming(false)}
                >
                    Назад
                </button>
            </div>
        </form>
    );
};
