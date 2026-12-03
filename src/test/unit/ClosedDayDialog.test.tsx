/**
 * @file Подтверждение закрытия дня: уведомление только с отдельной кнопки.
 * Открытие дня из того же диалога ничего не отправляет.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ClosedDayDialog } from '@/components/ClosedDayDialog/ClosedDayDialog.tsx';

const renderDialog = (overrides: Partial<ComponentProps<typeof ClosedDayDialog>> = {}) => {
    const onCloseDay = vi.fn();
    const onReopen = vi.fn();
    const onDismiss = vi.fn();
    render(
        <ClosedDayDialog
            open
            isClosed={false}
            hasBookings
            pending={false}
            onDismiss={onDismiss}
            onCloseDay={onCloseDay}
            onReopen={onReopen}
            {...overrides}
        />,
    );
    return { onCloseDay, onReopen, onDismiss };
};

describe('ClosedDayDialog', () => {
    it('closes without a Telegram send unless the admin picks the notify button', async () => {
        const user = userEvent.setup();
        const { onCloseDay, onReopen } = renderDialog();

        expect(screen.getByRole('dialog', { name: 'Закрыть день' })).toBeInTheDocument();
        await user.type(screen.getByRole('textbox'), 'ремонт');
        await user.click(screen.getByRole('button', { name: 'Закрыть без уведомления' }));

        expect(onCloseDay).toHaveBeenCalledWith('ремонт', false);
        expect(onReopen).not.toHaveBeenCalled();

        await user.click(screen.getByRole('button', { name: 'Закрыть и уведомить' }));
        expect(onCloseDay).toHaveBeenLastCalledWith('ремонт', true);
    });

    it('hides the notify button when nobody is booked', async () => {
        const user = userEvent.setup();
        const { onCloseDay } = renderDialog({ hasBookings: false });
        expect(screen.queryByRole('button', { name: 'Закрыть и уведомить' })).not.toBeInTheDocument();
        expect(screen.getByText(/уведомлять некого/)).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Закрыть без уведомления' }));
        expect(onCloseDay).toHaveBeenCalledWith('', false);
    });

    it('reopens a closed day for an admin without a notify control', async () => {
        const user = userEvent.setup();
        const { onReopen, onCloseDay } = renderDialog({ isClosed: true });
        expect(screen.getByRole('dialog', { name: 'Открыть день' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Закрыть и уведомить' })).not.toBeInTheDocument();
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
        expect(screen.getByText(/не отправляются/)).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Открыть день' }));
        expect(onReopen).toHaveBeenCalledTimes(1);
        expect(onCloseDay).not.toHaveBeenCalled();
    });

    it('goes back without closing or reopening the day', async () => {
        const user = userEvent.setup();
        const { onDismiss, onCloseDay, onReopen } = renderDialog();
        await user.click(screen.getByRole('button', { name: 'Назад' }));
        expect(onDismiss).toHaveBeenCalledTimes(1);
        expect(onCloseDay).not.toHaveBeenCalled();
        expect(onReopen).not.toHaveBeenCalled();
    });

    it('renders nothing while the dialog is closed', () => {
        const view = render(
            <ClosedDayDialog
                open={false}
                isClosed={false}
                hasBookings
                pending={false}
                onDismiss={vi.fn()}
                onCloseDay={vi.fn()}
                onReopen={vi.fn()}
            />,
        );
        expect(view.container).toBeEmptyDOMElement();
    });
});
