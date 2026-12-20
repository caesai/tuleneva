/**
 * @file Тесты страницы администратора {@link AdminPage}.
 *
 * Проверяют:
 * - матрицу ролей в селекте (нет `super_admin` для гостя при админе);
 * - корректное отображение веб-ссылки при `allowedProviders: ['web']`;
 * - отсутствие цикла повторных запросов при нестабильной ссылке `user`
 *   из мок-хука `useAuth` (регрессия на identity-loop в `useEffect`);
 * - живые ссылки и историю инвайтов на светлой карточке без `--tg-theme-*`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminPage } from '@/pages/AdminPage/AdminPage.tsx';
import {
    APIGenerateInvite,
    APIGetInviteHistory,
    APIGetUsers,
    APIRevokeInvite,
    APIUpdateUserRole,
} from '@/api/user.api.ts';

const adminCss = readFileSync(
    path.resolve(process.cwd(), 'src/pages/AdminPage/AdminPage.module.css'),
    'utf8',
);

const mockNavigate = vi.fn();

vi.mock('react-router-dom', async () => {
    const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
    return { ...actual, useNavigate: () => mockNavigate };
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

vi.mock('@/api/user.api.ts', () => ({
    APIGetUsers: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [
            { _id: 'g1', first_name: 'Guest', role: 'guest' },
            { _id: 'sa1', first_name: 'Super', role: 'super_admin' },
        ],
    }),
    APIUpdateUserRole: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({}),
    }),
    APIDeleteUser: vi.fn(),
    APIGenerateInvite: vi.fn().mockImplementation(async (body: { allowedProviders: string[]; multiUse?: boolean }) => ({
        ok: true,
        json: async () => ({
            code: 'abc',
            inviteLink: 'https://t.me/bot?startapp=abc',
            telegramInviteLink: 'https://t.me/bot?startapp=abc',
            webInviteLink: 'https://test.example/?invite=abc',
            allowedProviders: body.allowedProviders,
            multiUse: body.multiUse,
        }),
    })),
    APIRevokeInvite: vi.fn().mockResolvedValue({ ok: true, json: async () => ({ revoked: true }) }),
    APIGetInviteHistory: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ live: [], history: [] }),
    }),
    APIGetUserRoleLog: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ entries: [] }),
    }),
    APISetUserEmailLogin: vi.fn(),
}));

describe('AdminPage', () => {
    beforeEach(() => {
        mockNavigate.mockClear();
        vi.mocked(APIGetUsers).mockClear();
        vi.mocked(APIGetInviteHistory).mockClear();
        vi.mocked(APIGetInviteHistory).mockResolvedValue({
            ok: true,
            json: async () => ({ live: [], history: [] }),
        } as Response);
    });

    it('возвращает к разделам админки, без прежних ссылок на аренду и брони', async () => {
        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        );

        expect(screen.getByRole('link', { name: 'К разделам' })).toHaveAttribute('href', '/admin');
        expect(screen.queryByRole('link', { name: 'Аренда студии' })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Статистика броней' })).not.toBeInTheDocument();
        const guestName = await screen.findByText('Guest');
        const guestCard = guestName.closest('article');
        expect(guestCard).not.toBeNull();
        expect(within(guestCard as HTMLElement).getByText('Гость')).toBeInTheDocument();
        expect(within(guestCard as HTMLElement).getByText('без username')).toBeInTheDocument();
        expect(within(guestCard as HTMLElement).getByRole('button', { name: 'Действия Guest' })).toBeInTheDocument();
    });

    it('повторяет список пользователей один раз после 403', async () => {
        vi.mocked(APIGetUsers)
            .mockResolvedValueOnce({
                ok: false,
                status: 403,
                json: async () => ({ message: 'Access denied' }),
            } as Response)
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => [
                    { _id: 'g1', first_name: 'Guest', role: 'guest' },
                ],
            } as Response);

        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Guest')).toBeInTheDocument();
        expect(APIGetUsers).toHaveBeenCalledTimes(2);
    });

    it('does not refetch users on unstable useAuth identity (no render loop)', async () => {
        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Guest')).toBeInTheDocument();
        await new Promise((resolve) => setTimeout(resolve, 50));
        await waitFor(() => {
            expect(APIGetUsers).toHaveBeenCalledTimes(1);
        });
    });

    it('admin role select does not offer super_admin for guest', async () => {
        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Guest')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Действия Guest' }));
        const select = screen.getByRole('combobox', { name: 'Роль Guest' });
        const options = within(select).getAllByRole('option').map((o) => o.textContent);
        expect(options).not.toContain('Супер администратор');
    });

    it('asks before changing a role', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Guest')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Действия Guest' }));
        await user.selectOptions(screen.getByRole('combobox', { name: 'Роль Guest' }), 'user');
        expect(APIUpdateUserRole).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Назначить' }));
        expect(APIUpdateUserRole).toHaveBeenCalledWith('g1', 'user');
    });

    it('shows web invite link only when web is in allowedProviders', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Управление пользователями')).toBeInTheDocument();
        await user.click(screen.getByText('Пригласить пользователя'));
        await user.click(screen.getByRole('checkbox', { name: /Telegram Mini App/i }));
        await user.click(await screen.findByText('Сгенерировать ссылку'));

        expect(screen.getByDisplayValue('https://test.example/?invite=abc')).toBeInTheDocument();
        expect(screen.queryByDisplayValue('https://t.me/bot?startapp=abc')).not.toBeInTheDocument();
    });

    it('shared chat invite is multi-use and can be revoked', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Управление пользователями')).toBeInTheDocument();
        await user.click(screen.getByText('Пригласить пользователя'));
        await user.click(screen.getByRole('checkbox', { name: /общего чата/i }));
        await user.click(await screen.findByText('Сгенерировать ссылку'));

        expect(APIGenerateInvite).toHaveBeenCalledWith(
            expect.objectContaining({ multiUse: true, initialRole: 'user' }),
        );
        await user.click(screen.getByRole('button', { name: 'Закрыть ссылку' }));
        expect(APIRevokeInvite).toHaveBeenCalledWith('abc');
        expect(await screen.findByText(/Ссылка закрыта/)).toBeInTheDocument();
    });

    it('shows live invite links and archived history with the original Russian copy', async () => {
        vi.mocked(APIGetInviteHistory).mockResolvedValue({
            ok: true,
            json: async () => ({
                live: [{
                    code: '08a4db2cffff',
                    multiUse: false,
                    useCount: 0,
                    expiresAt: '2026-12-21T00:00:00.000Z',
                    usedAt: null,
                    revokedAt: null,
                }],
                history: [{
                    code: 'oldcode99aa',
                    multiUse: true,
                    useCount: 2,
                    expiresAt: '2026-12-01T00:00:00.000Z',
                    usedAt: '2026-12-02T00:00:00.000Z',
                    revokedAt: null,
                }],
            }),
        } as Response);

        render(
            <MemoryRouter>
                <AdminPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Живые ссылки')).toBeInTheDocument();
        expect(screen.getByText('08a4db2c…')).toBeInTheDocument();
        expect(screen.getByText('одноразовая')).toBeInTheDocument();
        expect(screen.getByText(`до ${new Date('2026-12-21T00:00:00.000Z').toLocaleDateString('ru-RU')}`)).toBeInTheDocument();
        expect(screen.getByText('История')).toBeInTheDocument();
        expect(screen.getByText('oldcode9…')).toBeInTheDocument();
        expect(screen.getByText('использована')).toBeInTheDocument();
    });

    it('keeps invite cards and related admin surfaces on the light palette', () => {
        expect(adminCss).not.toMatch(/var\(--tg-theme-/);
        expect(adminCss).toMatch(/\.inviteHistory\s*\{[^}]*background:\s*#fff/s);
        expect(adminCss).toMatch(/\.inviteHistory\s*\{[^}]*color:\s*#111/s);
        expect(adminCss).toMatch(/\.inviteHistoryTitle\s*\{[^}]*color:\s*#111/s);
        expect(adminCss).toMatch(/\.inviteModal\s*\{[^}]*color:\s*#111/s);
        expect(adminCss).toMatch(/\.error\s*\{[^}]*color:\s*#8f2d2d/s);
    });
});
