/**
 * @file Участник видит цели студии и свои переводы, без чужих платежей и без личной суммы.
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
    summary: {
        month: '2027-01',
        potRubles: 4000,
        goals: [{
            id: 'e'.repeat(24),
            title: 'Аренда',
            kind: 'permanent',
            main: true,
            amountRubles: 50000,
            coveredRubles: 4000,
            remainingRubles: 46000,
        }],
        goalsTotalRubles: 50000,
        incomeRubles: 0,
        stillNeededRubles: 46000,
    },
    transfers: [{
        id: 'd'.repeat(24),
        month: '2026-12',
        amountRubles: 10000,
        paidOn: '2026-12-03T09:00:00.000Z',
    }],
};

describe('RentPage', () => {
    beforeEach(() => {
        vi.mocked(APIGetMyRent).mockReset();
    });

    it('показывает цели и свой перевод и не показывает личную сумму к оплате', async () => {
        vi.mocked(APIGetMyRent).mockResolvedValue({
            ok: true,
            json: async () => ownLedger,
        } as Response);
        render(
            <MemoryRouter>
                <RentPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Вы в списке участников.')).toBeInTheDocument();
        expect(screen.getByText('4 000 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(screen.getByText('Доход 0 ₽')).toBeInTheDocument();
        expect(screen.getByText('До целей ещё 46 000 ₽')).toBeInTheDocument();
        expect(screen.getByText('Ваши переводы')).toBeInTheDocument();
        expect(screen.getByText(/10 000 ₽/)).toBeInTheDocument();
        expect(screen.queryByText('К оплате')).not.toBeInTheDocument();
        expect(screen.queryByText('Оплачено')).not.toBeInTheDocument();
        expect(screen.queryByText(/до 5 /)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Оплачено' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Записать платёж' })).not.toBeInTheDocument();
        expect(screen.queryByText('Борис')).not.toBeInTheDocument();
    });

    it('человеку вне списка не показывает суммы', async () => {
        vi.mocked(APIGetMyRent).mockResolvedValue({
            ok: true,
            json: async () => ({
                contributor: false,
                currentMonth: '2026-12',
                active: false,
                summary: null,
                transfers: [],
            }),
        } as Response);
        render(
            <MemoryRouter>
                <RentPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText(/не в списке участников/)).toBeInTheDocument();
        expect(screen.queryByText(/₽/)).not.toBeInTheDocument();
        expect(screen.queryByText('Борис')).not.toBeInTheDocument();
        expect(screen.queryByText('Доход')).not.toBeInTheDocument();
    });
});
