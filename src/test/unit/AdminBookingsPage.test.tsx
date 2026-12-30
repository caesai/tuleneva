/**
 * @file Админ листает месяцы и видит часы и сессии, не явку.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminBookingsPage } from '@/pages/AdminBookingsPage/AdminBookingsPage.tsx';
import { APIGetBookingStats } from '@/api/bookings.api.ts';
import type { BookingMonthStats } from '../../../shared/bookingStats.ts';

vi.mock('@/api/bookings.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/bookings.api.ts')>('@/api/bookings.api.ts');
    return {
        ...actual,
        APIGetBookingStats: vi.fn(),
    };
});

const december: BookingMonthStats = {
    month: '2026-12',
    hours: 4,
    sessions: 3,
    byType: [
        { type: 'rehearsal', label: 'Репетиция', hours: 2, sessions: 1 },
        { type: 'recording', label: 'Запись', hours: 1, sessions: 1 },
        { type: 'shooting', label: 'Съемка', hours: 1, sessions: 1 },
    ],
    members: [
        {
            userId: 'anna',
            displayName: 'Анна Смирнова',
            username: 'anna',
            hours: 3,
            sessions: 2,
            byType: [
                { type: 'rehearsal', label: 'Репетиция', hours: 2, sessions: 1 },
                { type: 'recording', label: 'Запись', hours: 1, sessions: 1 },
            ],
        },
        {
            userId: 'boris',
            displayName: 'Борис',
            username: null,
            hours: 1,
            sessions: 1,
            byType: [
                { type: 'shooting', label: 'Съемка', hours: 1, sessions: 1 },
            ],
        },
    ],
};

const emptyMonth = (month: string): BookingMonthStats => ({
    month,
    hours: 0,
    sessions: 0,
    byType: [],
    members: [],
});

const jsonResponse = (body: BookingMonthStats, status = 200): Response => new Response(
    JSON.stringify(body),
    { status, headers: { 'Content-Type': 'application/json' } },
);

describe('AdminBookingsPage', () => {
    beforeEach(() => {
        vi.mocked(APIGetBookingStats).mockReset();
        vi.mocked(APIGetBookingStats).mockImplementation(async (month) => {
            if (month === '2027-01') {
                return jsonResponse(emptyMonth('2027-01'));
            }
            if (month === '2026-11') {
                return jsonResponse(emptyMonth('2026-11'));
            }
            return jsonResponse(december);
        });
    });

    it('shows booked hours and sessions and moves between months', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminBookingsPage />
            </MemoryRouter>,
        );

        expect(screen.getByRole('link', { name: 'К разделам' })).toHaveAttribute('href', '/admin');
        expect(screen.queryByText('Загрузка…')).not.toBeInTheDocument();
        expect(screen.queryByText(/Часы и сессии, которые ещё стоят в расписании/)).not.toBeInTheDocument();
        expect(screen.queryByText(/Взнос за аренду от этих цифр не меняется/)).not.toBeInTheDocument();
        const totals = await screen.findByRole('region', { name: 'Итоги месяца' });
        expect(within(totals).getByRole('heading', { name: 'декабрь 2026' })).toBeInTheDocument();
        expect(within(totals).getByText('Часы')).toBeInTheDocument();
        expect(within(totals).getByText('4 часа')).toBeInTheDocument();
        expect(within(totals).getByText('Сессии')).toBeInTheDocument();
        expect(within(totals).getByText('3 сессии')).toBeInTheDocument();
        expect(within(totals).getByText('Репетиция: 2 часа · 1 сессия').className).toContain('chipRehearsal');
        expect(within(totals).getByText('Запись: 1 час · 1 сессия').className).toContain('chipRecording');
        expect(within(totals).getByText('Съемка: 1 час · 1 сессия').className).toContain('chipShooting');
        expect(within(totals).getByRole('img', { name: /Часы по типам: Репетиция 2 часа/ })).toBeInTheDocument();
        expect(within(totals).getByText('Часы').parentElement?.querySelector('svg')).not.toBeNull();
        expect(within(totals).getByText('Сессии').parentElement?.querySelector('svg')).not.toBeNull();
        expect(screen.queryByText(/Репетиция: 2 часа · 1 сессия, Запись/)).not.toBeInTheDocument();

        const anna = screen.getByRole('listitem', { name: 'Анна Смирнова' });
        expect(within(anna).getByText('3 часа · 2 сессии')).toBeInTheDocument();
        expect(within(anna).getByText('@anna')).toBeInTheDocument();
        expect(within(anna).getByText('Репетиция: 2 часа · 1 сессия')).toBeInTheDocument();
        expect(within(anna).getByText('Запись: 1 час · 1 сессия')).toBeInTheDocument();
        const boris = screen.getByRole('listitem', { name: 'Борис' });
        expect(within(boris).getByText('Съемка: 1 час · 1 сессия')).toBeInTheDocument();
        expect(screen.queryByText(/посещаем/i)).not.toBeInTheDocument();
        expect(APIGetBookingStats).toHaveBeenCalledWith(null);

        await user.click(screen.getByRole('button', { name: 'Следующий месяц' }));
        await screen.findByRole('heading', { name: 'январь 2027' });
        expect(screen.getByText('В этом месяце броней нет.')).toBeInTheDocument();
        expect(APIGetBookingStats).toHaveBeenCalledWith('2027-01');

        await user.click(screen.getByRole('button', { name: 'Предыдущий месяц' }));
        await screen.findByRole('heading', { name: 'декабрь 2026' });

        await user.click(screen.getByRole('button', { name: 'Предыдущий месяц' }));
        await screen.findByRole('heading', { name: 'ноябрь 2026' });
        expect(APIGetBookingStats).toHaveBeenCalledWith('2026-11');
    });

    it('на первой загрузке держит скелет и не пишет Загрузка', async () => {
        let finish: (value: Response) => void = () => {};
        vi.mocked(APIGetBookingStats).mockReturnValue(new Promise<Response>((resolve) => {
            finish = resolve;
        }));
        render(
            <MemoryRouter>
                <AdminBookingsPage />
            </MemoryRouter>,
        );
        expect(screen.queryByText('Загрузка…')).not.toBeInTheDocument();
        expect(await screen.findByLabelText('Загрузка броней')).toBeInTheDocument();
        finish(jsonResponse(december));
        expect(await screen.findByRole('region', { name: 'Итоги месяца' })).toBeInTheDocument();
    });

    it('при смене месяца оставляет прошлые цифры на экране', async () => {
        const user = userEvent.setup();
        let finish: (value: Response) => void = () => {};
        vi.mocked(APIGetBookingStats)
            .mockImplementationOnce(async () => jsonResponse(december))
            .mockImplementationOnce(() => new Promise<Response>((resolve) => {
                finish = resolve;
            }));
        render(
            <MemoryRouter>
                <AdminBookingsPage />
            </MemoryRouter>,
        );
        expect(await screen.findByRole('heading', { name: 'декабрь 2026' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Следующий месяц' }));
        expect(screen.getByRole('heading', { name: 'декабрь 2026' })).toBeInTheDocument();
        expect(screen.getByText('4 часа')).toBeInTheDocument();
        finish(jsonResponse(emptyMonth('2027-01')));
        expect(await screen.findByRole('heading', { name: 'январь 2027' })).toBeInTheDocument();
    });

    it('shows the server error and does not invent an empty month', async () => {
        vi.mocked(APIGetBookingStats).mockResolvedValue(new Response(
            JSON.stringify({ message: 'Некорректный месяц' }),
            { status: 400, headers: { 'Content-Type': 'application/json' } },
        ));

        render(
            <MemoryRouter>
                <AdminBookingsPage />
            </MemoryRouter>,
        );

        expect(await screen.findByRole('alert')).toHaveTextContent('Некорректный месяц');
        await waitFor(() => {
            expect(screen.queryByRole('region', { name: 'Итоги месяца' })).not.toBeInTheDocument();
        });
    });
});
