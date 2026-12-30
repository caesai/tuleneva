/**
 * @file Иконка аренды в шапке /app: только участник целей с живой сессией.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { APIGetMyRent } from '@/api/rent.api.ts';
import { RentEntryButton } from '@/pages/TimeTablePage/RentEntryButton.tsx';

const mockUseAuth = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/rent.api.ts', () => ({
    APIGetMyRent: vi.fn(),
}));

/**
 * JSON-ответ GET /api/rent/me.
 * @param status HTTP-статус
 * @param body JSON-тело
 * @returns Response
 */
const jsonResponse = (status: number, body: object) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
});

const renderButton = () => render(
    <MemoryRouter initialEntries={['/app']}>
        <Routes>
            <Route path="/app" element={<RentEntryButton />} />
            <Route path="/app/rent" element={<div>Журнал аренды</div>} />
        </Routes>
    </MemoryRouter>,
);

describe('RentEntryButton', () => {
    beforeEach(() => {
        vi.mocked(APIGetMyRent).mockReset();
        mockUseAuth.mockReturnValue({
            user: { _id: 'user-1' },
            isAuthenticated: true,
        });
    });

    it('shows the rent icon for a contributor and opens /app/rent', async () => {
        vi.mocked(APIGetMyRent).mockResolvedValue(jsonResponse(200, { contributor: true }));
        const user = userEvent.setup();
        renderButton();

        const button = await screen.findByRole('button', { name: 'Аренда' });
        await user.click(button);
        expect(screen.getByText('Журнал аренды')).toBeInTheDocument();
    });

    it('hides the icon when the person is not a contributor', async () => {
        vi.mocked(APIGetMyRent).mockResolvedValue(jsonResponse(200, { contributor: false }));
        renderButton();

        await waitFor(() => expect(APIGetMyRent).toHaveBeenCalledOnce());
        expect(screen.queryByRole('button', { name: 'Аренда' })).not.toBeInTheDocument();
    });

    it('does not request rent and stays hidden without a listed session', async () => {
        mockUseAuth.mockReturnValue({
            user: null,
            isAuthenticated: false,
        });
        renderButton();

        expect(APIGetMyRent).not.toHaveBeenCalled();
        expect(screen.queryByRole('button', { name: 'Аренда' })).not.toBeInTheDocument();
    });

    it('hides the icon when the rent request fails', async () => {
        vi.mocked(APIGetMyRent).mockRejectedValue(new Error('offline'));
        renderButton();

        await waitFor(() => expect(APIGetMyRent).toHaveBeenCalledOnce());
        expect(screen.queryByRole('button', { name: 'Аренда' })).not.toBeInTheDocument();
    });
});
