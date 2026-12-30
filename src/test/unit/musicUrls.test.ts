/**
 * @file Версия байтов в URL обложки и MP3. Старый ответ без номера остаётся на нуле.
 */
import { describe, expect, it } from 'vitest';
import {
    collectionCoverDisplayUrl,
    collectionCoverThumbUrl,
    collectionCoverUrl,
    collectionDownloadUrl,
    trackAudioUrl,
    trackCoverDisplayUrl,
    trackCoverThumbUrl,
    trackCoverUrl,
    trackDownloadUrl,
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

    it('меняет адрес скачивания вместе с байтами, текстом и чужой обложкой', () => {
        const track = {
            id: 'abc',
            title: 'Ночь',
            credits: 'Анна',
            audioVersion: 2,
            coverVersion: 3,
        };
        const href = trackDownloadUrl(track);
        expect(href).toContain('/api/music/tracks/abc/download?');
        expect(href).toContain('v=2');
        expect(href).toContain('c=3');
        expect(href).toContain('m=');
        expect(href).not.toContain('from=');
        expect(trackDownloadUrl(track)).toBe(href);
        expect(trackDownloadUrl({ ...track, title: 'День' })).not.toBe(href);
        expect(trackDownloadUrl({ ...track, credits: 'Мария' })).not.toBe(href);
        expect(trackDownloadUrl({ ...track, audioVersion: 4 })).toContain('v=4');
        expect(trackDownloadUrl({ ...track, audioVersion: null, coverVersion: undefined })).toContain('v=0');
        const withArt = trackDownloadUrl({
            ...track,
            artworkFromId: 'alb',
            artworkCoverVersion: 5,
            albumTitle: 'Север',
            trackNumber: 2,
            trackCount: 8,
        });
        expect(withArt).toContain('from=alb');
        expect(withArt).toContain('fromv=5');
        expect(withArt).not.toBe(href);
        expect(trackDownloadUrl({ ...track, albumTitle: 'Юг' })).not.toBe(href);
    });

    it('собирает адрес ZIP альбома и меняет его вместе с составом', () => {
        const album = {
            id: 'alb',
            title: 'Север',
            coverVersion: 4,
            tracks: [{
                id: 'a',
                title: 'Ночь',
                credits: 'Анна',
                audioVersion: 2,
                coverVersion: 1,
            }],
        };
        const href = collectionDownloadUrl(album);
        expect(href).toContain('/api/music/collections/alb/download?');
        expect(href).toContain('c=4');
        expect(href).toContain('m=');
        expect(href).not.toContain('from=');
        expect(collectionDownloadUrl(album)).toBe(href);
        expect(collectionDownloadUrl({ ...album, title: 'Юг' })).not.toBe(href);
        expect(collectionDownloadUrl({
            ...album,
            tracks: [{ ...album.tracks[0], audioVersion: 5 }],
        })).not.toBe(href);
        expect(collectionDownloadUrl({ ...album, coverVersion: null })).toContain('c=0');
    });
});
