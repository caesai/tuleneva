/**
 * @file Замок в шапке: только admin/super_admin и только если день можно закрыть или открыть.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ScheduleDayLock } from '@/components/ScheduleDayLock/ScheduleDayLock.tsx';
import { canShowScheduleDayLock } from '@/components/ScheduleDayLock/canShowScheduleDayLock.ts';

const renderLock = (
    overrides: Partial<{
        isAdmin: boolean;
        isClosed: boolean;
        isPast: boolean;
        isDayKnown: boolean;
        open: boolean;
        pending: boolean;
    }> = {},
) => {
    const onClick = vi.fn();
    render(
        <ScheduleDayLock
            isAdmin
            isClosed={false}
            isPast={false}
            isDayKnown
            open={false}
            pending={false}
            onClick={onClick}
            {...overrides}
        />,
    );
    return { onClick };
};

describe('canShowScheduleDayLock', () => {
    it('shows the lock for an admin on a future open or any closed day', () => {
        expect(canShowScheduleDayLock(true, false, false, true)).toBe(true);
        expect(canShowScheduleDayLock(true, true, false, true)).toBe(true);
        expect(canShowScheduleDayLock(true, true, true, true)).toBe(true);
    });

    it('hides the lock from members, on a past open day, and until the day is known', () => {
        expect(canShowScheduleDayLock(false, false, false, true)).toBe(false);
        expect(canShowScheduleDayLock(false, true, false, true)).toBe(false);
        expect(canShowScheduleDayLock(true, false, true, true)).toBe(false);
        expect(canShowScheduleDayLock(true, false, false, false)).toBe(false);
        expect(canShowScheduleDayLock(true, true, false, false)).toBe(false);
    });
});

describe('ScheduleDayLock', () => {
    it('offers to close an open day and does not render for a member', async () => {
        const user = userEvent.setup();
        const { onClick } = renderLock();
        const button = screen.getByRole('button', { name: 'Закрыть день' });
        expect(button).toHaveAttribute('aria-haspopup', 'dialog');
        expect(button).toHaveAttribute('aria-expanded', 'false');
        await user.click(button);
        expect(onClick).toHaveBeenCalledTimes(1);

        renderLock({ isAdmin: false });
        expect(screen.getAllByRole('button', { name: 'Закрыть день' })).toHaveLength(1);
    });

    it('offers to reopen a closed day, including a past one, and hides a past open day', () => {
        const closed = renderLock({ isClosed: true, open: true });
        expect(screen.getByRole('button', { name: 'Открыть день' })).toHaveAttribute('aria-expanded', 'true');
        closed.onClick.mockClear();

        renderLock({ isPast: true, isClosed: false });
        expect(screen.queryAllByRole('button', { name: 'Закрыть день' })).toHaveLength(0);
        expect(screen.getAllByRole('button', { name: 'Открыть день' })).toHaveLength(1);

        renderLock({ isPast: true, isClosed: true });
        expect(screen.getAllByRole('button', { name: 'Открыть день' })).toHaveLength(2);
    });
});
