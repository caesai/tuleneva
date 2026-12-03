/**
 * @file Латинские slug из названий. Примеры, о которых договорились: kosmos и tyuleniy-zhyr.
 */
import { describe, expect, it } from 'vitest';
import { collectionPublicPath, slugifyTitle, trackPublicPath } from '../../../shared/musicSlug';

describe('slugifyTitle', () => {
    it('транслитерирует согласованные названия и оставляет цифры', () => {
        expect(slugifyTitle('Космос', 'track')).toBe('kosmos');
        expect(slugifyTitle('Тюленьй Жыр', 'album')).toBe('tyuleniy-zhyr');
        expect(slugifyTitle('7000', 'track')).toBe('7000');
    });

    it('убирает знаки и схлопывает пробелы', () => {
        expect(slugifyTitle('A & B <script>', 'album')).toBe('a-b-script');
        expect(slugifyTitle('Вечер', 'playlist')).toBe('vecher');
        expect(slugifyTitle('Сингл', 'track')).toBe('singl');
        expect(slugifyTitle('Hello, World!', 'track')).toBe('hello-world');
        expect(slugifyTitle('!!!', 'track')).toBe('track');
        expect(slugifyTitle('   ', 'album')).toBe('album');
    });

    it('собирает канонические пути', () => {
        expect(trackPublicPath('kosmos')).toBe('/music/track/kosmos');
        expect(collectionPublicPath('album', 'tyuleniy-zhyr')).toBe('/music/album/tyuleniy-zhyr');
        expect(collectionPublicPath('playlist', 'vecher')).toBe('/music/playlist/vecher');
    });
});
