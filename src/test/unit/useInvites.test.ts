/**
 * @file Загрузка инвайтов, генерация, отзыв, история, копирование и ошибки {@link useInvites}.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
    APIGenerateInvite,
    APIGetInviteHistory,
    APIRevokeInvite,
} from '@/api/user.api.ts';
import { useInvites } from '@/hooks/useInvites.ts';

const mockUseAuth = vi.fn();

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => mockUseAuth(),
}));

vi.mock('@/api/user.api.ts', () => ({
    APIGenerateInvite: vi.fn(),
    APIGetInviteHistory: vi.fn(),
    APIRevokeInvite: vi.fn(),
}));

const liveInvite = {
    code: 'livecode1',
    multiUse: true,
    useCount: 2,
    expiresAt: '2026-12-27T00:00:00.000Z',
    usedAt: null,
    revokedAt: null,
};

const historyInvite = {
    code: 'oldcode99',
    multiUse: false,
    useCount: 1,
    expiresAt: '2026-12-01T00:00:00.000Z',
    usedAt: '2026-12-02T00:00:00.000Z',
    revokedAt: null,
};

/**
 * Успешный JSON-ответ.
 * @param body Тело
 * @returns Response-подобный объект
 */
const ok = (body: unknown) => ({
    ok: true,
    status: 200,
    json: async () => body,
}) as Response;

/**
 * Отказ с JSON `{ message }`.
 * @param status HTTP-статус
 * @param message Текст ошибки
 * @returns Response-подобный объект
 */
const fail = (status: number, message: string) => ({
    ok: false,
    status,
    json: async () => ({ message }),
}) as Response;

/**
 * Ждёт первую загрузку истории.
 * @param result Результат renderHook
 */
const waitForHistory = async (result: { current: ReturnType<typeof useInvites> }) => {
    await waitFor(() => {
        expect(APIGetInviteHistory).toHaveBeenCalled();
        expect(result.current.live).toEqual([liveInvite]);
        expect(result.current.historyLoading).toBe(false);
    });
};

describe('useInvites', () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    beforeEach(() => {
        mockUseAuth.mockReset();
        mockUseAuth.mockReturnValue({
            authStatus: 'authenticated',
            user: {
                _id: 'admin-1',
                first_name: 'Admin',
                role: 'admin',
            },
        });
        vi.mocked(APIGetInviteHistory).mockReset();
        vi.mocked(APIGenerateInvite).mockReset();
        vi.mocked(APIRevokeInvite).mockReset();
        vi.mocked(APIGetInviteHistory).mockResolvedValue(ok({
            live: [liveInvite],
            history: [historyInvite],
        }));
        vi.mocked(APIGenerateInvite).mockImplementation(async (body) => ok({
            code: 'abc',
            inviteLink: 'https://t.me/bot?startapp=abc',
            telegramInviteLink: 'https://t.me/bot?startapp=abc',
            webInviteLink: 'https://test.example/?invite=abc',
            allowedProviders: body?.allowedProviders,
            multiUse: body?.multiUse,
        }));
        vi.mocked(APIRevokeInvite).mockResolvedValue(ok({ revoked: true }));
        alertSpy.mockClear();
        errorSpy.mockClear();
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: vi.fn().mockResolvedValue(undefined) },
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('loads live invites and history after an admin session is ready', async () => {
        const { result } = renderHook(() => useInvites());

        await waitForHistory(result);
        expect(result.current.history).toEqual([historyInvite]);
        expect(APIGetInviteHistory).toHaveBeenCalledTimes(1);
    });

    it('retries invite history once after 403', async () => {
        vi.mocked(APIGetInviteHistory)
            .mockResolvedValueOnce(fail(403, 'Access denied'))
            .mockResolvedValueOnce(ok({
                live: [liveInvite],
                history: [historyInvite],
            }));

        const { result } = renderHook(() => useInvites());

        await waitForHistory(result);
        expect(APIGetInviteHistory).toHaveBeenCalledTimes(2);
    });

    it('does not load history while the session is still loading', async () => {
        mockUseAuth.mockReturnValue({
            authStatus: 'loading',
            user: null,
        });

        renderHook(() => useInvites());
        await act(async () => {
            await Promise.resolve();
        });

        expect(APIGetInviteHistory).not.toHaveBeenCalled();
    });

    it('does not load history for a non-admin role', async () => {
        mockUseAuth.mockReturnValue({
            authStatus: 'authenticated',
            user: {
                _id: 'user-1',
                first_name: 'User',
                role: 'user',
            },
        });

        renderHook(() => useInvites());
        await act(async () => {
            await Promise.resolve();
        });

        expect(APIGetInviteHistory).not.toHaveBeenCalled();
    });

    it('keeps previous lists when history request fails', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        vi.mocked(APIGetInviteHistory).mockResolvedValueOnce(fail(500, 'nope'));
        await act(async () => {
            result.current.openOptions();
            await result.current.generate();
        });

        await waitFor(() => {
            expect(APIGetInviteHistory).toHaveBeenCalledTimes(2);
        });
        expect(result.current.live).toEqual([liveInvite]);
        expect(result.current.history).toEqual([historyInvite]);
    });

    it('logs a network error and leaves lists empty', async () => {
        vi.mocked(APIGetInviteHistory).mockRejectedValueOnce(new Error('offline'));

        const { result } = renderHook(() => useInvites());

        await waitFor(() => {
            expect(errorSpy).toHaveBeenCalled();
        });
        expect(result.current.live).toEqual([]);
        expect(result.current.history).toEqual([]);
    });

    it('resets the options form when opening invite settings', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.setAllowTelegram(false);
            result.current.setAllowWeb(false);
            result.current.setInitialRole('user');
            result.current.setMultiUse(true);
            result.current.openOptions();
        });

        expect(result.current.optionsOpen).toBe(true);
        expect(result.current.allowTelegram).toBe(true);
        expect(result.current.allowWeb).toBe(true);
        expect(result.current.initialRole).toBe('guest');
        expect(result.current.multiUse).toBe(false);
    });

    it('sets the initial role to user when a shared chat invite is enabled', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
            result.current.setMultiUse(true);
        });

        expect(result.current.multiUse).toBe(true);
        expect(result.current.initialRole).toBe('user');
    });

    it('alerts when generating without any login provider', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
            result.current.setAllowTelegram(false);
            result.current.setAllowWeb(false);
        });
        await act(async () => {
            await result.current.generate();
        });

        expect(alertSpy).toHaveBeenCalledWith('Выберите хотя бы один способ входа');
        expect(APIGenerateInvite).not.toHaveBeenCalled();
        expect(result.current.resultOpen).toBe(false);
    });

    it('creates a web-only invite and hides the telegram link', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
            result.current.setAllowTelegram(false);
        });
        await act(async () => {
            await result.current.generate();
        });

        expect(APIGenerateInvite).toHaveBeenCalledWith({
            initialRole: 'guest',
            allowedProviders: ['web'],
            multiUse: false,
        });
        expect(result.current.optionsOpen).toBe(false);
        expect(result.current.resultOpen).toBe(true);
        expect(result.current.inviteLink).toBeNull();
        expect(result.current.webInviteLink).toBe('https://test.example/?invite=abc');
        expect(result.current.allowedProviders).toEqual(['web']);
        expect(APIGetInviteHistory).toHaveBeenCalledTimes(2);
    });

    it('creates a multi-use invite that can be revoked', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
            result.current.setMultiUse(true);
        });
        await act(async () => {
            await result.current.generate();
        });

        expect(APIGenerateInvite).toHaveBeenCalledWith({
            initialRole: 'user',
            allowedProviders: ['telegram', 'web'],
            multiUse: true,
        });
        expect(result.current.code).toBe('abc');
        expect(result.current.inviteLink).toBe('https://t.me/bot?startapp=abc');

        await act(async () => {
            await result.current.revoke();
        });

        expect(APIRevokeInvite).toHaveBeenCalledWith('abc');
        expect(result.current.revoked).toBe(true);
        expect(APIGetInviteHistory).toHaveBeenCalledTimes(3);
    });

    it('alerts when generation is rejected by the server', async () => {
        vi.mocked(APIGenerateInvite).mockResolvedValueOnce(fail(500, 'server said no'));
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
        });
        await act(async () => {
            await result.current.generate();
        });

        expect(alertSpy).toHaveBeenCalledWith('Не удалось сгенерировать ссылку');
        expect(result.current.resultOpen).toBe(false);
        expect(result.current.generating).toBe(false);
    });

    it('alerts a generic error when generation throws', async () => {
        vi.mocked(APIGenerateInvite).mockRejectedValueOnce(new Error('offline'));
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
        });
        await act(async () => {
            await result.current.generate();
        });

        expect(errorSpy).toHaveBeenCalled();
        expect(alertSpy).toHaveBeenCalledWith('Произошла ошибка');
        expect(result.current.resultOpen).toBe(false);
    });

    it('does not revoke when there is no current invite code', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        await act(async () => {
            await result.current.revoke();
        });

        expect(APIRevokeInvite).not.toHaveBeenCalled();
    });

    it('alerts when revoke is rejected by the server', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
            result.current.setMultiUse(true);
        });
        await act(async () => {
            await result.current.generate();
        });

        vi.mocked(APIRevokeInvite).mockResolvedValueOnce(fail(500, 'cannot close'));
        await act(async () => {
            await result.current.revoke();
        });

        expect(alertSpy).toHaveBeenCalledWith('Не удалось закрыть ссылку');
        expect(result.current.revoked).toBe(false);
        expect(result.current.revoking).toBe(false);
    });

    it('alerts a generic error when revoke throws', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
            result.current.setMultiUse(true);
        });
        await act(async () => {
            await result.current.generate();
        });

        vi.mocked(APIRevokeInvite).mockRejectedValueOnce(new Error('offline'));
        await act(async () => {
            await result.current.revoke();
        });

        expect(alertSpy).toHaveBeenCalledWith('Произошла ошибка');
        expect(result.current.revoked).toBe(false);
    });

    it('copies the telegram invite link and clears the copied flag after 2s', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
        });
        await act(async () => {
            await result.current.generate();
        });

        vi.useFakeTimers();
        await act(async () => {
            await result.current.copyLink();
        });

        expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://t.me/bot?startapp=abc');
        expect(result.current.copied).toBe(true);

        act(() => {
            vi.advanceTimersByTime(2000);
        });
        expect(result.current.copied).toBe(false);
    });

    it('falls back to execCommand when clipboard write fails', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        act(() => {
            result.current.openOptions();
        });
        await act(async () => {
            await result.current.generate();
        });

        vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('denied'));
        const execCommand = vi.fn().mockReturnValue(true);
        Object.defineProperty(document, 'execCommand', {
            configurable: true,
            value: execCommand,
        });

        await act(async () => {
            await result.current.copyLink();
        });

        expect(execCommand).toHaveBeenCalledWith('copy');
        expect(result.current.copied).toBe(true);
        expect(document.querySelector('textarea')).toBeNull();
    });

    it('does not copy when there is no telegram invite link', async () => {
        const { result } = renderHook(() => useInvites());
        await waitForHistory(result);

        await act(async () => {
            await result.current.copyLink();
        });

        expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
        expect(result.current.copied).toBe(false);
    });
});
