/**
 * @file Подтверждения журнала аренды: убрать человека, удалить платёж или цель, очистить журнал.
 */
import React from 'react';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import ui from '@/theme/ui.module.css';
import { formatRubles } from '../../../shared/rentLedger.ts';

/** Подтверждение поверх страницы. */
export type RentDialog =
    | { kind: 'remove'; userId: string; name: string }
    | {
        kind: 'deletePayment';
        source: 'charge' | 'income';
        userId: string | null;
        month: string;
        paymentId: string;
        amount: number;
        name: string;
    }
    | { kind: 'deleteGoal'; goalId: string; title: string }
    | { kind: 'reset' }
    | null;

/**
 * Окна подтверждения журнала. Пока идёт сохранение, кнопки действия недоступны.
 * @param props.dialog Открытое подтверждение
 * @param props.busy Идёт сохранение
 * @param props.onClose Закрыть без изменения
 * @param props.onConfirmRemove Убрать человека
 * @param props.onConfirmDeletePayment Удалить платёж
 * @param props.onConfirmDeleteGoal Удалить цель
 * @param props.onConfirmReset Очистить журнал
 * @returns Четыре диалога
 */
export const RentDialogs: React.FC<{
    dialog: RentDialog;
    busy: boolean;
    onClose: () => void;
    onConfirmRemove: () => void;
    onConfirmDeletePayment: () => void;
    onConfirmDeleteGoal: () => void;
    onConfirmReset: () => void;
}> = ({
    dialog,
    busy,
    onClose,
    onConfirmRemove,
    onConfirmDeletePayment,
    onConfirmDeleteGoal,
    onConfirmReset,
}) => (
    <>
        <ModalPopup
            isOpen={dialog?.kind === 'remove'}
            onClose={onClose}
            title={dialog?.kind === 'remove' ? `Убрать ${dialog.name} из списка?` : undefined}
        >
            {dialog?.kind === 'remove' ? (
                <div className={ui.stack}>
                    <p className={ui.lead}>Прежние платежи остаются в журнале.</p>
                    <div className={ui.actions}>
                        <button type="button" className={ui.secondary} onClick={onClose}>
                            Отмена
                        </button>
                        <button type="button" className={ui.primary} disabled={busy} onClick={onConfirmRemove}>
                            Убрать
                        </button>
                    </div>
                </div>
            ) : null}
        </ModalPopup>

        <ModalPopup
            isOpen={dialog?.kind === 'deletePayment'}
            onClose={onClose}
            title={dialog?.kind === 'deletePayment' ? `Удалить платёж ${formatRubles(dialog.amount)}?` : undefined}
        >
            {dialog?.kind === 'deletePayment' ? (
                <div className={ui.stack}>
                    <p className={ui.lead}>
                        Платёж {dialog.name} будет удалён и в сумму месяца больше не войдёт.
                    </p>
                    <div className={ui.actions}>
                        <button type="button" className={ui.secondary} onClick={onClose}>
                            Отмена
                        </button>
                        <button type="button" className={ui.danger} disabled={busy} onClick={onConfirmDeletePayment}>
                            Удалить платёж
                        </button>
                    </div>
                </div>
            ) : null}
        </ModalPopup>

        <ModalPopup
            isOpen={dialog?.kind === 'deleteGoal'}
            onClose={onClose}
            title={dialog?.kind === 'deleteGoal' ? `Удалить «${dialog.title}»?` : undefined}
        >
            {dialog?.kind === 'deleteGoal' ? (
                <div className={ui.stack}>
                    <p className={ui.lead}>Этот месяц её больше не покажет. Прошлые месяцы не меняются.</p>
                    <div className={ui.actions}>
                        <button type="button" className={ui.secondary} onClick={onClose}>
                            Отмена
                        </button>
                        <button type="button" className={ui.danger} disabled={busy} onClick={onConfirmDeleteGoal}>
                            Удалить цель
                        </button>
                    </div>
                </div>
            ) : null}
        </ModalPopup>

        <ModalPopup
            isOpen={dialog?.kind === 'reset'}
            onClose={onClose}
            title="Очистить журнал?"
        >
            {dialog?.kind === 'reset' ? (
                <div className={ui.stack}>
                    <p className={ui.lead}>
                        Платежи и список участников будут удалены. Цели останутся. Вернуть удалённое нельзя.
                    </p>
                    <div className={ui.actions}>
                        <button type="button" className={ui.secondary} onClick={onClose}>
                            Отмена
                        </button>
                        <button type="button" className={ui.danger} disabled={busy} onClick={onConfirmReset}>
                            Да, очистить
                        </button>
                    </div>
                </div>
            ) : null}
        </ModalPopup>
    </>
);
