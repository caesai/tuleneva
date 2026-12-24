/**
 * @file Кэш миниатюр черновика: тот же `?v=` не качается снова, новая версия качается.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTrackBlob } from '@/api/music.api.ts';
import {
    clearDraftCoverThumbCache,
    loadDraftCoverThumb,
    peekDraftCoverThumb,
} from '@/pages/AdminMusicPage/draftCoverThumb.ts';

vi.mock('@/api/music.api.ts', () => ({
    fetchTrackBlob: vi.fn(),
}));

describe('draftCoverThumb', () => {
    beforeEach(() => {
        clearDraftCoverThumbCache();
        vi.mocked(fetchTrackBlob).mockReset();
        vi.mocked(fetchTrackBlob).mockImplementation(async (path: string) => `blob:${path}`);
    });

    afterEach(() => {
        clearDraftCoverThumbCache();
    });

    it('повтор того же адреса не качает файл снова', async () => {
        const src = '/api/music/tracks/t1/thumb?v=2';
        await expect(loadDraftCoverThumb(src)).resolves.toBe(`blob:${src}`);
        await expect(loadDraftCoverThumb(src)).resolves.toBe(`blob:${src}`);
        expect(fetchTrackBlob).toHaveBeenCalledTimes(1);
        expect(peekDraftCoverThumb(src)).toBe(`blob:${src}`);
    });

    it('параллельные запросы одного адреса делят одну загрузку', async () => {
        const src = '/api/music/collections/c1/thumb?v=1';
        let release: ((url: string) => void) | undefined;
        vi.mocked(fetchTrackBlob).mockImplementationOnce(() => new Promise((resolve) => {
            release = resolve;
        }));
        const first = loadDraftCoverThumb(src);
        const second = loadDraftCoverThumb(src);
        expect(fetchTrackBlob).toHaveBeenCalledTimes(1);
        release?.(`blob:${src}`);
        await expect(Promise.all([first, second])).resolves.toEqual([`blob:${src}`, `blob:${src}`]);
        expect(fetchTrackBlob).toHaveBeenCalledTimes(1);
    });

    it('новая версия обложки качается отдельно и не отдаёт старый blob', async () => {
        const previous = '/api/music/tracks/t1/thumb?v=2';
        const next = '/api/music/tracks/t1/thumb?v=3';
        await loadDraftCoverThumb(previous);
        await expect(loadDraftCoverThumb(next)).resolves.toBe(`blob:${next}`);
        expect(fetchTrackBlob).toHaveBeenCalledTimes(2);
        expect(fetchTrackBlob).toHaveBeenNthCalledWith(1, previous);
        expect(fetchTrackBlob).toHaveBeenNthCalledWith(2, next);
        expect(peekDraftCoverThumb(previous)).toBe(`blob:${previous}`);
        expect(peekDraftCoverThumb(next)).toBe(`blob:${next}`);
    });

    it('после ошибки тот же адрес можно скачать снова', async () => {
        const src = '/api/music/tracks/t1/thumb?v=2';
        vi.mocked(fetchTrackBlob).mockRejectedValueOnce(new Error('Не удалось открыть файл.'));
        await expect(loadDraftCoverThumb(src)).rejects.toThrow('Не удалось открыть файл.');
        expect(peekDraftCoverThumb(src)).toBeNull();
        await expect(loadDraftCoverThumb(src)).resolves.toBe(`blob:${src}`);
        expect(fetchTrackBlob).toHaveBeenCalledTimes(2);
    });
});
