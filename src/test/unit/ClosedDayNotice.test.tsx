/**
 * @file Подтверждение закрытия дня: уведомление только с отдельной кнопки.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ClosedDayNotice } from '@/components/ClosedDayNotice/ClosedDayNotice.tsx';

const renderNotice = (overrides: Partial<ComponentProps<typeof ClosedDayNotice>> = {}) => {
    const onCloseDay = vi.fn();
    const onReopen = vi.fn();
    render(
        <ClosedDayNotice
            isClosed={false}
            note=""
            isAdmin
            canClose
            hasBookings
            pending={false}
            onCloseDay={onCloseDay}
            onReopen={onReopen}
            {...overrides}
        />,
    );
    return { onCloseDay, onReopen };
};

describe('ClosedDayNotice', () => {
    it('closes without a Telegram send unless the admin picks the notify button', async () => {
        const user = userEvent.setup();
        const { onCloseDay, onReopen } = renderNotice();

        await user.click(screen.getByRole('button', { name: 'Закрыть день' }));
        await user.type(screen.getByRole('textbox'), 'ремонт');
        await user.click(screen.getByRole('button', { name: 'Закрыть без уведомления' }));

        expect(onCloseDay).toHaveBeenCalledWith('ремонт', false);
        expect(onReopen).not.toHaveBeenCalled();

        await user.click(screen.getByRole('button', { name: 'Закрыть и уведомить' }));
        expect(onCloseDay).toHaveBeenLastCalledWith('ремонт', true);
    });

    it('hides the notify button when nobody is booked', async () => {
        const user = userEvent.setup();
        const { onCloseDay } = renderNotice({ hasBookings: false });
        await user.click(screen.getByRole('button', { name: 'Закрыть день' }));
        expect(screen.queryByRole('button', { name: 'Закрыть и уведомить' })).not.toBeInTheDocument();
        expect(screen.getByText(/уведомлять некого/)).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Закрыть без уведомления' }));
        expect(onCloseDay).toHaveBeenCalledWith('', false);
    });

    it('shows a closed day to a member without close controls', () => {
        renderNotice({
            isClosed: true,
            note: 'ремонт',
            isAdmin: false,
        });
        expect(screen.getByRole('status', { name: 'Студия закрыта' })).toBeInTheDocument();
        expect(screen.getByText('ремонт')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Открыть день' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Закрыть день' })).not.toBeInTheDocument();
    });

    it('reopens a closed day for an admin without a notify control', async () => {
        const user = userEvent.setup();
        const { onReopen, onCloseDay } = renderNotice({ isClosed: true, isAdmin: true });
        expect(screen.queryByRole('button', { name: 'Закрыть и уведомить' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Открыть день' }));
        expect(onReopen).toHaveBeenCalledTimes(1);
        expect(onCloseDay).not.toHaveBeenCalled();
    });
});
