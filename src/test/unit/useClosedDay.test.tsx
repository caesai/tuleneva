/**
 * @file Закрытие и открытие дня: успех, отказ, сеть, pending и сброс часов.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import moment from '@/lib/moment';
import { APICloseStudioDay, APIReopenStudioDay } from '@/api/timetable.api.ts';
import { useClosedDay } from '@/hooks/useClosedDay.ts';

vi.mock('@/api/timetable.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/timetable.api.ts')>('@/api/timetable.api.ts');
    return {
        ...actual,
        APICloseStudioDay: vi.fn(),
        APIReopenStudioDay: vi.fn(),
    };
});

const date = moment('15/06/2030', 'DD/MM/YYYY');

/**
 * JSON-ответ закрытия или открытия дня.
 * @param status HTTP-статус
 * @param body JSON-тело
 * @returns Response
 */
const jsonResponse = (status: number, body: object) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
});

describe('useClosedDay', () => {
    const fetchBookedHours = vi.fn().mockResolvedValue(undefined);
    const refetch = vi.fn();
    const showToast = vi.fn();
    const onClosed = vi.fn();

    const renderClosedDay = (isOnline = true, selectedDate: typeof date | null = date) => renderHook(
        () => useClosedDay({
            selectedDate,
            isOnline,
            showToast,
            fetchBookedHours,
            refetch,
            onClosed,
        }),
    );

    beforeEach(() => {
        fetchBookedHours.mockClear();
        refetch.mockClear();
        showToast.mockClear();
        onClosed.mockClear();
        vi.mocked(APICloseStudioDay).mockReset();
        vi.mocked(APIReopenStudioDay).mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('opens and dismisses the confirmation dialog', () => {
        const { result } = renderClosedDay();
        expect(result.current.dialogOpen).toBe(false);

        act(() => {
            result.current.openDialog();
        });
        expect(result.current.dialogOpen).toBe(true);

        act(() => {
            result.current.dismissDialog();
        });
        expect(result.current.dialogOpen).toBe(false);
    });

    it('closes the day without notify, clears hours and reloads the schedule', async () => {
        vi.mocked(APICloseStudioDay).mockResolvedValue(jsonResponse(200, {
            notified: 0,
            affectedUsers: 0,
        }));
        const { result } = renderClosedDay();
        act(() => {
            result.current.openDialog();
        });

        await act(async () => {
            await result.current.closeDay('ремонт', false);
        });

        expect(APICloseStudioDay).toHaveBeenCalledWith('15/06/2030', 'ремонт', false);
        expect(showToast).toHaveBeenCalledWith('День закрыт. Сообщения не отправлялись.', 'success');
        expect(result.current.dialogOpen).toBe(false);
        expect(onClosed).toHaveBeenCalledOnce();
        expect(fetchBookedHours).toHaveBeenCalledWith(date);
        expect(refetch).toHaveBeenCalledOnce();
        expect(result.current.pending).toBe(false);
    });

    it('closes the day with notify and reports how many people were written', async () => {
        vi.mocked(APICloseStudioDay).mockResolvedValue(jsonResponse(200, {
            notified: 2,
            affectedUsers: 2,
        }));
        const { result } = renderClosedDay();

        await act(async () => {
            await result.current.closeDay('', true);
        });

        expect(APICloseStudioDay).toHaveBeenCalledWith('15/06/2030', '', true);
        expect(showToast).toHaveBeenCalledWith('День закрыт. Сообщение отправлено: 2.', 'success');
    });

    it('reopens the day without sending Telegram and reloads the schedule', async () => {
        vi.mocked(APIReopenStudioDay).mockResolvedValue(jsonResponse(200, { ok: true }));
        const { result } = renderClosedDay();
        act(() => {
            result.current.openDialog();
        });

        await act(async () => {
            await result.current.reopenDay();
        });

        expect(APIReopenStudioDay).toHaveBeenCalledWith('15/06/2030');
        expect(showToast).toHaveBeenCalledWith(
            'День открыт для брони. Сообщения не отправлялись.',
            'success',
        );
        expect(result.current.dialogOpen).toBe(false);
        expect(onClosed).not.toHaveBeenCalled();
        expect(fetchBookedHours).toHaveBeenCalledWith(date);
        expect(refetch).toHaveBeenCalledOnce();
    });

    it('keeps the dialog open and shows the failure toast when close is rejected', async () => {
        vi.mocked(APICloseStudioDay).mockResolvedValue(jsonResponse(403, { error: 'forbidden' }));
        const { result } = renderClosedDay();
        act(() => {
            result.current.openDialog();
        });

        await act(async () => {
            await result.current.closeDay('', false);
        });

        expect(showToast).toHaveBeenCalledWith(
            'Закрывать и открывать дни может только администратор.',
            'error',
        );
        expect(result.current.dialogOpen).toBe(true);
        expect(onClosed).not.toHaveBeenCalled();
        expect(fetchBookedHours).not.toHaveBeenCalled();
        expect(result.current.pending).toBe(false);
    });

    it('shows a generic toast when reopen throws', async () => {
        vi.mocked(APIReopenStudioDay).mockRejectedValue(new Error('offline'));
        const { result } = renderClosedDay();
        act(() => {
            result.current.openDialog();
        });

        await act(async () => {
            await result.current.reopenDay();
        });

        expect(showToast).toHaveBeenCalledWith('Не удалось открыть день.', 'error');
        expect(result.current.dialogOpen).toBe(true);
        expect(result.current.pending).toBe(false);
    });

    it('does not call the API while offline', async () => {
        const { result } = renderClosedDay(false);

        await act(async () => {
            await result.current.closeDay('', false);
            await result.current.reopenDay();
        });

        expect(APICloseStudioDay).not.toHaveBeenCalled();
        expect(APIReopenStudioDay).not.toHaveBeenCalled();
        expect(showToast).toHaveBeenCalledWith(
            'Нет подключения к интернету. Попробуйте позже.',
            'error',
        );
        expect(showToast).toHaveBeenCalledTimes(2);
    });

    it('ignores a second close while the first request is still pending', async () => {
        let resolveClose: ((value: Response) => void) | undefined;
        vi.mocked(APICloseStudioDay).mockImplementation(() => new Promise((resolve) => {
            resolveClose = resolve;
        }));
        const { result } = renderClosedDay();

        let first: Promise<void> | undefined;
        act(() => {
            first = result.current.closeDay('', false);
        });
        expect(result.current.pending).toBe(true);

        await act(async () => {
            await result.current.closeDay('ещё раз', true);
        });
        expect(APICloseStudioDay).toHaveBeenCalledTimes(1);

        await act(async () => {
            resolveClose?.(jsonResponse(200, { notified: 0, affectedUsers: 0 }));
            await first;
        });
        expect(result.current.pending).toBe(false);
        expect(showToast).toHaveBeenCalledWith('День закрыт. Сообщения не отправлялись.', 'success');
    });

    it('does nothing when no date is selected', async () => {
        const { result } = renderClosedDay(true, null);

        await act(async () => {
            await result.current.closeDay('', false);
        });

        expect(APICloseStudioDay).not.toHaveBeenCalled();
        expect(showToast).not.toHaveBeenCalled();
    });
});
