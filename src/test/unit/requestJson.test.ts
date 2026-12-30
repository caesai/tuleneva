/**
 * @file Разбор JSON, повтор 401/403 и запасные фразы {@link requestJson}.
 */
import { describe, expect, it, vi } from 'vitest';
import { readJsonError, requestJson } from '@/api/requestJson.ts';

/**
 * JSON-ответ с телом.
 * @param status HTTP-статус
 * @param body Тело
 * @returns Response
 */
const jsonResponse = (status: number, body: unknown): Response => new Response(
    JSON.stringify(body),
    { status, headers: { 'Content-Type': 'application/json' } },
);

describe('requestJson', () => {
    it('parses a successful JSON body and returns the status', async () => {
        const result = await requestJson<{ id: string }>(
            async () => jsonResponse(200, { id: 'ok' }),
            'запасная',
        );

        expect(result).toEqual({ ok: true, data: { id: 'ok' }, status: 200 });
    });

    it('retries once after 401 and then parses the second body', async () => {
        const request = vi.fn()
            .mockResolvedValueOnce(jsonResponse(401, { message: 'нет сессии' }))
            .mockResolvedValueOnce(jsonResponse(200, { id: 'retry' }));

        const result = await requestJson<{ id: string }>(
            request,
            'запасная',
            { retryUnauthorized: true },
        );

        expect(request).toHaveBeenCalledTimes(2);
        expect(result).toEqual({ ok: true, data: { id: 'retry' }, status: 200 });
    });

    it('retries once after 403', async () => {
        const request = vi.fn()
            .mockResolvedValueOnce(jsonResponse(403, { message: 'нет прав' }))
            .mockResolvedValueOnce(jsonResponse(200, { ok: true }));

        const result = await requestJson<{ ok: boolean }>(
            request,
            'запасная',
            { retryUnauthorized: true },
        );

        expect(request).toHaveBeenCalledTimes(2);
        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.data).toEqual({ ok: true });
            expect(result.status).toBe(200);
        }
    });

    it('does not retry 401 when retry is off', async () => {
        const request = vi.fn().mockResolvedValue(jsonResponse(401, { message: 'нет сессии' }));

        const result = await requestJson(request, 'запасная');

        expect(request).toHaveBeenCalledTimes(1);
        expect(result).toEqual({
            ok: false,
            error: 'нет сессии',
            status: 401,
        });
    });

    it('reads message from an error JSON body', async () => {
        const result = await requestJson(
            async () => jsonResponse(400, { message: 'сумма не принята' }),
            'запасная',
        );

        expect(result).toEqual({
            ok: false,
            error: 'сумма не принята',
            status: 400,
        });
    });

    it('reads error from an error JSON body when that field is requested', async () => {
        const result = await requestJson(
            async () => jsonResponse(409, { error: 'уже занято' }),
            'запасная',
            { errorFields: ['error'] },
        );

        expect(result).toEqual({
            ok: false,
            error: 'уже занято',
            status: 409,
        });
    });

    it('prefers message over error when both fields are requested', async () => {
        const result = await requestJson(
            async () => jsonResponse(400, { message: 'из message', error: 'из error' }),
            'запасная',
            { errorFields: ['message', 'error'] },
        );

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toBe('из message');
        }
    });

    it('falls back when the error body is not JSON', async () => {
        const result = await requestJson(
            async () => new Response('not-json', { status: 500 }),
            'Не удалось открыть аренду',
        );

        expect(result).toEqual({
            ok: false,
            error: 'Не удалось открыть аренду',
            status: 500,
        });
    });

    it('falls back when the network request throws', async () => {
        const cause = new Error('offline');
        const result = await requestJson(
            async () => {
                throw cause;
            },
            'Не удалось загрузить брони',
        );

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toBe('Не удалось загрузить брони');
            expect(result.status).toBeUndefined();
            expect(result.cause).toBe(cause);
        }
    });

    it('propagates the HTTP status on failure', async () => {
        const result = await requestJson(
            async () => jsonResponse(404, { message: 'нет записи' }),
            'запасная',
        );

        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.status).toBe(404);
            expect(result.error).toBe('нет записи');
        }
    });

    it('does not parse a 204 body when emptySuccess is set', async () => {
        const result = await requestJson<void>(
            async () => new Response(null, { status: 204 }),
            'Не удалось удалить сообщение',
            { emptySuccess: true },
        );

        expect(result).toEqual({ ok: true, data: undefined, status: 204 });
    });

    it('uses a custom success reader', async () => {
        const result = await requestJson<{ id: string }>(
            async () => jsonResponse(200, { message: { id: 'm1' } }),
            'запасная',
            {
                readSuccess: async (response) => {
                    const data = await response.json() as { message?: { id: string } };
                    if (!data.message?.id) {
                        throw new Error('bad body');
                    }
                    return data.message;
                },
            },
        );

        expect(result).toEqual({ ok: true, data: { id: 'm1' }, status: 200 });
    });

    it('keeps the fallback phrase when ignoreErrorBody is set', async () => {
        const result = await requestJson(
            async () => jsonResponse(500, { message: 'скрытый текст' }),
            'Failed to fetch users',
            { ignoreErrorBody: true },
        );

        expect(result).toEqual({
            ok: false,
            error: 'Failed to fetch users',
            status: 500,
        });
    });
});

describe('readJsonError', () => {
    it('returns the fallback when message is missing', async () => {
        await expect(readJsonError(jsonResponse(500, {}), 'запасная')).resolves.toBe('запасная');
    });
});
