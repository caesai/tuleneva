/**
 * @file Прошедший слот: админ снимает занятый час, пустой час закрыт, участник прошедшее не выбирает.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TimeSlots } from '@/components/TimeSlots/TimeSlots.tsx';
import type { IHour } from '@/types/timetable.types.ts';

const booked = (hour: string, userId: string): IHour => ({
    hour,
    userId,
    username: userId,
    rehearsalType: 'rehearsal',
});

/**
 * Сетка слотов на выбранный день.
 * @param overrides Поля, которые отличаются от базового админского дня
 */
const renderSlots = (overrides: Partial<ComponentProps<typeof TimeSlots>> = {}) => {
    const onHourClick = vi.fn();
    render(
        <TimeSlots
            bookedHours={[booked('14:00', 'other')]}
            selectedHours={[]}
            hoursToCancel={[]}
            onHourClick={onHourClick}
            currentUserId="admin-1"
            isAdmin
            isSelectedDayBeforeToday={false}
            selectedDateDdMmYyyy="15/06/2030"
            isDayClosed={false}
            {...overrides}
        />,
    );
    return { onHourClick };
};

describe('TimeSlots past cancel', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        // 15:00 в Москве: слот 14:00 уже начался, 16:00 ещё нет.
        vi.setSystemTime(new Date('2030-06-15T12:00:00.000Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('lets an admin select a booked past hour and keeps an empty past hour closed', async () => {
        const user = userEvent.setup();
        const { onHourClick } = renderSlots({
            bookedHours: [booked('14:00', 'other'), booked('16:00', 'other')],
        });

        const pastBooked = screen.getByRole('button', { name: 'Слот 14:00, занят' });
        const pastFree = screen.getByRole('button', { name: 'Слот 13:00, свободен' });
        const upcomingBooked = screen.getByRole('button', { name: 'Слот 16:00, занят' });

        expect(pastBooked).toBeEnabled();
        expect(pastFree).toBeDisabled();
        expect(upcomingBooked).toBeEnabled();

        await user.click(pastFree);
        expect(onHourClick).not.toHaveBeenCalled();

        await user.click(pastBooked);
        await user.click(upcomingBooked);
        expect(onHourClick).toHaveBeenCalledTimes(2);
        expect(onHourClick).toHaveBeenNthCalledWith(1, '14:00');
        expect(onHourClick).toHaveBeenNthCalledWith(2, '16:00');
    });

    it('lets an admin select a booked hour on a past day', async () => {
        const user = userEvent.setup();
        const { onHourClick } = renderSlots({
            isSelectedDayBeforeToday: true,
            selectedDateDdMmYyyy: '14/06/2030',
            bookedHours: [booked('18:00', 'other')],
        });

        const pastBooked = screen.getByRole('button', { name: 'Слот 18:00, занят' });
        const pastFree = screen.getByRole('button', { name: 'Слот 19:00, свободен' });
        expect(pastBooked).toBeEnabled();
        expect(pastFree).toBeDisabled();

        await user.click(pastFree);
        expect(onHourClick).not.toHaveBeenCalled();

        await user.click(pastBooked);
        expect(onHourClick).toHaveBeenCalledWith('18:00');
    });

    it('keeps a member from selecting their own booked past hour', async () => {
        const user = userEvent.setup();
        const { onHourClick } = renderSlots({
            currentUserId: 'me',
            isAdmin: false,
            bookedHours: [booked('14:00', 'me')],
        });

        const mine = screen.getByRole('button', { name: 'Слот 14:00, занят' });
        expect(mine).toBeDisabled();
        await user.click(mine);
        expect(onHourClick).not.toHaveBeenCalled();
    });
});
