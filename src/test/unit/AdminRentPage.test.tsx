/**
 * @file Админ видит всех участников аренды и отмечает оплату, часть и списание.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminRentPage } from '@/pages/AdminRentPage/AdminRentPage.tsx';
import { APIGetUsers } from '@/api/user.api.ts';
import {
    APIAddRentContributor,
    APIGetRentAdmin,
    APIRecordRentPayment,
    APIRemoveRentContributor,
    APISetRentRate,
    APIWaiveRentMonth,
} from '@/api/rent.api.ts';
import type { RentAdminResponse } from '../../../shared/rentLedger.ts';

vi.mock('@/api/user.api.ts', () => ({
    APIGetUsers: vi.fn(),
}));

vi.mock('@/api/rent.api.ts', () => ({
    APIGetRentAdmin: vi.fn(),
    APISetRentRate: vi.fn(),
    APIAddRentContributor: vi.fn(),
    APIRemoveRentContributor: vi.fn(),
    APIRecordRentPayment: vi.fn(),
    APIWaiveRentMonth: vi.fn(),
    readRentError: vi.fn(async () => 'ошибка'),
}));

const annaId = 'a'.repeat(24);
const borisId = 'b'.repeat(24);

const ledger: RentAdminResponse = {
    currentMonth: '2026-12',
    nextMonth: '2027-01',
    ledgerStart: '2026-12',
    rate: { amountRubles: 10000, effectiveMonth: '2026-12' },
    rates: [{ amountRubles: 10000, effectiveMonth: '2026-12' }],
    contributors: [
        {
            userId: annaId,
            displayName: 'Анна',
            username: 'anna',
            active: true,
            deleted: false,
            outstanding: 10000,
            months: [{
                month: '2026-12',
                amountDue: 10000,
                paid: 0,
                outstanding: 10000,
                status: 'unpaid',
                overdue: false,
                dueOn: '2026-12-05',
                waived: false,
                payments: [],
            }],
        },
        {
            userId: borisId,
            displayName: 'Борис',
            username: 'boris',
            active: true,
            deleted: false,
            outstanding: 6000,
            months: [{
                month: '2026-12',
                amountDue: 10000,
                paid: 4000,
                outstanding: 6000,
                status: 'partial',
                overdue: true,
                dueOn: '2026-12-05',
                waived: false,
                payments: [{ amountRubles: 4000, recordedAt: '2026-12-06T09:00:00.000Z' }],
            }],
        },
    ],
};

const ok = (body: unknown) => ({
    ok: true,
    json: async () => body,
}) as Response;

describe('AdminRentPage', () => {
    beforeEach(() => {
        vi.mocked(APIGetUsers).mockResolvedValue(ok([
            { _id: annaId, first_name: 'Анна', role: 'user' },
            { _id: borisId, first_name: 'Борис', role: 'user' },
            { _id: 'c'.repeat(24), first_name: 'Гость', role: 'guest' },
        ]));
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok(ledger));
        vi.mocked(APIRecordRentPayment).mockResolvedValue(ok(ledger));
        vi.mocked(APIWaiveRentMonth).mockResolvedValue(ok(ledger));
        vi.mocked(APISetRentRate).mockResolvedValue(ok({
            ledger,
            updatedCharges: 0,
            keptCharges: 0,
        }));
        vi.mocked(APIAddRentContributor).mockReset();
        vi.mocked(APIRemoveRentContributor).mockReset();
    });

    it('показывает обоих платящих и отмечает полную, частичную оплату и списание', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        const anna = await screen.findByRole('article', { name: 'Анна' });
        const boris = screen.getByRole('article', { name: 'Борис' });
        expect(within(anna).getByText('К оплате')).toBeInTheDocument();
        expect(within(boris).getByText('Частично, просрочено')).toBeInTheDocument();
        expect(screen.getByText(/Сейчас 10 000 ₽ в месяц/)).toBeInTheDocument();

        await user.click(within(anna).getByRole('button', { name: 'Оплачено' }));
        await waitFor(() => {
            expect(APIRecordRentPayment).toHaveBeenCalledWith(annaId, '2026-12', 10000);
        });

        await user.click(within(boris).getByRole('button', { name: 'Частично' }));
        await user.type(screen.getByLabelText('Сколько приняли, ₽'), '1000');
        await user.click(screen.getByRole('button', { name: 'Записать' }));
        await waitFor(() => {
            expect(APIRecordRentPayment).toHaveBeenCalledWith(borisId, '2026-12', 1000);
        });

        await user.click(within(boris).getByRole('button', { name: 'Списать' }));
        await user.click(screen.getByRole('button', { name: 'Списать месяц' }));
        await waitFor(() => {
            expect(APIWaiveRentMonth).toHaveBeenCalledWith(borisId, '2026-12');
        });
    });
});
