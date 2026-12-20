/**
 * @file Стелс и сессия: скелетон, закрытый экран и календарь.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useStudioCalendarAccess } from '@/hooks/useStudioCalendarAccess.ts';

/**
 * JSON-ответ GET /api/config.
 * @param status HTTP-статус
 * @param body JSON-тело
 * @returns Response
 */
const jsonResponse = (status: number, body: object) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
});

describe('useStudioCalendarAccess', () => {
    beforeEach(() => {
        vi.stubGlobal('fetch', vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('stays unread until auth and config are both ready', async () => {
        vi.mocked(fetch).mockResolvedValue(jsonResponse(200, { stealthMode: false }));
        const { result, rerender } = renderHook(
            ({ authLoading }) => useStudioCalendarAccess({ _id: 'user-1' }, authLoading),
            { initialProps: { authLoading: true } },
        );

        expect(result.current.accessReady).toBe(false);
        expect(result.current.showCalendar).toBe(false);

        rerender({ authLoading: false });
        await waitFor(() => expect(result.current.accessReady).toBe(true));
        expect(result.current.showCalendar).toBe(true);
    });

    it('hides the calendar from a visitor while stealth is on', async () => {
        vi.mocked(fetch).mockResolvedValue(jsonResponse(200, { stealthMode: true }));
        const { result } = renderHook(() => useStudioCalendarAccess(null, false));

        await waitFor(() => expect(result.current.accessReady).toBe(true));
        expect(result.current.showCalendar).toBe(false);
    });

    it('treats a failed config request as stealth on', async () => {
        vi.mocked(fetch).mockRejectedValue(new Error('offline'));
        const { result } = renderHook(() => useStudioCalendarAccess(null, false));

        await waitFor(() => expect(result.current.accessReady).toBe(true));
        expect(result.current.showCalendar).toBe(false);
    });
});
