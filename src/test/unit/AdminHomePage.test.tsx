/**
 * @file Главная админки показывает разделы, которые открыты admin и super_admin.
 * Письма с главной — только у super_admin. Число на плитке берётся из лёгкого счётчика.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminHomePage } from '@/pages/AdminHomePage/AdminHomePage.tsx';

const mockUseAuth = vi.hoisted(() => vi.fn());
const unreadCount = vi.hoisted(() => vi.fn());
const listMessages = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/contact.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/contact.api.ts')>('@/api/contact.api.ts');
    return {
        ...actual,
        APIUnreadContactCount: (...args: unknown[]) => unreadCount(...args),
        APIListContactMessages: (...args: unknown[]) => listMessages(...args),
    };
});

/**
 * Рисует главную админки в памяти роутера.
 */
const renderHome = () => {
    render(
        <MemoryRouter>
            <AdminHomePage />
        </MemoryRouter>,
    );
};

describe('AdminHomePage', () => {
    beforeEach(() => {
        unreadCount.mockReset();
        listMessages.mockReset();
        mockUseAuth.mockReturnValue({
            capabilities: { isAdmin: true, isSuperAdmin: false },
        });
    });

    it('показывает участников, аренду, брони, музыку и статистику', () => {
        renderHome();

        const users = screen.getByRole('link', { name: /Участники/ });
        const rent = screen.getByRole('link', { name: /Аренда/ });
        const bookings = screen.getByRole('link', { name: /Брони/ });
        const music = screen.getByRole('link', { name: /Музыка/ });
        const stats = screen.getByRole('link', { name: /Статистика/ });
        expect(users).toHaveAttribute('href', '/admin/users');
        expect(rent).toHaveAttribute('href', '/admin/rent');
        expect(bookings).toHaveAttribute('href', '/admin/bookings');
        expect(music).toHaveAttribute('href', '/admin/music');
        expect(stats).toHaveAttribute('href', '/admin/stats');
        expect(users.querySelector('svg')).not.toBeNull();
        expect(rent.querySelector('svg')).not.toBeNull();
        expect(bookings.querySelector('svg')).not.toBeNull();
        expect(music.querySelector('svg')).not.toBeNull();
        expect(stats.querySelector('svg')).not.toBeNull();
        expect(screen.getByRole('link', { name: 'К расписанию' })).toHaveAttribute('href', '/app');
        expect(screen.queryByRole('link', { name: /Сообщения/ })).not.toBeInTheDocument();
        expect(unreadCount).not.toHaveBeenCalled();
        expect(listMessages).not.toHaveBeenCalled();
    });

    it('показывает super_admin число непрочитанных из лёгкого счётчика', async () => {
        mockUseAuth.mockReturnValue({
            capabilities: { isAdmin: true, isSuperAdmin: true },
        });
        unreadCount.mockResolvedValue({
            ok: true,
            json: async () => ({ unreadCount: 2 }),
        });
        renderHome();

        const messages = await screen.findByRole('link', { name: /Сообщения/ });
        expect(messages).toHaveAttribute('href', '/admin/messages');
        expect(await within(messages).findByText('2')).toBeInTheDocument();
        expect(messages.querySelector('svg')).not.toBeNull();
        expect(unreadCount).toHaveBeenCalledOnce();
        expect(listMessages).not.toHaveBeenCalled();
    });

    it('не рисует число, пока счётчик ещё не ответил', () => {
        mockUseAuth.mockReturnValue({
            capabilities: { isAdmin: true, isSuperAdmin: true },
        });
        unreadCount.mockReturnValue(new Promise(() => undefined));
        renderHome();

        const messages = screen.getByRole('link', { name: /Сообщения/ });
        expect(within(messages).queryByText(/^\d+$/)).not.toBeInTheDocument();
        expect(unreadCount).toHaveBeenCalledOnce();
        expect(listMessages).not.toHaveBeenCalled();
    });

    it('не показывает число, когда непрочитанных нет', async () => {
        mockUseAuth.mockReturnValue({
            capabilities: { isAdmin: true, isSuperAdmin: true },
        });
        unreadCount.mockResolvedValue({
            ok: true,
            json: async () => ({ unreadCount: 0 }),
        });
        renderHome();

        await waitFor(() => expect(unreadCount).toHaveBeenCalledOnce());
        const messages = screen.getByRole('link', { name: /Сообщения/ });
        expect(within(messages).queryByText(/^\d+$/)).not.toBeInTheDocument();
        expect(listMessages).not.toHaveBeenCalled();
    });

    it('оставляет плитку без числа, если счётчик не ответил', async () => {
        mockUseAuth.mockReturnValue({
            capabilities: { isAdmin: true, isSuperAdmin: true },
        });
        unreadCount.mockRejectedValue(new Error('offline'));
        renderHome();

        await waitFor(() => expect(unreadCount).toHaveBeenCalledOnce());
        const messages = screen.getByRole('link', { name: /Сообщения/ });
        expect(messages).toHaveAttribute('href', '/admin/messages');
        expect(within(messages).queryByText(/^\d+$/)).not.toBeInTheDocument();
        expect(listMessages).not.toHaveBeenCalled();
    });

    it('оставляет плитку без числа, если счётчик ответил ошибкой', async () => {
        mockUseAuth.mockReturnValue({
            capabilities: { isAdmin: true, isSuperAdmin: true },
        });
        unreadCount.mockResolvedValue({
            ok: false,
            status: 500,
            json: async () => ({ message: 'Не удалось посчитать сообщения' }),
        });
        renderHome();

        await waitFor(() => expect(unreadCount).toHaveBeenCalledOnce());
        const messages = screen.getByRole('link', { name: /Сообщения/ });
        expect(messages).toHaveAttribute('href', '/admin/messages');
        expect(within(messages).queryByText(/^\d+$/)).not.toBeInTheDocument();
        expect(listMessages).not.toHaveBeenCalled();
    });
});
