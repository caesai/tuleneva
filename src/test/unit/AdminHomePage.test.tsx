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

        expect(screen.getByRole('link', { name: /Участники/ })).toHaveAttribute('href', '/admin/users');
        expect(screen.getByRole('link', { name: /Аренда/ })).toHaveAttribute('href', '/admin/rent');
        expect(screen.getByRole('link', { name: /Брони/ })).toHaveAttribute('href', '/admin/bookings');
        expect(screen.queryByRole('link', { name: /Музыка/ })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'К расписанию' })).toHaveAttribute('href', '/app');
    });

    it('супер-админу добавляет музыку', () => {
        auth.isSuperAdmin = true;
        render(
            <MemoryRouter>
                <AdminHomePage />
            </MemoryRouter>,
        );

        expect(screen.getByRole('link', { name: /Музыка/ })).toHaveAttribute('href', '/admin/music');
        expect(screen.getByRole('link', { name: /Участники/ })).toBeInTheDocument();
    });
});
