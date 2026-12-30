/**
 * @file Ширина кадра страницы и общий URL плеера, когда обложка та же.
 */
import { describe, expect, it } from 'vitest';
import { coverDisplayWidth, playerCoverUrl } from '@/music/coverDisplay.ts';

const same = 'a'.repeat(64);

describe('coverDisplayWidth', () => {
    it('берёт 960 на телефоне 2x и 1200, когда пикселей больше', () => {
        expect(coverDisplayWidth(390, 2)).toBe(960);
        expect(coverDisplayWidth(390, 3)).toBe(1200);
        expect(coverDisplayWidth(320, 3)).toBe(960);
        expect(coverDisplayWidth(1280, 1)).toBe(960);
        expect(coverDisplayWidth(1280, 2)).toBe(1200);
        expect(coverDisplayWidth(0, 3)).toBe(1200);
        expect(coverDisplayWidth(390, 0)).toBe(960);
    });
});

describe('playerCoverUrl', () => {
    const collection = {
        id: 'alb',
        hasCover: true,
        coverVersion: 3,
        coverDigest: same,
    };

    it('повторяет URL героя, если кадр тот же, и берёт свой, если кадр другой', () => {
        expect(playerCoverUrl({
            id: 't1',
            hasCover: true,
            coverVersion: 2,
            coverDigest: same,
        }, collection, 1200)).toBe('/api/music/collections/alb/display?v=3&w=1200');

        expect(playerCoverUrl({
            id: 't2',
            hasCover: true,
            coverVersion: 4,
            coverDigest: 'b'.repeat(64),
        }, collection, 960)).toBe('/api/music/tracks/t2/display?v=4&w=960');

        expect(playerCoverUrl({
            id: 't3',
            hasCover: true,
            coverVersion: 1,
        }, collection, 960)).toBe('/api/music/tracks/t3/display?v=1&w=960');

        expect(playerCoverUrl({
            id: 't4',
            hasCover: false,
            coverDigest: same,
        }, collection, 960)).toBeNull();

        expect(playerCoverUrl({
            id: 't1',
            hasCover: true,
            coverVersion: 2,
            coverDigest: same,
        }, null, 960)).toBe('/api/music/tracks/t1/display?v=2&w=960');
    });
});
