/**
 * @file Участник видит только свой статус аренды и не отмечает чужие платежи.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { RentPage } from '@/pages/RentPage/RentPage.tsx';
import { APIGetMyRent } from '@/api/rent.api.ts';
import type { RentMeResponse } from '../../../shared/rentLedger.ts';

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => ({
        authStatus: 'authenticated',
        isAuthenticated: true,
        isLoading: false,
        user: { _id: 'me', first_name: 'Анна', role: 'user' },
    }),
}));

vi.mock('@/api/rent.api.ts', () => ({
    APIGetMyRent: vi.fn(),
    readRentError: vi.fn(async () => 'ошибка'),
}));

const ownLedger: RentMeResponse = {
    contributor: true,
    currentMonth: '2027-01',
    active: true,
    rate: { amountRubles: 10000, effectiveMonth: '2026-12' },
    months: [
        {
            month: '2027-01',
            amountDue: 10000,
            paid: 0,
            outstanding: 10000,
            status: 'unpaid',
            overdue: false,
            dueOn: '2027-01-05',
            waived: false,
            payments: [],
        },
        {
            month: '2026-12',
            amountDue: 10000,
            paid: 10000,
            outstanding: 0,
            status: 'paid',
            overdue: false,
            dueOn: '2026-12-05',
            waived: false,
            payments: [{ id: 'd'.repeat(24), amountRubles: 10000, recordedAt: '2026-12-03T09:00:00.000Z' }],
        },
    ],
};

describe('RentPage', () => {
    beforeEach(() => {
        vi.mocked(APIGetMyRent).mockReset();
    });

    it('показывает свою сумму, срок и историю и не даёт отметить оплату', async () => {
        vi.mocked(APIGetMyRent).mockResolvedValue({
            ok: true,
            json: async () => ownLedger,
        } as Response);
        render(
            <MemoryRouter>
                <RentPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('10 000 ₽')).toBeInTheDocument();
        expect(screen.queryByText('Сумму отмечает администратор студии.')).not.toBeInTheDocument();
        expect(screen.getByText('К оплате')).toBeInTheDocument();
        expect(screen.getByText(/до 5 января 2027/)).toBeInTheDocument();
        expect(screen.getByText('История')).toBeInTheDocument();
        expect(screen.getByText('Оплачено')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Оплачено' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Удалить/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Очистить журнал' })).not.toBeInTheDocument();
        expect(screen.queryByText(/цель/i)).not.toBeInTheDocument();
        expect(screen.queryByText('Борис')).not.toBeInTheDocument();
        expect(screen.queryByText(/чуж/i)).not.toBeInTheDocument();
    });

    it('человеку вне списка не показывает суммы', async () => {
        vi.mocked(APIGetMyRent).mockResolvedValue({
            ok: true,
            json: async () => ({
                contributor: false,
                currentMonth: '2026-12',
                active: false,
                rate: null,
                months: [],
            }),
        } as Response);
        render(
            <MemoryRouter>
                <RentPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText(/не участвуете в оплате аренды/)).toBeInTheDocument();
        expect(screen.queryByText('10 000 ₽')).not.toBeInTheDocument();
        expect(screen.queryByText('Борис')).not.toBeInTheDocument();
    });
});
