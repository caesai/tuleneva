/**
 * @file Кнопка брони и отмены закреплена у нижнего края, а не после списка часов.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BookingActionBar } from '@/components/BookingActionBar/BookingActionBar.tsx';
import css from '@/components/BookingActionBar/BookingActionBar.module.css';

const timetableCss = readFileSync(
    path.resolve(process.cwd(), 'src/pages/TimeTablePage/TimeTable.module.css'),
    'utf8',
);
const dockCss = readFileSync(
    path.resolve(process.cwd(), 'src/components/BookingActionBar/BookingActionBar.module.css'),
    'utf8',
);

describe('BookingActionBar', () => {
    it('pins book and cancel as the dock, and renders nothing until hours are selected', async () => {
        const user = userEvent.setup();
        const onBook = vi.fn();
        const onCancel = vi.fn();

        const view = render(
            <BookingActionBar mode={null} onBook={onBook} onCancel={onCancel} />,
        );
        expect(view.container).toBeEmptyDOMElement();

        view.rerender(<BookingActionBar mode="book" onBook={onBook} onCancel={onCancel} />);
        const book = screen.getByRole('button', { name: 'Забронировать' });
        expect(book.closest('[data-booking-dock]')).toHaveClass(css.dock);
        await user.click(book);
        expect(onBook).toHaveBeenCalledTimes(1);
        expect(onCancel).not.toHaveBeenCalled();

        view.rerender(<BookingActionBar mode="cancel" onBook={onBook} onCancel={onCancel} />);
        expect(screen.queryByRole('button', { name: 'Забронировать' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Отменить' }));
        expect(onCancel).toHaveBeenCalledTimes(1);
    });

    it('keeps the schedule in the visible viewport and leaves the music header bleed off it', () => {
        expect(timetableCss).toMatch(/height:\s*100dvh/);
        expect(timetableCss).toMatch(/height:\s*var\(--tg-viewport-stable-height,\s*100dvh\)/);
        expect(timetableCss).not.toMatch(/min-height:\s*100vh/);
        expect(timetableCss).not.toMatch(/header-bleed/);
        expect(timetableCss).not.toMatch(/holdTop/);
        expect(timetableCss).toMatch(/\.hoursScroll\s*\{[^}]*overflow-y:\s*auto/s);
        expect(timetableCss).toMatch(/safe-area-inset-bottom/);
        expect(timetableCss).toMatch(/--tg-viewport-content-safe-area-inset-bottom/);
        expect(timetableCss).toMatch(/--tg-viewport-safe-area-inset-bottom/);
        expect(dockCss).toMatch(/position:\s*absolute/);
        expect(dockCss).toMatch(/bottom:\s*0/);
        expect(dockCss).toMatch(/height:\s*44px/);
    });
});
