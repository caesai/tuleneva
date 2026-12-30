/**
 * @file Расписание: админ отменяет прошедшую бронь, участник прошедший слот не снимает.
 * Календарь на загруженной машине иногда не успевает за стандартную секунду waitFor.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { TRole } from '@/types/user.types.ts';
import { APICancelBooking, APIGetHours, APIGetTimeTable } from '@/api/timetable.api.ts';
import { APIGetMyRent } from '@/api/rent.api.ts';

const authState = vi.hoisted(() => ({
    role: 'admin' as TRole,
    userId: 'admin-1',
}));

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => {
        const isAdmin = authState.role === 'admin' || authState.role === 'super_admin';
        return {
            user: {
                _id: authState.userId,
                first_name: 'Boss',
                username: 'boss',
                role: authState.role,
            },
            capabilities: {
                canManageBookings: authState.role !== 'guest',
                canViewUserDetails: authState.role !== 'guest',
                isAdmin,
                isGuest: authState.role === 'guest',
                isSuperAdmin: authState.role === 'super_admin',
            },
            isAuthenticated: true,
            isLoading: false,
            isInTelegram: false,
            telegramStartParam: null,
            registerWithInvite: vi.fn(),
            authStatus: 'authenticated',
        };
    },
}));

vi.mock('@/hooks/useNetwork.ts', () => ({
    useNetwork: () => ({ isOnline: true, wasOffline: false, clearWasOffline: vi.fn() }),
}));

vi.mock('@/hooks/useWebSocket.ts', () => ({
    useWebSocket: () => ({ isConnected: true, lastMessage: null, reconnect: vi.fn() }),
}));

vi.mock('@/api/timetable.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/timetable.api.ts')>('@/api/timetable.api.ts');
    return {
        ...actual,
        APIGetTimeTable: vi.fn(),
        APIGetHours: vi.fn(),
        APICancelBooking: vi.fn(),
    };
});

vi.mock('@/api/rent.api.ts', () => ({
    APIGetMyRent: vi.fn(),
}));

import { TimeTablePage } from '@/pages/TimeTablePage/TimeTablePage.tsx';

/**
 * JSON-ответ API расписания.
 * @param body Тело
 * @returns Успешный Response
 */
const jsonOk = (body: object) => new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
});

const defaultHoursByDate: Record<string, object[]> = {
    '15/06/2030': [
        {
            hour: '14:00',
            userId: 'other',
            username: 'other',
            band_name: 'Band',
            rehearsalType: 'rehearsal',
        },
        {
            hour: '16:00',
            userId: 'other',
            username: 'other',
            band_name: 'Band',
            rehearsalType: 'rehearsal',
        },
    ],
    '14/06/2030': [
        {
            hour: '18:00',
            userId: 'other',
            username: 'other',
            band_name: 'Band',
            rehearsalType: 'rehearsal',
        },
    ],
};

let hoursByDate: Record<string, object[]> = { ...defaultHoursByDate };

/**
 * Открывает страницу расписания.
 */
const renderPage = () => render(
    <MemoryRouter>
        <TimeTablePage />
    </MemoryRouter>,
);

/**
 * Ждёт календарь и открывает вкладку сетки часов.
 * @param user Сценарий кликов
 */
const openBookingTab = async (user: ReturnType<typeof userEvent.setup>) => {
    await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Бронирование' })).toBeInTheDocument();
    }, { timeout: 15000 });
    await user.click(screen.getByRole('tab', { name: 'Бронирование' }));
};

describe('TimeTablePage past cancel', () => {
    beforeEach(() => {
        authState.role = 'admin';
        authState.userId = 'admin-1';
        hoursByDate = {
            '15/06/2030': [...defaultHoursByDate['15/06/2030']],
            '14/06/2030': [...defaultHoursByDate['14/06/2030']],
        };
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2030-06-15T12:00:00.000Z'));

        vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.includes('/api/config')) {
                return jsonOk({ stealthMode: false });
            }
            return jsonOk({});
        }));

        vi.mocked(APIGetMyRent).mockResolvedValue(jsonOk({ contributor: false }));
        vi.mocked(APIGetTimeTable).mockResolvedValue(jsonOk({
            result: ['14/06/2030', '15/06/2030'],
        }));
        vi.mocked(APIGetHours).mockImplementation(async (date: string) => jsonOk({
            hours: hoursByDate[date] ?? [],
        }));
        vi.mocked(APICancelBooking).mockReset();
        vi.mocked(APICancelBooking).mockResolvedValue(jsonOk({
            message: 'Bookings canceled successfully.',
            canceledHours: ['14:00'],
        }));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it.each(['admin', 'super_admin'] as const)(
        'lets %s cancel a booked past hour today and still blocks an empty past hour',
        async (role) => {
            authState.role = role;
            const user = userEvent.setup();
            renderPage();
            await openBookingTab(user);

            const pastBooked = await screen.findByRole('button', { name: 'Слот 14:00, занят' });
            const pastFree = screen.getByRole('button', { name: 'Слот 13:00, свободен' });
            expect(pastBooked).toBeEnabled();
            expect(pastFree).toBeDisabled();

            await user.click(pastFree);
            expect(screen.queryByRole('button', { name: 'Забронировать' })).not.toBeInTheDocument();

            await user.click(pastBooked);
            await user.click(screen.getByRole('button', { name: 'Слот 16:00, занят' }));
            await user.click(screen.getByRole('button', { name: 'Отменить' }));

            await waitFor(() => {
                expect(APICancelBooking).toHaveBeenCalledWith('15/06/2030', ['14:00', '16:00']);
            });
        },
    );

    it('lets an admin open a past calendar day and cancel its booked slot', async () => {
        const user = userEvent.setup();
        renderPage();

        await waitFor(() => {
            expect(screen.getByRole('grid')).toBeInTheDocument();
        }, { timeout: 15000 });
        await user.click(screen.getByRole('gridcell', { name: '14' }));
        await openBookingTab(user);

        const pastBooked = await screen.findByRole('button', { name: 'Слот 18:00, занят' });
        const pastFree = screen.getByRole('button', { name: 'Слот 19:00, свободен' });
        expect(pastBooked).toBeEnabled();
        expect(pastFree).toBeDisabled();

        await user.click(pastBooked);
        await user.click(screen.getByRole('button', { name: 'Отменить' }));

        await waitFor(() => {
            expect(APICancelBooking).toHaveBeenCalledWith('14/06/2030', ['18:00']);
        });
    });

    it('does not let a member select or cancel a booked past hour', async () => {
        authState.role = 'user';
        authState.userId = 'me';
        hoursByDate['15/06/2030'] = [
            {
                hour: '14:00',
                userId: 'me',
                username: 'me',
                band_name: 'Band',
                rehearsalType: 'rehearsal',
            },
        ];
        const user = userEvent.setup();
        renderPage();
        await openBookingTab(user);

        const mine = await screen.findByRole('button', { name: 'Слот 14:00, занят' });
        expect(mine).toBeDisabled();
        await user.click(mine);
        expect(screen.queryByRole('button', { name: 'Отменить' })).not.toBeInTheDocument();
        expect(APICancelBooking).not.toHaveBeenCalled();
    });

    it('keeps a past day read-only for a member', async () => {
        authState.role = 'user';
        authState.userId = 'me';
        const user = userEvent.setup();
        renderPage();

        await waitFor(() => {
            expect(screen.getByRole('grid')).toBeInTheDocument();
        }, { timeout: 15000 });
        await user.click(screen.getByRole('gridcell', { name: '14' }));

        await waitFor(() => {
            expect(APIGetHours).toHaveBeenCalledWith('14/06/2030');
        });
        expect(screen.queryByRole('tab', { name: 'Бронирование' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Слот 18:00, занят' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Отменить' })).not.toBeInTheDocument();
    });
});
