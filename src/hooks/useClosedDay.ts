/**
 * @file Закрытие и открытие выбранного дня расписания.
 * Диалог подтверждения, запрос и тосты живут здесь; страница только рисует замок и диалог.
 */
import { useState } from 'react';
import moment, { type Moment } from '@/lib/moment';
import { APICloseStudioDay, APIReopenStudioDay } from '@/api/timetable.api.ts';
import type { ToastType } from '@/components/Toast/Toast';
import {
    closeSuccessMessage,
    closedDayFailureMessage,
    reopenSuccessMessage,
} from '@/lib/closedDayCopy.ts';

/**
 * Вход хука закрытого дня.
 */
export interface IUseClosedDayOptions {
    /** Выбранный день календаря */
    selectedDate: Moment | null;
    /** Есть ли сеть */
    isOnline: boolean;
    /** Тост об успехе или ошибке */
    showToast: (message: string, type?: ToastType) => void;
    /** Перечитать слоты выбранного дня */
    fetchBookedHours: (targetDate: Moment) => Promise<void>;
    /** Перечитать подсветку месяца */
    refetch: () => void;
    /** После успешного закрытия: сбросить часы новой брони */
    onClosed?: () => void;
}

/**
 * Состояние и действия замка выбранного дня.
 */
export interface IUseClosedDayResult {
    /** Диалог подтверждения открыт */
    dialogOpen: boolean;
    /** Запрос закрытия или открытия ещё идёт */
    pending: boolean;
    /** Открыть диалог закрытия или открытия */
    openDialog: () => void;
    /** Закрыть диалог без изменения дня */
    dismissDialog: () => void;
    /**
     * Закрыть выбранный день.
     * @param note Комментарий
     * @param notify true только с кнопки «Закрыть и уведомить»
     */
    closeDay: (note: string, notify: boolean) => Promise<void>;
    /** Открыть выбранный день. Сообщение в Telegram не отправляется. */
    reopenDay: () => Promise<void>;
}

/**
 * Закрытие и открытие выбранного дня: диалог, pending и тосты.
 * Без сети показывает ошибку и не шлёт запрос. Повторный клик, пока запрос идёт, игнорируется.
 *
 * @param options Дата, сеть, тост и перечитывание расписания
 * @returns Состояние диалога и обработчики замка
 */
export const useClosedDay = ({
    selectedDate,
    isOnline,
    showToast,
    fetchBookedHours,
    refetch,
    onClosed,
}: IUseClosedDayOptions): IUseClosedDayResult => {
    const [pending, setPending] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);

    const openDialog = () => setDialogOpen(true);
    const dismissDialog = () => setDialogOpen(false);

    /**
     * Общий отказ без сети или без выбранной даты.
     * @returns true, если запрос нельзя начинать
     */
    const cannotMutate = (): boolean => {
        if (!selectedDate || !isOnline || pending) {
            if (!isOnline) {
                showToast('Нет подключения к интернету. Попробуйте позже.', 'error');
            }
            return true;
        }
        return false;
    };

    /**
     * Перечитывает день и месяц после успешного закрытия или открытия.
     */
    const reloadSelectedDay = async () => {
        if (selectedDate) {
            await fetchBookedHours(selectedDate);
        }
        refetch();
    };

    /**
     * Закрывает выбранный день. notify true только с кнопки «Закрыть и уведомить».
     * @param note Комментарий
     * @param notify Подтверждение отправки в Telegram
     */
    const closeDay = async (note: string, notify: boolean) => {
        if (cannotMutate() || !selectedDate) {
            return;
        }
        setPending(true);
        try {
            const response = await APICloseStudioDay(
                moment(selectedDate).format('DD/MM/YYYY'),
                note,
                notify,
            );
            if (!response.ok) {
                showToast(closedDayFailureMessage(response.status), 'error');
                return;
            }
            const body = await response.json() as { notified?: number; affectedUsers?: number };
            showToast(closeSuccessMessage(notify, body), 'success');
            setDialogOpen(false);
            onClosed?.();
            await reloadSelectedDay();
        } catch (err) {
            console.error('Close day failed:', err);
            showToast('Не удалось закрыть день.', 'error');
        } finally {
            setPending(false);
        }
    };

    /**
     * Открывает выбранный день. Сообщение в Telegram не отправляется.
     */
    const reopenDay = async () => {
        if (cannotMutate() || !selectedDate) {
            return;
        }
        setPending(true);
        try {
            const response = await APIReopenStudioDay(moment(selectedDate).format('DD/MM/YYYY'));
            if (!response.ok) {
                showToast(closedDayFailureMessage(response.status), 'error');
                return;
            }
            showToast(reopenSuccessMessage(), 'success');
            setDialogOpen(false);
            await reloadSelectedDay();
        } catch (err) {
            console.error('Reopen day failed:', err);
            showToast('Не удалось открыть день.', 'error');
        } finally {
            setPending(false);
        }
    };

    return {
        dialogOpen,
        pending,
        openDialog,
        dismissDialog,
        closeDay,
        reopenDay,
    };
};
