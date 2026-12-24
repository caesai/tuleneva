/**
 * @file Админ видит несколько целей, общий котёл и доход.
 * Личных кнопок оплаты и месячной суммы на человека нет.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminRentPage } from '@/pages/AdminRentPage/AdminRentPage.tsx';
import { APIGetUsers } from '@/api/user.api.ts';
import {
    APIAddRentContributor,
    APICreateRentGoal,
    APIDeleteRentIncome,
    APIDeleteRentPayment,
    APIGetRentAdmin,
    APIRecordRentMovement,
    APIRemoveRentContributor,
    APIResetRentLedger,
    APIUpdateRentGoal,
} from '@/api/rent.api.ts';
import type { RentAdminResponse, RentGoalView } from '../../../shared/rentLedger.ts';

vi.mock('@/api/user.api.ts', () => ({
    APIGetUsers: vi.fn(),
}));

vi.mock('@/api/rent.api.ts', () => ({
    APIGetRentAdmin: vi.fn(),
    APICreateRentGoal: vi.fn(),
    APIUpdateRentGoal: vi.fn(),
    APIDeleteRentGoal: vi.fn(),
    APIAddRentContributor: vi.fn(),
    APIRemoveRentContributor: vi.fn(),
    APIDeleteRentPayment: vi.fn(),
    APIDeleteRentIncome: vi.fn(),
    APIRecordRentMovement: vi.fn(),
    APIResetRentLedger: vi.fn(),
}));

const annaId = 'a'.repeat(24);
const borisId = 'b'.repeat(24);
const guestId = 'c'.repeat(24);
const rentId = 'e'.repeat(24);
const gearId = 'f'.repeat(24);
const chargePaymentId = 'd'.repeat(24);
const incomePaymentId = '1'.repeat(24);

const rentGoal: RentGoalView = {
    id: rentId,
    title: 'Аренда',
    kind: 'permanent',
    main: true,
    openedMonth: '2026-12',
    retiredMonth: null,
    amounts: [{ amountRubles: 50000, effectiveMonth: '2026-12' }],
    sortOrder: 0,
};

const gearGoal: RentGoalView = {
    id: gearId,
    title: 'Оборудование',
    kind: 'oneoff',
    main: false,
    openedMonth: '2026-12',
    retiredMonth: null,
    amounts: [{ amountRubles: 20000, effectiveMonth: '2026-12' }],
    sortOrder: 1,
};

const ledger: RentAdminResponse = {
    currentMonth: '2026-12',
    nextMonth: '2027-01',
    ledgerStart: '2026-12',
    goals: [rentGoal],
    summary: {
        month: '2026-12',
        potRubles: 4000,
        goals: [],
        goalsTotalRubles: 0,
        incomeRubles: 0,
        stillNeededRubles: 0,
    },
    payments: [{
        id: chargePaymentId,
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
        },
        {
            userId: borisId,
            displayName: 'Борис',
            username: 'boris',
            active: true,
            deleted: false,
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
            { _id: guestId, first_name: 'Гость', role: 'guest' },
        ]));
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok(ledger));
        vi.mocked(APICreateRentGoal).mockResolvedValue(ok(ledger));
        vi.mocked(APIUpdateRentGoal).mockResolvedValue(ok(ledger));
        vi.mocked(APIDeleteRentPayment).mockResolvedValue(ok(ledger));
        vi.mocked(APIDeleteRentIncome).mockResolvedValue(ok(ledger));
        vi.mocked(APIRecordRentMovement).mockResolvedValue(ok(ledger));
        vi.mocked(APIResetRentLedger).mockResolvedValue(ok(ledger));
        vi.mocked(APIAddRentContributor).mockReset();
        vi.mocked(APIAddRentContributor).mockResolvedValue(ok(ledger));
        vi.mocked(APIRemoveRentContributor).mockReset();
        vi.mocked(APIRemoveRentContributor).mockResolvedValue(ok(ledger));
    });

    it('показывает прогресс аренды и не предлагает личную оплату', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        expect(screen.getByRole('link', { name: 'К разделам' })).toHaveAttribute('href', '/admin');
        expect(screen.queryByText('Загрузка…')).not.toBeInTheDocument();
        const totals = await screen.findByRole('region', { name: 'Итоги месяца' });
        expect(within(totals).getByText('4 000 ₽ из 50 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Доход 0 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('До целей ещё 46 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByRole('progressbar', { name: 'Аренда' })).toHaveAttribute('aria-valuenow', '4000');
        expect(within(totals).queryByRole('button', { name: 'Анна' })).not.toBeInTheDocument();
        expect(within(totals).queryByRole('button', { name: 'Борис' })).not.toBeInTheDocument();
        expect(within(screen.getByRole('button', { name: /^Участники/ })).getByText('2')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Оплачено' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Частично' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Списать' })).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Сумма в месяц, рубли')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Цели' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /^Платежи/ }));
        const log = screen.getByRole('region', { name: 'Платежи' });
        expect(within(log).getByText(/Борис/)).toBeInTheDocument();
        await user.click(within(log).getByRole('button', { name: /Удалить платёж 4 000 ₽, Борис/ }));
        await user.click(screen.getByRole('button', { name: 'Удалить платёж' }));
        expect(APIDeleteRentPayment).toHaveBeenCalledWith(borisId, '2026-12', chargePaymentId);
    });

    it('показывает доход, когда котёл закрыл все цели, и не переносит разовую на следующий месяц', async () => {
        const user = userEvent.setup();
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok({
            ...ledger,
            goals: [rentGoal, gearGoal],
            payments: [
                ...ledger.payments,
                {
                    id: incomePaymentId,
                    source: 'income',
                    month: '2026-12',
                    amountRubles: 76000,
                    paidOn: '2026-12-10T09:00:00.000Z',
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
        expect(within(totals).getByText('Доход 10 000 ₽')).toBeInTheDocument();
        expect(within(totals).getByText('Цели закрыты')).toBeInTheDocument();
        expect(within(totals).getByRole('progressbar', { name: 'Оборудование' })).toHaveAttribute('aria-valuenow', '20000');

        await user.click(screen.getByRole('button', { name: 'Следующий месяц' }));
        expect(within(totals).queryByRole('progressbar', { name: 'Оборудование' })).not.toBeInTheDocument();
        expect(within(totals).getByRole('progressbar', { name: 'Аренда' })).toHaveAttribute('aria-valuenow', '0');
        expect(within(totals).getByText('Доход 0 ₽')).toBeInTheDocument();
    });

    it('без целей не называет пришедшие деньги доходом', async () => {
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok({
            ...ledger,
            goals: [],
        }));
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        const totals = await screen.findByRole('region', { name: 'Итоги месяца' });
        expect(within(totals).getByText('Целей на этот месяц нет. Пришло 4 000 ₽.')).toBeInTheDocument();
        expect(within(totals).queryByRole('progressbar')).not.toBeInTheDocument();
        expect(within(totals).queryByText(/Доход/)).not.toBeInTheDocument();
    });

    it('сохраняет сумму аренды и добавляет разовую цель', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        await screen.findByRole('region', { name: 'Итоги месяца' });
        await user.click(screen.getByRole('button', { name: 'Цели' }));
        const goals = screen.getByRole('region', { name: 'Цели' });
        const rent = within(goals).getByRole('region', { name: 'Аренда' });
        await user.type(within(rent).getByLabelText('Новая сумма цели, рубли'), '55000');
        await user.click(within(rent).getByLabelText('С этого месяца'));
        await user.click(within(rent).getByRole('button', { name: 'Сохранить сумму' }));
        expect(APIUpdateRentGoal).toHaveBeenCalledWith(rentId, {
            amountRubles: 55000,
            effectiveMonth: '2026-12',
        });

        await user.type(within(goals).getByLabelText('Название цели'), 'Оборудование');
        await user.type(within(goals).getByLabelText('Сумма цели, рубли'), '20000');
        await user.click(within(goals).getByLabelText('Разовая'));
        await user.click(within(goals).getByRole('button', { name: 'Добавить цель' }));
        expect(APICreateRentGoal).toHaveBeenCalledWith({
            title: 'Оборудование',
            amountRubles: 20000,
            kind: 'oneoff',
            openedMonth: '2026-12',
        });
    });

    it('записывает платёж в общий котёл и добавляет участника без месячной суммы', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        await screen.findByRole('region', { name: 'Итоги месяца' });
        await user.click(screen.getByRole('button', { name: 'Отметить платёж' }));
        await user.selectOptions(screen.getByLabelText('Кто заплатил'), 'other');
        await user.type(screen.getByLabelText('Имя'), 'Пётр');
        await user.type(screen.getByLabelText('Сумма платежа, рубли'), '3000');
        await user.type(screen.getByLabelText('Заметка'), 'перевод');
        await user.click(screen.getByRole('button', { name: 'Записать платёж' }));
        expect(APIRecordRentMovement).toHaveBeenCalledWith({
            month: '2026-12',
            amountRubles: 3000,
            payerName: 'Пётр',
            note: 'перевод',
        });

        await user.click(screen.getByRole('button', { name: 'Добавить участника' }));
        await user.selectOptions(screen.getByLabelText('Кого добавить'), guestId);
        expect(screen.queryByLabelText('Списать текущий месяц')).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Добавить' }));
        expect(APIAddRentContributor).toHaveBeenCalledWith({ userId: guestId });

        await user.click(screen.getByRole('button', { name: /^Участники/ }));
        await user.click(screen.getByRole('button', { name: 'Анна' }));
        await user.click(screen.getByRole('button', { name: 'Убрать из списка' }));
        await user.click(screen.getByRole('button', { name: 'Убрать' }));
        expect(APIRemoveRentContributor).toHaveBeenCalledWith(annaId);
        expect(screen.queryByRole('button', { name: 'Стереть историю' })).not.toBeInTheDocument();
    });

    it('открывает участников общей карточкой пользователя', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        const totals = await screen.findByRole('region', { name: 'Итоги месяца' });
        expect(within(totals).queryByText('Участники')).not.toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Участники' })).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /^Участники/ }));
        const people = screen.getByRole('region', { name: 'Участники' });
        const anna = within(people).getByRole('button', { name: 'Анна' });
        expect(anna).toHaveAttribute('aria-haspopup', 'dialog');
        expect(within(anna).getByText('Анна')).toBeInTheDocument();
        expect(within(anna).getByText('Пользователь')).toBeInTheDocument();
        expect(within(anna).getByText('@anna')).toBeInTheDocument();
        expect(within(anna).getByText('А')).toBeInTheDocument();
        expect(within(people).getByRole('button', { name: 'Борис' })).toBeInTheDocument();

        await user.click(anna);
        expect(screen.getByRole('button', { name: 'Убрать из списка' })).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Участники' })).not.toBeInTheDocument();
    });

    it('в пустом списке участников нет счётчика', async () => {
        const user = userEvent.setup();
        vi.mocked(APIGetRentAdmin).mockResolvedValue(ok({
            ...ledger,
            contributors: [],
        }));
        render(
            <MemoryRouter>
                <AdminRentPage />
            </MemoryRouter>,
        );

        await screen.findByRole('region', { name: 'Итоги месяца' });
        const peopleButton = screen.getByRole('button', { name: 'Участники' });
        expect(within(peopleButton).queryByText('0')).not.toBeInTheDocument();
        await user.click(peopleButton);
        expect(screen.getByText('В списке участников пока никого.')).toBeInTheDocument();
    });
});
