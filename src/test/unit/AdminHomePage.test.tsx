/**
 * @file Главная админки показывает только те разделы, которые роль может открыть.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminHomePage } from '@/pages/AdminHomePage/AdminHomePage.tsx';

const auth = vi.hoisted(() => ({
    isSuperAdmin: false,
}));

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => ({
        authStatus: 'authenticated',
        isAuthenticated: true,
        isLoading: false,
        capabilities: {
            isAdmin: true,
            isSuperAdmin: auth.isSuperAdmin,
            isGuest: false,
            canManageBookings: true,
            canViewUserDetails: true,
        },
        user: {
            _id: 'admin-1',
            first_name: 'Admin',
            role: auth.isSuperAdmin ? 'super_admin' : 'admin',
        },
    }),
}));

describe('AdminHomePage', () => {
    beforeEach(() => {
        auth.isSuperAdmin = false;
    });

    it('обычному админу показывает участников, аренду и брони', () => {
        render(
            <MemoryRouter>
                <AdminHomePage />
            </MemoryRouter>,
        );

        const users = screen.getByRole('link', { name: /Участники/ });
        const rent = screen.getByRole('link', { name: /Аренда/ });
        const bookings = screen.getByRole('link', { name: /Брони/ });
        expect(users).toHaveAttribute('href', '/admin/users');
        expect(rent).toHaveAttribute('href', '/admin/rent');
        expect(bookings).toHaveAttribute('href', '/admin/bookings');
        expect(users.querySelector('svg')).not.toBeNull();
        expect(rent.querySelector('svg')).not.toBeNull();
        expect(bookings.querySelector('svg')).not.toBeNull();
        expect(screen.queryByRole('link', { name: /Музыка/ })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /Статистика/ })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'К расписанию' })).toHaveAttribute('href', '/app');
    });

    it('супер-админу добавляет музыку и статистику', () => {
        auth.isSuperAdmin = true;
        render(
            <MemoryRouter>
                <AdminHomePage />
            </MemoryRouter>,
        );

        const music = screen.getByRole('link', { name: /Музыка/ });
        const stats = screen.getByRole('link', { name: /Статистика/ });
        expect(music).toHaveAttribute('href', '/admin/music');
        expect(stats).toHaveAttribute('href', '/admin/stats');
        expect(music.querySelector('svg')).not.toBeNull();
        expect(stats.querySelector('svg')).not.toBeNull();
        expect(screen.getByRole('link', { name: /Участники/ })).toBeInTheDocument();
    });
});
