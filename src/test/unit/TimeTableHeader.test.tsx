/**
 * @file Шапка расписания: почта, замок дня и вход в админку.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { TimeTableHeader } from '@/pages/TimeTablePage/TimeTableHeader.tsx';

const mockUseAuth = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/rent.api.ts', () => ({
    APIGetMyRent: vi.fn().mockResolvedValue(new Response(JSON.stringify({ contributor: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    })),
}));

vi.mock('@/api/contact.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/contact.api.ts')>('@/api/contact.api.ts');
    return {
        ...actual,
        APIUnreadContactCount: vi.fn(),
    };
});

const renderHeader = (
    overrides: Partial<{
        isAdmin: boolean;
        showEmailLink: boolean;
        dayClosed: boolean;
        isPast: boolean;
        isDayKnown: boolean;
        dialogOpen: boolean;
        pending: boolean;
    }> = {},
) => {
    const onOpenEmailLink = vi.fn();
    const onOpenDayLock = vi.fn();
    render(
        <MemoryRouter>
            <TimeTableHeader
                isAdmin
                showEmailLink={false}
                onOpenEmailLink={onOpenEmailLink}
                dayClosed={false}
                isPast={false}
                isDayKnown
                dialogOpen={false}
                pending={false}
                onOpenDayLock={onOpenDayLock}
                {...overrides}
            />
        </MemoryRouter>,
    );
    return { onOpenEmailLink, onOpenDayLock };
};

describe('TimeTableHeader', () => {
    beforeEach(() => {
        mockUseAuth.mockReturnValue({
            user: { _id: 'admin-1' },
            isAuthenticated: true,
            capabilities: { isSuperAdmin: false },
        });
    });

    it('lets an admin open the close-day dialog from the lock', async () => {
        const user = userEvent.setup();
        const { onOpenDayLock } = renderHeader();

        expect(screen.getByRole('heading', { name: 'Расписание' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Админ-панель' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Закрыть день' }));
        expect(onOpenDayLock).toHaveBeenCalledOnce();
    });

    it('shows the email button only when the page asks for it', async () => {
        const user = userEvent.setup();
        const { onOpenEmailLink } = renderHeader({ showEmailLink: true, isAdmin: false });

        expect(screen.queryByRole('button', { name: 'Админ-панель' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Закрыть день' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Вход в браузере' }));
        expect(onOpenEmailLink).toHaveBeenCalledOnce();
    });
});
