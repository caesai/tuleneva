/**
 * @file Большой кадр ужимается, превью списка меньше полного объекта.
 */
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
    COVER_DISPLAY_EDGE,
    COVER_JPEG_QUALITY,
    COVER_THUMB_EDGE,
    COVER_THUMB_QUALITY,
    prepareStoredCover,
    renderCoverThumb,
} from '../../music/coverImage';
import { noisyJpeg } from '../helpers/largeCover';

describe('prepareStoredCover', () => {
    it('хранит выбранный кадр: 1200 px, JPEG 80, превью 128 px качества 70', () => {
        expect(COVER_DISPLAY_EDGE).toBe(1200);
        expect(COVER_JPEG_QUALITY).toBe(80);
        expect(COVER_THUMB_EDGE).toBe(128);
        expect(COVER_THUMB_QUALITY).toBe(70);
    });

    it('ужимает широкую обложку и не раздувает мелкую', async () => {
        const large = await noisyJpeg(1500, 3);
        const stored = await prepareStoredCover(large, { extension: 'jpg', contentType: 'image/jpeg' });
        const meta = await sharp(stored.body).metadata();
        expect(stored.contentType).toBe('image/jpeg');
        expect(stored.extension).toBe('jpg');
        expect(meta.width).toBeLessThanOrEqual(COVER_DISPLAY_EDGE);
        expect(meta.height).toBeLessThanOrEqual(COVER_DISPLAY_EDGE);
        expect(stored.body.length).toBeLessThan(large.length);

        const small = await sharp({
            create: { width: 80, height: 40, channels: 3, background: '#336699' },
        }).jpeg({ quality: 60 }).toBuffer();
        const kept = await prepareStoredCover(small, { extension: 'jpg', contentType: 'image/jpeg' });
        const keptMeta = await sharp(kept.body).metadata();
        expect(keptMeta.width).toBeLessThanOrEqual(80);
        expect(keptMeta.height).toBeLessThanOrEqual(40);
        expect(kept.body.length).toBeLessThanOrEqual(small.length);
    });

    it('оставляет байты, которые не открываются', async () => {
        const fake = Buffer.alloc(24);
        fake[0] = 0xff;
        fake[1] = 0xd8;
        fake[2] = 0xff;
        fake[10] = 7;
        const stored = await prepareStoredCover(fake, { extension: 'jpg', contentType: 'image/jpeg' });
        expect(stored.body).toBe(fake);
        expect(stored.extension).toBe('jpg');
    });
});

describe('renderCoverThumb', () => {
    it('собирает квадрат из полного кадра и не возвращает его целиком', async () => {
        const large = await noisyJpeg(1254, 5);
        const thumb = await renderCoverThumb(large);
        const meta = await sharp(thumb).metadata();
        expect(meta.width).toBeLessThanOrEqual(COVER_THUMB_EDGE);
        expect(meta.height).toBeLessThanOrEqual(COVER_THUMB_EDGE);
        expect(thumb.length).toBeLessThan(large.length / 5);
        expect(thumb.equals(large)).toBe(false);
    });
});
