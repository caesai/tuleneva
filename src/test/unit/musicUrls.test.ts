/**
 * @file Версия байтов в URL обложки и MP3. Старый ответ без номера остаётся на нуле.
 */
import { describe, expect, it } from 'vitest';
import {
    collectionCoverDisplayUrl,
    collectionCoverThumbUrl,
    collectionCoverUrl,
    trackAudioUrl,
    trackCoverDisplayUrl,
    trackCoverThumbUrl,
    trackCoverUrl,
} from '@/api/music.api.ts';

describe('music media urls', () => {
    it('добавляет v и подставляет 0, если версии нет', () => {
        expect(trackAudioUrl('abc', 3)).toBe('/api/music/tracks/abc/audio?v=3');
        expect(trackCoverUrl('abc', 2)).toBe('/api/music/tracks/abc/cover?v=2');
        expect(trackCoverThumbUrl('abc', 2)).toBe('/api/music/tracks/abc/thumb?v=2');
        expect(collectionCoverUrl('alb', 4)).toBe('/api/music/collections/alb/cover?v=4');
        expect(collectionCoverThumbUrl('alb', 4)).toBe('/api/music/collections/alb/thumb?v=4');
        expect(trackCoverDisplayUrl('abc', 2, 1200)).toBe('/api/music/tracks/abc/display?v=2&w=1200');
        expect(collectionCoverDisplayUrl('alb', 4)).toBe('/api/music/collections/alb/display?v=4&w=960');
        expect(trackAudioUrl('abc')).toBe('/api/music/tracks/abc/audio?v=0');
        expect(trackCoverUrl('abc', null)).toBe('/api/music/tracks/abc/cover?v=0');
        expect(trackCoverThumbUrl('abc')).toBe('/api/music/tracks/abc/thumb?v=0');
        expect(collectionCoverUrl('alb', -1)).toBe('/api/music/collections/alb/cover?v=0');
        expect(collectionCoverThumbUrl('alb', null)).toBe('/api/music/collections/alb/thumb?v=0');
        expect(trackCoverDisplayUrl('abc', null, 960)).toBe('/api/music/tracks/abc/display?v=0&w=960');
        expect(collectionCoverDisplayUrl('alb', -1, 1200)).toBe('/api/music/collections/alb/display?v=0&w=1200');
        expect(trackAudioUrl('abc', 1.5)).toBe('/api/music/tracks/abc/audio?v=0');
    });
});
