/**
 * @file Точка непрочитанных на кнопке админки /app.
 * super_admin с письмами, без писем и обычный admin.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminEntryButton } from '@/pages/TimeTablePage/AdminEntryButton.tsx';

const mockUseAuth = vi.hoisted(() => vi.fn());
const unread = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/contact.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/contact.api.ts')>('@/api/contact.api.ts');
    return {
        ...actual,
        APIUnreadContactCount: (...args: unknown[]) => unread(...args),
    };
});

describe('AdminEntryButton', () => {
    beforeEach(() => {
        unread.mockReset();
        mockUseAuth.mockReturnValue({
            capabilities: { isSuperAdmin: false },
        });
    });

    it('у обычного admin нет точки и запроса', async () => {
        const onOpen = vi.fn();
        const user = userEvent.setup();
        render(<AdminEntryButton onOpen={onOpen} />);

        const button = screen.getByRole('button', { name: 'Админ-панель' });
        expect(button.querySelector('span')).toBeNull();
        await user.click(button);
        expect(onOpen).toHaveBeenCalledOnce();
        expect(unread).not.toHaveBeenCalled();
    });

    it('показывает точку super_admin, когда непрочитанных больше нуля', async () => {
        mockUseAuth.mockReturnValue({
            capabilities: { isSuperAdmin: true },
        });
        unread.mockResolvedValue({
            ok: true,
            json: async () => ({ unreadCount: 3 }),
        });
        render(<AdminEntryButton onOpen={vi.fn()} />);

        const button = await screen.findByRole('button', { name: 'Админ-панель, есть непрочитанные' });
        expect(button.querySelector('span')).not.toBeNull();
        expect(unread).toHaveBeenCalledOnce();
    });

    it('не показывает точку, когда непрочитанных нет', async () => {
        mockUseAuth.mockReturnValue({
            capabilities: { isSuperAdmin: true },
        });
        unread.mockResolvedValue({
            ok: true,
            json: async () => ({ unreadCount: 0 }),
        });
        render(<AdminEntryButton onOpen={vi.fn()} />);

        await waitFor(() => expect(unread).toHaveBeenCalledOnce());
        const button = screen.getByRole('button', { name: 'Админ-панель' });
        expect(button.querySelector('span')).toBeNull();
        expect(screen.queryByRole('button', { name: /непрочитан/ })).not.toBeInTheDocument();
    });

    it('оставляет кнопку без точки, если счётчик не ответил', async () => {
        mockUseAuth.mockReturnValue({
            capabilities: { isSuperAdmin: true },
        });
        unread.mockRejectedValue(new Error('offline'));
        render(<AdminEntryButton onOpen={vi.fn()} />);

        await waitFor(() => expect(unread).toHaveBeenCalledOnce());
        expect(screen.getByRole('button', { name: 'Админ-панель' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /непрочитан/ })).not.toBeInTheDocument();
    });
});
