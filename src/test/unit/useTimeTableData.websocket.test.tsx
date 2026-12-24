/**
 * @file Расписание получает booking_update через настоящий {@link useWebSocket},
 * а `users_update` слоты не перечитывает.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import moment from '@/lib/moment';
import { WebSocketProvider } from '@/contexts/WebSocketContext.tsx';
import {
    installMockWebSocket,
    latestMockWebSocket,
} from '@/test/helpers/mockWebSocket.ts';

const mockGetTimeTable = vi.fn();
const mockGetHours = vi.fn();

vi.mock('@/api/timetable.api.ts', () => ({
    APIGetTimeTable: (...args: unknown[]) => mockGetTimeTable(...args),
    APIGetHours: (...args: unknown[]) => mockGetHours(...args),
}));

import { useTimeTableData } from '@/hooks/useTimeTableData';

/**
 * Ответ fetch-подобного API.
 * @param body JSON-тело
 * @returns Response-like
 */
const jsonResponse = (body: object) =>
    Promise.resolve({
        ok: true,
        json: async () => body,
    });

/**
 * Обёртка с настоящим WS-провайдером.
 * @param props.children Дерево хука
 * @returns Провайдер
 */
const SocketWrapper = ({ children }: { children: ReactNode }) => (
    <WebSocketProvider>{children}</WebSocketProvider>
);

describe('useTimeTableData live WebSocket', () => {
    let restoreWebSocket: () => void;

    beforeEach(() => {
        restoreWebSocket = installMockWebSocket();
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mockGetTimeTable.mockReset();
        mockGetHours.mockReset();
        Object.defineProperty(navigator, 'onLine', {
            configurable: true,
            get: () => true,
        });

        mockGetTimeTable.mockImplementation(() =>
            jsonResponse({ result: ['15/06/2030'] }),
        );
        mockGetHours.mockImplementation(() =>
            jsonResponse({
                hours: [
                    {
                        hour: '15:00',
                        rehearsalType: 'rehearsal',
                        username: 'full_user',
                        band_name: 'Band From Api',
                    },
                ],
            }),
        );
    });

    afterEach(() => {
        restoreWebSocket();
        vi.restoreAllMocks();
    });

    it('refetches day hours when a real booking_update arrives', async () => {
        const viewMonth = moment.utc('01/06/2030', 'DD/MM/YYYY');
        const selected = moment.utc('15/06/2030', 'DD/MM/YYYY');

        const { result } = renderHook(
            () => useTimeTableData(viewMonth, selected, true),
            { wrapper: SocketWrapper },
        );

        await waitFor(() => {
            expect(result.current.bookedHours).toEqual([
                {
                    hour: '15:00',
                    rehearsalType: 'rehearsal',
                    username: 'full_user',
                    band_name: 'Band From Api',
                },
            ]);
        });

        const callsAfterLoad = mockGetHours.mock.calls.length;

        mockGetHours.mockImplementationOnce(() =>
            jsonResponse({
                hours: [
                    {
                        hour: '15:00',
                        rehearsalType: 'rehearsal',
                        username: 'full_user',
                        band_name: 'Band From Api',
                    },
                    {
                        hour: '16:00',
                        rehearsalType: 'rehearsal',
                        username: 'other',
                        band_name: 'Other Band',
                    },
                ],
            }),
        );

        await act(async () => {
            latestMockWebSocket().emitJson({
                type: 'booking_update',
                data: {
                    date: '15/06/2030',
                    hours: [{ hour: '16:00', rehearsalType: 'rehearsal' }],
                },
                timestamp: Date.now(),
            });
        });

        await waitFor(() => {
            expect(mockGetHours.mock.calls.length).toBeGreaterThan(callsAfterLoad);
        });
        await waitFor(() => {
            expect(result.current.bookedHours).toHaveLength(2);
        });
    });

    it('does not refetch hours on users_update', async () => {
        const viewMonth = moment.utc('01/06/2030', 'DD/MM/YYYY');
        const selected = moment.utc('15/06/2030', 'DD/MM/YYYY');

        const { result } = renderHook(
            () => useTimeTableData(viewMonth, selected, true),
            { wrapper: SocketWrapper },
        );

        await waitFor(() => {
            expect(result.current.bookedHours).toHaveLength(1);
        });
        const callsAfterLoad = mockGetHours.mock.calls.length;

        await act(async () => {
            latestMockWebSocket().emitJson({
                type: 'users_update',
                data: { reason: 'role_change' },
                timestamp: Date.now(),
            });
        });

        expect(mockGetHours.mock.calls.length).toBe(callsAfterLoad);
        expect(result.current.bookedHours).toHaveLength(1);
    });
});
