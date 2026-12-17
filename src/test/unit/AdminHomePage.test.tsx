/**
 * @file Главная админки показывает разделы, которые открыты admin и super_admin.
 * Письма с главной — только у super_admin.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminHomePage } from '@/pages/AdminHomePage/AdminHomePage.tsx';

const mockUseAuth = vi.hoisted(() => vi.fn());
const listMessages = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/contact.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/contact.api.ts')>('@/api/contact.api.ts');
    return {
        ...actual,
        APIListContactMessages: (...args: unknown[]) => listMessages(...args),
    };
});

describe('AdminHomePage', () => {
    beforeEach(() => {
        listMessages.mockReset();
        mockUseAuth.mockReturnValue({
            capabilities: { isAdmin: true, isSuperAdmin: false },
        });
    });

    it('показывает участников, аренду, брони, музыку и статистику', () => {
        render(
            <MemoryRouter>
                <AdminHomePage />
            </MemoryRouter>,
        );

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
        expect(listMessages).not.toHaveBeenCalled();
    });

    it('показывает super_admin число непрочитанных писем', async () => {
        mockUseAuth.mockReturnValue({
            capabilities: { isAdmin: true, isSuperAdmin: true },
        });
        listMessages.mockResolvedValue({
            ok: true,
            json: async () => ({ messages: [], unreadCount: 2 }),
        });
        render(
            <MemoryRouter>
                <AdminHomePage />
            </MemoryRouter>,
        );

        const messages = await screen.findByRole('link', { name: /Сообщения/ });
        expect(messages).toHaveAttribute('href', '/admin/messages');
        expect(within(messages).getByText('2')).toBeInTheDocument();
        expect(messages.querySelector('svg')).not.toBeNull();
    });
});
