/**
 * @file Подтверждение закрытия и открытия дня.
 * Сообщение в Telegram уходит только с кнопки «Закрыть и уведомить».
 */
import React, { useState } from 'react';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import css from '@/components/ClosedDayDialog/ClosedDayDialog.module.css';

/** Максимальная длина комментария к закрытию, как на сервере. */
const NOTE_MAX = 200;

/**
 * Свойства диалога закрытия и открытия дня.
 */
export interface ClosedDayDialogProps {
    /** Диалог открыт. */
    open: boolean;
    /** Выбранный день уже закрыт: показать открытие, а не закрытие. */
    isClosed: boolean;
    /** На выбранный день уже есть хотя бы одна бронь. */
    hasBookings: boolean;
    /** Запрос закрытия или открытия ещё идёт. */
    pending: boolean;
    /** Закрыть диалог без изменения дня. */
    onDismiss: () => void;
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
 * Открытый диалог. Монтируется заново при каждом открытии, поэтому комментарий не остаётся.
 * «Закрыть и уведомить» есть только если на день уже кто-то записан.
 * Открытие дня не предлагает отправку.
 * @param props Состояние дня. Компонент монтируется только когда диалог открыт
 * @returns Диалог
 */
const ClosedDayDialogOpen: React.FC<ClosedDayDialogProps> = ({
    isClosed,
    hasBookings,
    pending,
    onDismiss,
    onCloseDay,
    onReopen,
}) => {
    const [draft, setDraft] = useState('');

    if (isClosed) {
        return (
            <ModalPopup isOpen onClose={onDismiss} title="Открыть день">
                <div className={css.body} aria-busy={pending}>
                    <p className={css.text}>
                        День снова откроется для новых броней. Уже стоящие брони останутся.
                        Сообщения в Telegram не отправляются.
                    </p>
                    <div className={css.actions}>
                        <button
                            type="button"
                            className={css.primary}
                            disabled={pending}
                            onClick={onReopen}
                        >
                            Открыть день
                        </button>
                        <button
                            type="button"
                            className={css.quiet}
                            disabled={pending}
                            onClick={onDismiss}
                        >
                            Назад
                        </button>
                    </div>
                </div>
            </ModalPopup>
        );
    }

    return (
        <ModalPopup isOpen onClose={onDismiss} title="Закрыть день">
            <form
                className={css.body}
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
                        onClick={onDismiss}
                    >
                        Назад
                    </button>
                </div>
            </form>
        </ModalPopup>
    );
};

/**
 * Диалог закрытия или открытия выбранного дня.
 * Пока закрыт, в DOM ничего нет.
 * @param props Состояние выбранного дня и действия админа
 * @returns Диалог или null
 */
export const ClosedDayDialog: React.FC<ClosedDayDialogProps> = (props) => (
    props.open ? <ClosedDayDialogOpen {...props} /> : null
);
