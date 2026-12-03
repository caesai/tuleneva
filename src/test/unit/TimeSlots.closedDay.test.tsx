/**
 * @file Закрытый день не предлагает свободные часы как доступные для брони.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TimeSlots } from '@/components/TimeSlots/TimeSlots.tsx';

describe('TimeSlots on a closed day', () => {
    it('disables free hours and still allows cancelling an existing booking', async () => {
        const user = userEvent.setup();
        const onHourClick = vi.fn();
        render(
            <TimeSlots
                bookedHours={[{
                    hour: '14:00',
                    userId: 'me',
                    username: 'me',
                    rehearsalType: 'rehearsal',
                }]}
                selectedHours={[]}
                hoursToCancel={[]}
                onHourClick={onHourClick}
                currentUserId="me"
                isAdmin={false}
                isSelectedDayBeforeToday={false}
                selectedDateDdMmYyyy="15/06/2030"
                isDayClosed
            />,
        );

        const free = screen.getByRole('button', { name: 'Слот 15:00, день закрыт' });
        const mine = screen.getByRole('button', { name: 'Слот 14:00, занят' });
        expect(free).toBeDisabled();
        expect(mine).toBeEnabled();

        await user.click(mine);
        expect(onHourClick).toHaveBeenCalledTimes(1);
        expect(onHourClick).toHaveBeenCalledWith('14:00');
    });
});
