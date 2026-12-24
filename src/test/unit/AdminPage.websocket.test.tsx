/**
 * @file Живые WebSocket-события на `/admin/users`: бронь не должна
 * перерисовывать список, `users_update` по-прежнему тихо перечитывает пользователей.
 */
import { Profiler, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WebSocketProvider } from '@/contexts/WebSocketContext.tsx';
import { AdminPage } from '@/pages/AdminPage/AdminPage.tsx';
import { APIGetInviteHistory, APIGetUsers } from '@/api/user.api.ts';
import type { WebSocketMessage } from '@/hooks/useWebSocket.ts';
import {
    installMockWebSocket,
    latestMockWebSocket,
} from '@/test/helpers/mockWebSocket.ts';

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

vi.mock('@/api/user.api.ts', () => ({
    APIGetUsers: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [
            { _id: 'g1', first_name: 'Guest', role: 'guest' },
        ],
    }),
    APIUpdateUserRole: vi.fn(),
    APIDeleteUser: vi.fn(),
    APIGenerateInvite: vi.fn(),
    APIRevokeInvite: vi.fn(),
    APIGetInviteHistory: vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ live: [], history: [] }),
    }),
    APIGetUserRoleLog: vi.fn(),
    APISetUserEmailLogin: vi.fn(),
}));

/**
 * Считает коммиты страницы пользователей.
 * @param props.onCommit Колбэк после commit
 * @param props.children Дерево
 * @returns Profiler
 */
const CommitCounter = ({
    onCommit,
    children,
}: {
    onCommit: () => void;
    children: ReactNode;
}) => (
    <Profiler id="admin-users" onRender={onCommit}>
        {children}
    </Profiler>
);

/**
 * Рендерит админку пользователей внутри настоящего WS-провайдера.
 * @param onCommit Счётчик коммитов Profiler
 */
const renderAdminUsers = (onCommit: () => void) =>
    render(
        <WebSocketProvider>
            <MemoryRouter>
                <CommitCounter onCommit={onCommit}>
                    <AdminPage />
                </CommitCounter>
            </MemoryRouter>
        </WebSocketProvider>,
    );

describe('AdminPage WebSocket updates', () => {
    let restoreWebSocket: () => void;

    beforeEach(() => {
        restoreWebSocket = installMockWebSocket();
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.mocked(APIGetUsers).mockClear();
        vi.mocked(APIGetUsers).mockResolvedValue({
            ok: true,
            json: async () => [
                { _id: 'g1', first_name: 'Guest', role: 'guest' },
            ],
        } as Response);
        vi.mocked(APIGetInviteHistory).mockClear();
        vi.mocked(APIGetInviteHistory).mockResolvedValue({
            ok: true,
            json: async () => ({ live: [], history: [] }),
        } as Response);
    });

    afterEach(() => {
        restoreWebSocket();
        vi.restoreAllMocks();
    });

    it('does not refresh or re-render the users list on a booking event', async () => {
        let commits = 0;
        renderAdminUsers(() => {
            commits += 1;
        });

        expect(await screen.findByText('Guest')).toBeInTheDocument();
        await waitFor(() => {
            expect(APIGetUsers).toHaveBeenCalledTimes(1);
        });
        await waitFor(() => {
            expect(APIGetInviteHistory).toHaveBeenCalled();
        });

        const commitsAfterLoad = commits;
        const booking: WebSocketMessage = {
            type: 'booking_update',
            data: { date: '15/06/2030', hours: [] },
            timestamp: Date.now(),
        };

        await act(async () => {
            latestMockWebSocket().emitJson(booking);
        });

        expect(APIGetUsers).toHaveBeenCalledTimes(1);
        expect(screen.getByText('Guest')).toBeInTheDocument();
        expect(commits).toBe(commitsAfterLoad);
    });

    it('still silently reloads users on users_update', async () => {
        renderAdminUsers(() => {});

        expect(await screen.findByText('Guest')).toBeInTheDocument();
        await waitFor(() => {
            expect(APIGetUsers).toHaveBeenCalledTimes(1);
        });

        vi.mocked(APIGetUsers).mockResolvedValue({
            ok: true,
            json: async () => [
                { _id: 'g1', first_name: 'Guest', role: 'guest' },
                { _id: 'u2', first_name: 'Newbie', role: 'user' },
            ],
        } as Response);

        await act(async () => {
            latestMockWebSocket().emitJson({
                type: 'users_update',
                data: { reason: 'invite_use' },
                timestamp: Date.now(),
            } satisfies WebSocketMessage);
        });

        expect(await screen.findByText('Newbie')).toBeInTheDocument();
        expect(APIGetUsers).toHaveBeenCalledTimes(2);
        expect(screen.getByText('Guest')).toBeInTheDocument();
    });
});
