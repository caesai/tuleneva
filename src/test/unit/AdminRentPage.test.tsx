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
    APIDeleteRentIncome,
    APIDeleteRentMonth,
    APIDeleteRentPayment,
    APIGetRentAdmin,
    APIRecordRentMovement,
    APIRecordRentPayment,
    APIRemoveRentContributor,
    APIResetRentLedger,
    APISetRentRate,
    APISetRentTarget,
    APIWaiveRentMonth,
} from '@/api/rent.api.ts';
import type { RentAdminResponse } from '../../../shared/rentLedger.ts';

vi.mock('@/api/user.api.ts', () => ({
    APIGetUsers: vi.fn(),
}));

vi.mock('@/api/rent.api.ts', () => ({
    APIGetRentAdmin: vi.fn(),
    APISetRentRate: vi.fn(),
    APISetRentTarget: vi.fn(),
    APIAddRentContributor: vi.fn(),
    APIRemoveRentContributor: vi.fn(),
    APIRecordRentPayment: vi.fn(),
    APIDeleteRentPayment: vi.fn(),
    APIDeleteRentIncome: vi.fn(),
    APIRecordRentMovement: vi.fn(),
    APIDeleteRentMonth: vi.fn(),
    APIResetRentLedger: vi.fn(),
    APIWaiveRentMonth: vi.fn(),
    readRentError: vi.fn(async () => 'ошибка'),
}));

const annaId = 'a'.repeat(24);
const borisId = 'b'.repeat(24);
const paymentId = 'd'.repeat(24);

const ledger: RentAdminResponse = {
    currentMonth: '2026-12',
    nextMonth: '2027-01',
    ledgerStart: '2026-12',
    rate: { amountRubles: 10000, effectiveMonth: '2026-12' },
    rates: [{ amountRubles: 10000, effectiveMonth: '2026-12' }],
    target: { amountRubles: 50000, effectiveMonth: '2026-12' },
    targets: [{ amountRubles: 50000, effectiveMonth: '2026-12' }],
    summary: {
        month: '2026-12',
        billed: 20000,
        paid: 4000,
        outstanding: 16000,
        overdue: 6000,
        targetRubles: 50000,
        billedGap: 30000,
        paidGap: 46000,
        income: 4000,
        stillNeeded: 46000,
    },
    payments: [{
        id: paymentId,
        source: 'charge',
        month: '2026-12',
        amountRubles: 4000,
        paidOn: '2026-12-06T09:00:00.000Z',
        payerName: 'Борис',
        userId: borisId,
        note: '',
    }],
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
                payments: [{ id: paymentId, amountRubles: 4000, recordedAt: '2026-12-06T09:00:00.000Z' }],
            }],
        },
    ],
};

const ok = (body: unknown) => ({
    ok: true,
    json: async () => body,
}) as Response;

/**
 * Плитка собирает подпись и число из двух элементов. Смысл фразы тот же.
 * @param text Фраза целиком
 * @returns Матчер Testing Library
 */
const tilePhrase = (text: string) => (_content: string, element: Element | null) => (
    (element?.textContent ?? '').replace(/\s+/g, ' ').trim() === text
);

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
        vi.mocked(APISetRentTarget).mockResolvedValue(ok(ledger));
        vi.mocked(APIDeleteRentPayment).mockResolvedValue(ok(ledger));
        vi.mocked(APIDeleteRentMonth).mockResolvedValue(ok(ledger));
        vi.mocked(APIResetRentLedger).mockResolvedValue(ok(ledger));
        vi.mocked(APIRecordRentMovement).mockResolvedValue(ok(ledger));
        vi.mocked(APIDeleteRentIncome).mockResolvedValue(ok(ledger));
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

        expect(screen.getByRole('link', { name: 'К разделам' })).toHaveAttribute('href', '/admin');
        const anna = await screen.findByRole('article', { name: 'Анна' });
        const boris = screen.getByRole('article', { name: 'Борис' });
        expect(within(anna).getByText('К оплате')).toBeInTheDocument();
        expect(within(boris).getByText('Частично, просрочено')).toBeInTheDocument();
        expect(screen.getByText(/Сейчас 10 000 ₽ с человека/)).toBeInTheDocument();
        const totals = screen.getByRole('region', { name: 'Итоги месяца' });
        expect(within(totals).getByText(tilePhrase('Аренда студии целиком 50 000 ₽'))).toBeInTheDocument();
        expect(within(totals).getByText(tilePhrase('Пришло 4 000 ₽'))).toBeInTheDocument();
        expect(within(totals).getByText(tilePhrase('До цели ещё 46 000 ₽'))).toBeInTheDocument();
        expect(within(totals).getByText('Начислено 20 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Принято 4 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Осталось 16 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Из них просрочено 6 000 ₽')).toBeInTheDocument();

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

    it('задаёт цель, удаляет платёж и месяц, убирает человека и очищает журнал', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        const target = await screen.findByRole('region', { name: 'Аренда студии целиком' });
        await user.click(within(target).getByRole('radio', { name: 'С этого месяца' }));
        await user.type(within(target).getByLabelText('Цель аренды студии, рубли'), '48000');
        await user.click(within(target).getByRole('button', { name: 'Сохранить цель' }));
        await waitFor(() => {
            expect(APISetRentTarget).toHaveBeenCalledWith({
                amountRubles: 48000,
                effectiveMonth: '2026-12',
            });
        });

        const boris = screen.getByRole('article', { name: 'Борис' });
        await user.click(within(boris).getByRole('button', { name: 'Удалить платёж 4 000 ₽' }));
        await user.click(screen.getByRole('button', { name: 'Удалить платёж' }));
        await waitFor(() => {
            expect(APIDeleteRentPayment).toHaveBeenCalledWith(borisId, '2026-12', paymentId);
        });

        const anna = screen.getByRole('article', { name: 'Анна' });
        await user.click(within(anna).getByRole('button', { name: 'Удалить декабрь 2026, Анна' }));
        await user.click(screen.getByRole('button', { name: 'Да, удалить' }));
        await waitFor(() => {
            expect(APIDeleteRentMonth).toHaveBeenCalledWith(annaId, '2026-12');
        });

        await user.click(within(anna).getByRole('button', { name: 'Убрать из списка' }));
        await user.click(screen.getByRole('button', { name: 'Оставить историю' }));
        await waitFor(() => {
            expect(APIRemoveRentContributor).toHaveBeenCalledWith(annaId, { eraseHistory: false });
        });

        await user.click(within(boris).getByRole('button', { name: 'Убрать из списка' }));
        await user.click(screen.getByRole('button', { name: 'Стереть историю' }));
        await waitFor(() => {
            expect(APIRemoveRentContributor).toHaveBeenCalledWith(borisId, { eraseHistory: true });
        });

        await user.click(screen.getByRole('button', { name: 'Очистить журнал' }));
        await user.click(screen.getByRole('button', { name: 'Да, очистить' }));
        await waitFor(() => {
            expect(APIResetRentLedger).toHaveBeenCalled();
        });
    });

    it('показывает журнал месяца и записывает платёж не из списка', async () => {
        const user = userEvent.setup();
        const incomeId = 'e'.repeat(24);
        const guestId = 'c'.repeat(24);
        vi.mocked(APIRecordRentMovement).mockImplementation(async (body) => ok({
            ...ledger,
            payments: [
                ...ledger.payments,
                {
                    id: incomeId,
                    source: 'income' as const,
                    month: body.month,
                    amountRubles: body.amountRubles,
                    paidOn: '2026-12-07T09:00:00.000Z',
                    payerName: body.payerName ?? 'Гость',
                    userId: body.userId ?? null,
                    note: body.note ?? '',
                },
            ],
        }));
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        const payments = await screen.findByRole('region', { name: 'Платежи' });
        expect(within(payments).getByText('Борис')).toBeInTheDocument();
        expect(within(payments).getByText('4 000 ₽')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Предыдущий месяц' })).toBeDisabled();

        await user.click(screen.getByRole('button', { name: 'Следующий месяц' }));
        const january = screen.getByRole('region', { name: 'Итоги месяца' });
        expect(within(january).getByRole('heading', { name: 'январь 2027' })).toBeInTheDocument();
        expect(within(january).getByText(tilePhrase('Пришло 0 ₽'))).toBeInTheDocument();
        expect(within(january).getByText(tilePhrase('До цели ещё 50 000 ₽'))).toBeInTheDocument();
        expect(screen.getByText('За этот месяц платежей нет.')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Предыдущий месяц' }));
        expect(within(screen.getByRole('region', { name: 'Итоги месяца' })).getByRole('heading', { name: 'декабрь 2026' })).toBeInTheDocument();

        await user.selectOptions(screen.getByRole('combobox', { name: 'Кто заплатил' }), 'other');
        await user.type(screen.getByLabelText('Имя'), 'Пётр');
        await user.type(screen.getByLabelText('Сумма платежа, рубли'), '3000');
        await user.type(screen.getByLabelText('Заметка'), 'на карту');
        expect(screen.getByLabelText('Дата платежа')).toHaveValue('');
        await user.click(screen.getByRole('button', { name: 'Записать платёж' }));
        await waitFor(() => {
            expect(APIRecordRentMovement).toHaveBeenCalledWith({
                month: '2026-12',
                amountRubles: 3000,
                payerName: 'Пётр',
                note: 'на карту',
            });
        });
        expect(screen.getByText(tilePhrase('Пришло 7 000 ₽'))).toBeInTheDocument();
        expect(screen.getByText(tilePhrase('До цели ещё 43 000 ₽'))).toBeInTheDocument();
        expect(screen.getByText('на карту')).toBeInTheDocument();

        vi.mocked(APIDeleteRentIncome).mockResolvedValue(ok(ledger));
        await user.click(screen.getByRole('button', { name: 'Удалить платёж 3 000 ₽, Пётр' }));
        await user.click(screen.getByRole('button', { name: 'Удалить платёж' }));
        await waitFor(() => {
            expect(APIDeleteRentIncome).toHaveBeenCalledWith(incomeId);
        });

        await user.selectOptions(screen.getByRole('combobox', { name: 'Кто заплатил' }), guestId);
        await user.type(screen.getByLabelText('Сумма платежа, рубли'), '1500');
        await user.click(screen.getByRole('button', { name: 'Записать платёж' }));
        await waitFor(() => {
            expect(APIRecordRentMovement).toHaveBeenCalledWith({
                month: '2026-12',
                amountRubles: 1500,
                userId: guestId,
            });
        });
    });
});
