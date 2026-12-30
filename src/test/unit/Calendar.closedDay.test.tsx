/**
 * @file Закрытый день в календаре отмечен замком, а не пустой клеткой и не гитарой.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import moment from '@/lib/moment';
import { Calendar } from '@/components/Calendar/Calendar.tsx';

describe('Calendar closed days', () => {
    it('marks a closed day with a lock and a booked day with a guitar', () => {
        render(
            <Calendar
                date={moment('15/06/2030', 'DD/MM/YYYY')}
                highlightedDates={[15]}
                closedDates={[15, 16]}
                onDateChange={() => {}}
                onMonthChange={() => {}}
            />,
        );

        const closedAndBooked = document.querySelector('[data-studio-closed="true"][data-studio-booked="true"]');
        const closedOnly = document.querySelector('[data-studio-closed="true"][data-studio-booked="false"]');
        expect(closedAndBooked).not.toBeNull();
        expect(closedAndBooked?.textContent).toContain('🔒');
        expect(closedAndBooked?.textContent).toContain('🎸');
        expect(closedOnly).not.toBeNull();
        expect(closedOnly?.textContent).toContain('🔒');
        expect(closedOnly?.textContent).not.toContain('🎸');
        expect(screen.getAllByText('14').length).toBeGreaterThan(0);
    });
});