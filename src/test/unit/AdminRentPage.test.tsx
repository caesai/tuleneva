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
        expect(within(totals).getByText('цель 50 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Пришло 4 000 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('До цели ещё 46 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByRole('progressbar', { name: 'Пришло к цели' })).toHaveAttribute('aria-valuenow', '4000');
        expect(within(totals).getByText('По долям')).toBeInTheDocument();
        expect(within(totals).getByText('Начислено 20 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Начислено меньше цели на 30 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Принято 4 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Осталось по долям 16 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Просрочено 6 000 ₽')).toBeInTheDocument();
        expect(within(totals).queryByText(/пришли не из списка/)).not.toBeInTheDocument();
        const people = within(totals).getByRole('list', { name: 'Кто в списке' });
        const peopleRows = within(people).getAllByRole('listitem');
        expect(peopleRows.map((row) => row.textContent)).toEqual([
            expect.stringContaining('Борис'),
            expect.stringContaining('Анна'),
        ]);
        expect(peopleRows[0]).toHaveTextContent('6 000 ₽');
        expect(within(people).queryByRole('button')).not.toBeInTheDocument();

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
        expect(within(payments).getByText(/Борис ·/)).toBeInTheDocument();
        expect(within(payments).getByText('4 000 ₽')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Предыдущий месяц' })).toBeDisabled();

        await user.click(screen.getByRole('button', { name: 'Следующий месяц' }));
        const january = screen.getByRole('region', { name: 'Итоги месяца' });
        expect(within(january).getByRole('heading', { name: 'январь 2027' })).toBeInTheDocument();
        expect(within(january).getByText('Пришло 0 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(within(january).getByText('До цели ещё 50 000 ₽')).toBeInTheDocument();
        expect(within(january).getByText('В этом месяце в списке никого.')).toBeInTheDocument();
        expect(screen.getByText('За этот месяц платежей нет.')).toBeInTheDocument();
        const paymentsRegion = screen.getByRole('region', { name: 'Платежи' });
        expect(within(paymentsRegion).queryByRole('button', { name: 'Записать платёж' })).not.toBeInTheDocument();
        const mark = screen.getByRole('region', { name: 'Отметить платёж' });
        expect(within(mark).getByRole('button', { name: 'Записать платёж' })).toBeInTheDocument();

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
        expect(screen.getByText('Пришло 7 000 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(screen.getByText('До цели ещё 43 000 ₽')).toBeInTheDocument();
        expect(screen.getByText('ещё 3 000 ₽ пришли не из списка')).toBeInTheDocument();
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

    it('прячет разрыв, когда начисления совпали с целью, и не путает приход с принятым', async () => {
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok({
            ...ledger,
            target: { amountRubles: 20000, effectiveMonth: '2026-12' },
            targets: [{ amountRubles: 20000, effectiveMonth: '2026-12' }],
        }));
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        const totals = await screen.findByRole('region', { name: 'Итоги месяца' });
        expect(within(totals).getByText('цель 20 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Пришло 4 000 ₽ из 20 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('До цели ещё 16 000 ₽')).toBeInTheDocument();
        expect(within(totals).queryByText(/меньше цели/)).not.toBeInTheDocument();
        expect(within(totals).queryByText('Начисления совпадают с целью')).not.toBeInTheDocument();
        expect(within(totals).queryByText(/пришли не из списка/)).not.toBeInTheDocument();
    });

    it('показывает деньги не из списка и фразу, когда пришло больше цели', async () => {
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok({
            ...ledger,
            payments: [
                ...ledger.payments,
                {
                    id: 'e'.repeat(24),
                    source: 'income' as const,
                    month: '2026-12',
                    amountRubles: 60000,
                    paidOn: '2026-12-07T09:00:00.000Z',
                    payerName: 'Пётр',
                    userId: null,
                    note: '',
                },
            ],
        }));
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        const totals = await screen.findByRole('region', { name: 'Итоги месяца' });
        expect(within(totals).getByText('Пришло 64 000 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Больше цели на 14 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('ещё 60 000 ₽ пришли не из списка')).toBeInTheDocument();
        expect(within(totals).getByText('Принято 4 000 ₽')).toBeInTheDocument();
        const bar = within(totals).getByRole('progressbar', { name: 'Пришло к цели' });
        expect(bar).toHaveAttribute('aria-valuenow', '50000');
        expect(bar).toHaveAttribute('aria-valuetext', 'Больше цели на 14 000 ₽');
    });

    it('без цели не рисует полоску и не сравнивает начисления с пустой целью', async () => {
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok({
            ...ledger,
            target: null,
            targets: [],
        }));
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        const totals = await screen.findByRole('region', { name: 'Итоги месяца' });
        expect(within(totals).getByText('цель ещё не задана')).toBeInTheDocument();
        expect(within(totals).getByText('Пришло 4 000 ₽')).toBeInTheDocument();
        expect(within(totals).queryByRole('progressbar')).not.toBeInTheDocument();
        expect(within(totals).queryByText(/До цели/)).not.toBeInTheDocument();
        expect(within(totals).queryByText(/меньше цели/)).not.toBeInTheDocument();
        expect(within(totals).getByText('Начислено 20 000 ₽')).toBeInTheDocument();
    });

    it('ставит просматриваемый месяц выше более ранних и не дублирует кнопки в коротком списке', async () => {
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok({
            ...ledger,
            contributors: ledger.contributors.map((person) => (
                person.userId === annaId
                    ? {
                        ...person,
                        months: [
                            {
                                month: '2026-11',
                                amountDue: 10000,
                                paid: 10000,
                                outstanding: 0,
                                status: 'paid' as const,
                                overdue: false,
                                dueOn: '2026-11-05',
                                waived: false,
                                payments: [],
                            },
                            ...person.months,
                        ],
                    }
                    : person
            )),
        }));
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        const anna = await screen.findByRole('article', { name: 'Анна' });
        const titles = within(anna).getAllByRole('heading', { level: 4 });
        expect(titles.map((node) => node.textContent)).toEqual(['декабрь 2026', 'ноябрь 2026']);
        expect(within(anna).getByRole('button', { name: 'Оплачено' })).toBeInTheDocument();
        expect(within(anna).getByRole('button', { name: 'Удалить ноябрь 2026, Анна' })).toBeInTheDocument();
        const people = screen.getByRole('list', { name: 'Кто в списке' });
        expect(within(people).queryByRole('button', { name: 'Оплачено' })).not.toBeInTheDocument();
        expect(within(people).queryByText('ноябрь 2026')).not.toBeInTheDocument();
    });
});
