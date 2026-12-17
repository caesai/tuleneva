/**
 * @file Главная админки показывает разделы, которые открыты admin и super_admin.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminHomePage } from '@/pages/AdminHomePage/AdminHomePage.tsx';

describe('AdminHomePage', () => {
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
    });
});
