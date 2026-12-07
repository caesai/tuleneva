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
        vi.mocked(APIAddRentContributor).mockResolvedValue(ok(ledger));
        vi.mocked(APIRemoveRentContributor).mockReset();
        vi.mocked(APIRemoveRentContributor).mockResolvedValue(ok(ledger));
    });

    it('показывает обоих платящих и отмечает полную, частичную оплату и списание', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        expect(screen.getByRole('link', { name: 'К разделам' })).toHaveAttribute('href', '/admin');
        const totals = await screen.findByRole('region', { name: 'Итоги месяца' });
        expect(screen.queryByText('Деньги за аренду студии за выбранный месяц.')).not.toBeInTheDocument();
        expect(screen.queryByText(/Часы репетиций на сумму не влияют/)).not.toBeInTheDocument();
        expect(screen.queryByRole('article', { name: 'Анна' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Оплачено' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Доля каждого' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Кто делит долю' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Аренда студии целиком' })).not.toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Доля каждого' })).not.toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Платежи' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Цель' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Добавить участника' })).toBeInTheDocument();
        expect(within(totals).getByText('4 000 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(within(totals).queryByText(/Пришло/)).not.toBeInTheDocument();
        expect(within(totals).queryByText(/^цель /)).not.toBeInTheDocument();
        expect(within(totals).queryByText('цель ещё не задана')).not.toBeInTheDocument();
        expect(within(totals).getByText('До цели ещё 46 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByRole('progressbar', { name: 'Пришло к цели' })).toHaveAttribute('aria-valuenow', '4000');
        expect(within(totals).queryByText('По долям')).not.toBeInTheDocument();
        expect(within(totals).queryByText('Начислено 20 000 ₽')).not.toBeInTheDocument();
        expect(within(totals).queryByText('Начислено меньше цели на 30 000 ₽')).not.toBeInTheDocument();
        expect(within(totals).queryByText('Принято 4 000 ₽')).not.toBeInTheDocument();
        expect(within(totals).queryByText('Осталось по долям 16 000 ₽')).not.toBeInTheDocument();
        expect(within(totals).queryByText('Просрочено 6 000 ₽')).not.toBeInTheDocument();
        expect(within(totals).queryByRole('img', { name: /По долям/ })).not.toBeInTheDocument();
        expect(within(totals).queryByText(/пришли не из списка/)).not.toBeInTheDocument();
        const people = within(totals).getByRole('list', { name: 'Кто в списке' });
        const peopleRows = within(people).getAllByRole('listitem');
        expect(peopleRows.map((row) => row.textContent)).toEqual([
            expect.stringContaining('Борис'),
            expect.stringContaining('Анна'),
        ]);
        expect(peopleRows[0]).toHaveTextContent('6 000 ₽');
        expect(within(people).queryByRole('button', { name: 'Оплачено' })).not.toBeInTheDocument();
        expect(within(people).queryByRole('button', { name: 'Частично' })).not.toBeInTheDocument();

        await user.click(within(people).getByRole('button', { name: /Анна/ }));
        const anna = screen.getByRole('article', { name: 'Анна' });
        expect(within(anna).getByText('К оплате')).toBeInTheDocument();
        expect(within(anna).getByRole('region', { name: 'Сумма' })).toBeInTheDocument();
        expect(within(anna).getByText('Сумма')).toBeInTheDocument();
        expect(within(anna).queryByText('Доля')).not.toBeInTheDocument();
        expect(within(anna).queryByText('Одинаковая сумма с каждого человека в списке.')).not.toBeInTheDocument();
        expect(within(anna).queryByText(/с человека/)).not.toBeInTheDocument();
        expect(within(anna).queryByText('Сумма ещё не задана. Пока её нет, начислений нет.')).not.toBeInTheDocument();
        expect(within(anna).getByRole('button', { name: 'Убрать из списка' })).toBeInTheDocument();
        await user.click(within(anna).getByRole('button', { name: 'Оплачено' }));
        await waitFor(() => {
            expect(APIRecordRentPayment).toHaveBeenCalledWith(annaId, '2026-12', 10000);
        });
        await user.click(screen.getByRole('button', { name: 'Закрыть' }));

        await user.click(within(people).getByRole('button', { name: /Борис/ }));
        const boris = screen.getByRole('article', { name: 'Борис' });
        expect(within(boris).getByText('Частично, просрочено')).toBeInTheDocument();
        await user.click(within(boris).getByRole('button', { name: 'Частично' }));
        await user.type(screen.getByLabelText('Сколько приняли, ₽'), '1000');
        await user.click(screen.getByRole('button', { name: 'Записать' }));
        await waitFor(() => {
            expect(APIRecordRentPayment).toHaveBeenCalledWith(borisId, '2026-12', 1000);
        });

        await user.click(within(screen.getByRole('article', { name: 'Борис' })).getByRole('button', { name: 'Списать' }));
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

        await user.click(await screen.findByRole('button', { name: 'Цель' }));
        const target = screen.getByRole('region', { name: 'Аренда студии целиком' });
        await user.click(within(target).getByRole('radio', { name: 'С этого месяца' }));
        await user.type(within(target).getByLabelText('Цель аренды студии, рубли'), '48000');
        await user.click(within(target).getByRole('button', { name: 'Сохранить цель' }));
        await waitFor(() => {
            expect(APISetRentTarget).toHaveBeenCalledWith({
                amountRubles: 48000,
                effectiveMonth: '2026-12',
            });
        });
        expect(screen.queryByRole('region', { name: 'Аренда студии целиком' })).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /Борис/ }));
        const boris = screen.getByRole('article', { name: 'Борис' });
        await user.click(within(boris).getByRole('button', { name: 'Удалить платёж 4 000 ₽' }));
        await user.click(screen.getByRole('button', { name: 'Удалить платёж' }));
        await waitFor(() => {
            expect(APIDeleteRentPayment).toHaveBeenCalledWith(borisId, '2026-12', paymentId);
        });
        await user.click(screen.getByRole('button', { name: 'Закрыть' }));

        await user.click(screen.getByRole('button', { name: /Анна/ }));
        const anna = screen.getByRole('article', { name: 'Анна' });
        await user.click(within(anna).getByRole('button', { name: 'Удалить декабрь 2026, Анна' }));
        await user.click(screen.getByRole('button', { name: 'Да, удалить' }));
        await waitFor(() => {
            expect(APIDeleteRentMonth).toHaveBeenCalledWith(annaId, '2026-12');
        });

        await user.click(within(screen.getByRole('article', { name: 'Анна' })).getByRole('button', { name: 'Убрать из списка' }));
        await user.click(screen.getByRole('button', { name: 'Оставить историю' }));
        await waitFor(() => {
            expect(APIRemoveRentContributor).toHaveBeenCalledWith(annaId, { eraseHistory: false });
        });

        await user.click(screen.getByRole('button', { name: /Борис/ }));
        await user.click(within(screen.getByRole('article', { name: 'Борис' })).getByRole('button', { name: 'Убрать из списка' }));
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

        await user.click(await screen.findByRole('button', { name: /^Платежи/ }));
        const payments = screen.getByRole('region', { name: 'Платежи' });
        expect(within(payments).getByText(/Борис ·/)).toBeInTheDocument();
        expect(within(payments).getByText('4 000 ₽')).toBeInTheDocument();
        expect(within(payments).queryByText(/Если доля за этот месяц/)).not.toBeInTheDocument();
        expect(within(payments).queryByText(/входит в приход месяца/)).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Предыдущий месяц' })).toBeDisabled();
        expect(within(payments).queryByRole('button', { name: 'Записать платёж' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Закрыть' }));

        await user.click(screen.getByRole('button', { name: 'Следующий месяц' }));
        const january = screen.getByRole('region', { name: 'Итоги месяца' });
        expect(within(january).getByRole('heading', { name: 'январь 2027' })).toBeInTheDocument();
        expect(within(january).getByText('0 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(within(january).queryByText(/Пришло/)).not.toBeInTheDocument();
        expect(within(january).getByText('До цели ещё 50 000 ₽')).toBeInTheDocument();
        expect(within(january).getByText('В этом месяце в списке никого.')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Платежи' }));
        expect(screen.getByText('За этот месяц платежей нет.')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Закрыть' }));

        await user.click(screen.getByRole('button', { name: 'Предыдущий месяц' }));
        expect(within(screen.getByRole('region', { name: 'Итоги месяца' })).getByRole('heading', { name: 'декабрь 2026' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Отметить платёж' }));
        const mark = screen.getByRole('region', { name: 'Отметить платёж' });
        await user.selectOptions(within(mark).getByRole('combobox', { name: 'Кто заплатил' }), 'other');
        await user.type(within(mark).getByLabelText('Имя'), 'Пётр');
        await user.type(within(mark).getByLabelText('Сумма платежа, рубли'), '3000');
        await user.type(within(mark).getByLabelText('Заметка'), 'на карту');
        expect(within(mark).getByLabelText('Дата платежа')).toHaveValue('');
        await user.click(within(mark).getByRole('button', { name: 'Записать платёж' }));
        await waitFor(() => {
            expect(APIRecordRentMovement).toHaveBeenCalledWith({
                month: '2026-12',
                amountRubles: 3000,
                payerName: 'Пётр',
                note: 'на карту',
            });
        });
        expect(screen.getByText('7 000 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(screen.getByText('До цели ещё 43 000 ₽')).toBeInTheDocument();
        expect(screen.queryByText(/пришли не из списка/)).not.toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Отметить платёж' })).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /^Платежи/ }));
        expect(screen.getByText('на карту')).toBeInTheDocument();

        vi.mocked(APIDeleteRentIncome).mockResolvedValue(ok(ledger));
        await user.click(screen.getByRole('button', { name: 'Удалить платёж 3 000 ₽, Пётр' }));
        await user.click(screen.getByRole('button', { name: 'Удалить платёж' }));
        await waitFor(() => {
            expect(APIDeleteRentIncome).toHaveBeenCalledWith(incomeId);
        });
        await user.click(screen.getByRole('button', { name: 'Закрыть' }));

        await user.click(screen.getByRole('button', { name: 'Отметить платёж' }));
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
        expect(within(totals).queryByText('цель 20 000 ₽')).not.toBeInTheDocument();
        expect(within(totals).getByText('4 000 ₽ из 20 000 ₽')).toBeInTheDocument();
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
        expect(within(totals).getByText('64 000 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(within(totals).queryByText(/Пришло/)).not.toBeInTheDocument();
        expect(within(totals).getByText('Больше цели на 14 000 ₽')).toBeInTheDocument();
        expect(within(totals).queryByText(/пришли не из списка/)).not.toBeInTheDocument();
        expect(within(totals).queryByText('Принято 4 000 ₽')).not.toBeInTheDocument();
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
        expect(within(totals).queryByText('цель ещё не задана')).not.toBeInTheDocument();
        expect(within(totals).queryByText(/Пришло/)).not.toBeInTheDocument();
        expect(within(totals).getByText('4 000 ₽')).toBeInTheDocument();
        expect(within(totals).queryByRole('progressbar')).not.toBeInTheDocument();
        expect(within(totals).queryByText(/До цели/)).not.toBeInTheDocument();
        expect(within(totals).queryByText(/меньше цели/)).not.toBeInTheDocument();
        expect(within(totals).queryByText('Начислено 20 000 ₽')).not.toBeInTheDocument();
        expect(within(totals).queryByText('По долям')).not.toBeInTheDocument();
    });

    it('ставит просматриваемый месяц выше более ранних и не дублирует кнопки в коротком списке', async () => {
        const user = userEvent.setup();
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

        await user.click(await screen.findByRole('button', { name: /Анна/ }));
        const anna = screen.getByRole('article', { name: 'Анна' });
        const titles = within(anna).getAllByRole('heading', { level: 4 });
        expect(titles.map((node) => node.textContent)).toEqual(['декабрь 2026', 'ноябрь 2026']);
        expect(within(anna).getByRole('button', { name: 'Оплачено' })).toBeInTheDocument();
        expect(within(anna).getByRole('button', { name: 'Удалить ноябрь 2026, Анна' })).toBeInTheDocument();
        const people = screen.getByRole('list', { name: 'Кто в списке' });
        expect(within(people).queryByRole('button', { name: 'Оплачено' })).not.toBeInTheDocument();
        expect(within(people).queryByText('ноябрь 2026')).not.toBeInTheDocument();
    });

    it('сохраняет долю с карточки человека и добавляет участника тем же запросом', async () => {
        const user = userEvent.setup();
        const guestId = 'c'.repeat(24);
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        await user.click(await screen.findByRole('button', { name: /Анна/ }));
        const anna = screen.getByRole('article', { name: 'Анна' });
        expect(within(anna).getByRole('button', { name: 'Оплачено' })).toBeInTheDocument();
        expect(within(anna).getByRole('button', { name: 'Частично' })).toBeInTheDocument();
        expect(within(anna).getByRole('button', { name: 'Списать' })).toBeInTheDocument();
        expect(within(anna).getByRole('button', { name: 'Удалить декабрь 2026, Анна' })).toBeInTheDocument();
        await user.click(within(anna).getByRole('radio', { name: 'С этого месяца' }));
        await user.type(within(anna).getByLabelText('Сумма в месяц, рубли'), '12000');
        await user.click(within(anna).getByRole('button', { name: 'Сохранить' }));
        await waitFor(() => {
            expect(APISetRentRate).toHaveBeenCalledWith({
                amountRubles: 12000,
                effectiveMonth: '2026-12',
            });
        });
        expect(within(anna).getByText('Сумма сохранена.')).toBeInTheDocument();
        expect(screen.getByRole('dialog', { name: 'Анна' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Закрыть' }));
        await user.click(screen.getByRole('button', { name: 'Добавить участника' }));
        const add = screen.getByRole('region', { name: 'Добавить участника' });
        expect(within(add).queryByRole('button', { name: 'Убрать из списка' })).not.toBeInTheDocument();
        expect(within(add).queryByRole('region', { name: 'Сумма' })).not.toBeInTheDocument();
        await user.selectOptions(within(add).getByRole('combobox', { name: 'Кого добавить' }), guestId);
        await user.click(within(add).getByRole('checkbox', { name: 'Списать текущий месяц' }));
        await user.click(within(add).getByRole('button', { name: 'Добавить' }));
        await waitFor(() => {
            expect(APIAddRentContributor).toHaveBeenCalledWith({
                userId: guestId,
                waiveCurrentMonth: true,
            });
        });
        expect(screen.queryByRole('region', { name: 'Добавить участника' })).not.toBeInTheDocument();
    });

    it('без сохранённой доли просит сумму в окне добавления', async () => {
        const user = userEvent.setup();
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok({
            ...ledger,
            rate: null,
            rates: [],
        }));
        vi.mocked(APISetRentRate).mockImplementation(async (body) => ok({
            ledger: {
                ...ledger,
                rate: { amountRubles: body.amountRubles, effectiveMonth: body.effectiveMonth },
                rates: [{ amountRubles: body.amountRubles, effectiveMonth: body.effectiveMonth }],
            },
            updatedCharges: 0,
            keptCharges: 0,
        }));
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        expect(screen.queryByRole('button', { name: 'Доля каждого' })).not.toBeInTheDocument();
        await user.click(await screen.findByRole('button', { name: 'Добавить участника' }));
        const add = screen.getByRole('region', { name: 'Добавить участника' });
        expect(within(add).getByText('Сначала сохраните сумму.')).toBeInTheDocument();
        expect(within(add).getByRole('region', { name: 'Сумма' })).toBeInTheDocument();
        expect(within(add).queryByText('Доля')).not.toBeInTheDocument();
        expect(within(add).queryByText('Одинаковая сумма с каждого человека в списке.')).not.toBeInTheDocument();
        expect(within(add).queryByText('Сумма ещё не задана. Пока её нет, начислений нет.')).not.toBeInTheDocument();
        expect(within(add).queryByRole('combobox', { name: 'Кого добавить' })).not.toBeInTheDocument();
        await user.type(within(add).getByLabelText('Сумма в месяц, рубли'), '8000');
        await user.click(within(add).getByRole('button', { name: 'Сохранить' }));
        await waitFor(() => {
            expect(APISetRentRate).toHaveBeenCalledWith({
                amountRubles: 8000,
                effectiveMonth: '2026-12',
            });
        });
        expect(within(screen.getByRole('region', { name: 'Добавить участника' })).getByRole('combobox', { name: 'Кого добавить' })).toBeInTheDocument();
    });
});
