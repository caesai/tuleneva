/**
 * @file Строка пользователя на /admin/users: меню, журнал ролей и форма почты.
 * Закрытие и переход на другую строку не должны оставлять чужую панель открытой.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminPage } from '@/pages/AdminPage/AdminPage.tsx';
import {
    APIGetInviteHistory,
    APIGetUserRoleLog,
    APIGetUsers,
    APISetUserEmailLogin,
    APIUpdateUserRole,
} from '@/api/user.api.ts';

vi.mock('react-router-dom', async () => {
    const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
    return { ...actual, useNavigate: () => vi.fn() };
});

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => ({
        authStatus: 'authenticated',
        isAuthenticated: true,
        isLoading: false,
        user: {
            _id: 'admin-1',
            first_name: 'Admin',
            role: 'admin',
        },
    }),
}));

vi.mock('@/hooks/useWebSocket.ts', () => ({
    useWebSocket: () => ({
        isConnected: false,
        lastMessage: null,
        reconnect: vi.fn(),
        disconnect: vi.fn(),
    }),
}));

vi.mock('@/config/emailAuthUi.ts', () => ({
    EMAIL_AUTH_UI_ENABLED: true,
    shouldShowEmailLinkForm: () => false,
}));

vi.mock('@/api/user.api.ts', () => ({
    APIGetUsers: vi.fn(),
    APIUpdateUserRole: vi.fn(),
    APIDeleteUser: vi.fn(),
    APIGenerateInvite: vi.fn(),
    APIRevokeInvite: vi.fn(),
    APIGetInviteHistory: vi.fn(),
    APIGetUserRoleLog: vi.fn(),
    APISetUserEmailLogin: vi.fn(),
}));

const users = [
    { _id: 'g1', first_name: 'Guest', role: 'guest' },
    { _id: 'u2', first_name: 'Player', role: 'user' },
    { _id: 'sa1', first_name: 'Super', role: 'super_admin' },
];

/**
 * Карточка человека по имени в списке.
 * @param name Имя на карточке
 * @returns article строки
 */
const cardByName = (name: string): HTMLElement => {
    const node = screen.getByText(name).closest('article');
    if (!node) {
        throw new Error(`Нет карточки ${name}`);
    }
    return node;
};

/**
 * Рендерит /admin/users и ждёт список.
 */
const renderUsers = async () => {
    render(
        <MemoryRouter>
            <AdminPage />
        </MemoryRouter>,
    );
    expect(await screen.findByText('Guest')).toBeInTheDocument();
};

describe('AdminPage user row panels', () => {
    beforeEach(() => {
        vi.spyOn(window, 'alert').mockImplementation(() => {});
        vi.mocked(APIGetUsers).mockClear();
        vi.mocked(APIGetUserRoleLog).mockClear();
        vi.mocked(APIUpdateUserRole).mockClear();
        vi.mocked(APISetUserEmailLogin).mockClear();
        vi.mocked(APIGetUsers).mockResolvedValue({
            ok: true,
            json: async () => users,
        } as Response);
        vi.mocked(APIGetInviteHistory).mockResolvedValue({
            ok: true,
            json: async () => ({ live: [], history: [] }),
        } as Response);
        vi.mocked(APIGetUserRoleLog).mockImplementation(async (userId: string) => ({
            ok: true,
            json: async () => ({
                entries: userId === 'g1'
                    ? [{
                        id: 'log-g1',
                        fromRole: 'guest',
                        toRole: 'user',
                        createdAt: '2026-01-02T12:00:00.000Z',
                    }]
                    : [{
                        id: 'log-u2',
                        fromRole: 'user',
                        toRole: 'guest',
                        createdAt: '2026-01-03T12:00:00.000Z',
                    }],
            }),
        } as Response));
        vi.mocked(APIUpdateUserRole).mockResolvedValue({
            ok: true,
            json: async () => ({}),
        } as Response);
        vi.mocked(APISetUserEmailLogin).mockResolvedValue({
            ok: true,
            json: async () => ({
                _id: 'g1',
                first_name: 'Guest',
                role: 'guest',
                emailLogin: 'guest@example.com',
                pendingConfirmation: true,
            }),
        } as Response);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('opens the overflow menu and closes it on a second click', async () => {
        const user = userEvent.setup();
        await renderUsers();

        expect(screen.queryByRole('combobox', { name: 'Роль Guest' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Действия Guest' }));

        const guestCard = cardByName('Guest');
        expect(within(guestCard).getByRole('combobox', { name: 'Роль Guest' })).toBeInTheDocument();
        expect(within(guestCard).getByRole('button', { name: 'Журнал' })).toBeInTheDocument();
        expect(within(guestCard).getByRole('button', { name: 'Почта' })).toBeInTheDocument();
        expect(within(guestCard).getByRole('button', { name: 'Удалить' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Действия Guest' }));
        expect(screen.queryByRole('combobox', { name: 'Роль Guest' })).not.toBeInTheDocument();
    });

    it('opens the role log for the chosen row and hides the previous log when switching rows', async () => {
        const user = userEvent.setup();
        await renderUsers();

        await user.click(screen.getByRole('button', { name: 'Действия Guest' }));
        await user.click(screen.getByRole('button', { name: 'Журнал' }));

        expect(await screen.findByText('Смены ролей')).toBeInTheDocument();
        expect(await screen.findByText(/Гость → Пользователь/)).toBeInTheDocument();
        expect(APIGetUserRoleLog).toHaveBeenCalledWith('g1');
        expect(screen.getByRole('button', { name: 'Скрыть журнал' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Действия Player' }));
        expect(screen.queryByRole('combobox', { name: 'Роль Guest' })).not.toBeInTheDocument();
        expect(within(cardByName('Guest')).getByText('Смены ролей')).toBeInTheDocument();

        await user.click(within(cardByName('Player')).getByRole('button', { name: 'Журнал' }));
        expect(await screen.findByText(/Пользователь → Гость/)).toBeInTheDocument();
        expect(screen.queryByText(/Гость → Пользователь/)).not.toBeInTheDocument();
        expect(within(cardByName('Guest')).queryByText('Смены ролей')).not.toBeInTheDocument();
        expect(within(cardByName('Player')).getByText('Смены ролей')).toBeInTheDocument();
        expect(APIGetUserRoleLog).toHaveBeenCalledWith('u2');

        await user.click(within(cardByName('Player')).getByRole('button', { name: 'Скрыть журнал' }));
        expect(screen.queryByText('Смены ролей')).not.toBeInTheDocument();
    });

    it('opens the email form, then moves it to another row without leaving the first form open', async () => {
        const user = userEvent.setup();
        await renderUsers();

        await user.click(screen.getByRole('button', { name: 'Действия Guest' }));
        await user.click(screen.getByRole('button', { name: 'Почта' }));

        const guestCard = cardByName('Guest');
        expect(within(guestCard).getByRole('button', { name: 'Отправить ссылку на почту' })).toBeInTheDocument();
        expect(within(guestCard).getByLabelText('Почта')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Скрыть почту' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Действия Player' }));
        expect(within(cardByName('Guest')).getByRole('button', { name: 'Отправить ссылку на почту' })).toBeInTheDocument();
        expect(screen.queryByRole('combobox', { name: 'Роль Guest' })).not.toBeInTheDocument();

        await user.click(within(cardByName('Player')).getByRole('button', { name: 'Почта' }));
        expect(within(cardByName('Guest')).queryByRole('button', { name: 'Отправить ссылку на почту' })).not.toBeInTheDocument();
        expect(within(cardByName('Player')).getByRole('button', { name: 'Отправить ссылку на почту' })).toBeInTheDocument();

        await user.click(within(cardByName('Player')).getByRole('button', { name: 'Скрыть почту' }));
        expect(screen.queryByRole('button', { name: 'Отправить ссылку на почту' })).not.toBeInTheDocument();
    });

    it('saves email from the open form and closes that form', async () => {
        const user = userEvent.setup();
        await renderUsers();

        await user.click(screen.getByRole('button', { name: 'Действия Guest' }));
        await user.click(screen.getByRole('button', { name: 'Почта' }));
        await user.type(screen.getByLabelText('Почта'), 'guest@example.com');
        await user.type(screen.getByLabelText('Пароль'), 'password1');
        await user.click(screen.getByRole('button', { name: 'Отправить ссылку на почту' }));

        await waitFor(() => {
            expect(APISetUserEmailLogin).toHaveBeenCalledWith('g1', 'guest@example.com', 'password1');
        });
        expect(window.alert).toHaveBeenCalledWith('На почту отправлена ссылка для подтверждения.');
        expect(screen.queryByRole('button', { name: 'Отправить ссылку на почту' })).not.toBeInTheDocument();
    });

    it('reloads the open role log after a role change', async () => {
        const user = userEvent.setup();
        await renderUsers();

        await user.click(screen.getByRole('button', { name: 'Действия Guest' }));
        await user.click(screen.getByRole('button', { name: 'Журнал' }));
        expect(await screen.findByText(/Гость → Пользователь/)).toBeInTheDocument();
        expect(APIGetUserRoleLog).toHaveBeenCalledTimes(1);

        await user.selectOptions(screen.getByRole('combobox', { name: 'Роль Guest' }), 'user');
        await user.click(screen.getByRole('button', { name: 'Назначить' }));

        await waitFor(() => {
            expect(APIUpdateUserRole).toHaveBeenCalledWith('g1', 'user');
        });
        await waitFor(() => {
            expect(APIGetUserRoleLog).toHaveBeenCalledTimes(2);
        });
        expect(within(cardByName('Guest')).getByText('Смены ролей')).toBeInTheDocument();
    });
});
