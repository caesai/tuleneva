/**
 * @file Большой кадр ужимается, превью списка меньше полного объекта.
 */
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { COVER_PAGE_WIDTHS } from '../../../shared/coverPage';
import {
    COVER_DISPLAY_EDGE,
    COVER_JPEG_QUALITY,
    COVER_PAGE_WEBP_QUALITY,
    COVER_THUMB_EDGE,
    COVER_THUMB_QUALITY,
    coverObjectDigest,
    forgetCoverPage,
    parseCoverPageWidth,
    prepareStoredCover,
    renderCoverDisplay,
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

describe('renderCoverDisplay', () => {
    it('собирает WebP 960 и 1200 и не увеличивает мелкий кадр', async () => {
        expect(COVER_PAGE_WIDTHS).toEqual([960, 1200]);
        expect(COVER_PAGE_WEBP_QUALITY).toBe(75);
        expect(parseCoverPageWidth(undefined)).toBe(960);
        expect(parseCoverPageWidth('1200')).toBe(1200);
        expect(parseCoverPageWidth(['960'])).toBe(960);
        expect(parseCoverPageWidth('640')).toBeNull();
        expect(parseCoverPageWidth('1200px')).toBeNull();

        const large = await noisyJpeg(1300, 6);
        const narrow = await renderCoverDisplay(large, 960);
        const wide = await renderCoverDisplay(large, 1200);
        const narrowMeta = await sharp(narrow).metadata();
        const wideMeta = await sharp(wide).metadata();
        expect(narrowMeta.format).toBe('webp');
        expect(wideMeta.format).toBe('webp');
        expect(narrowMeta.width).toBe(960);
        expect(wideMeta.width).toBe(1200);
        expect(narrow.length).toBeLessThan(wide.length);
        expect(wide.length).toBeLessThan(large.length);
        expect(narrow.equals(large)).toBe(false);

        const small = await sharp({
            create: { width: 40, height: 20, channels: 3, background: '#336699' },
        }).jpeg().toBuffer();
        const kept = await renderCoverDisplay(small, 1200);
        const keptMeta = await sharp(kept).metadata();
        expect(keptMeta.format).toBe('webp');
        expect(keptMeta.width).toBeLessThanOrEqual(40);
        expect(keptMeta.height).toBeLessThanOrEqual(20);
    });
});

describe('coverObjectDigest', () => {
    it('помнит sha256 и забывает его вместе с кадром страницы', async () => {
        let body = Buffer.from('one');
        let opens = 0;
        const storage = {
            async open() {
                opens += 1;
                return {
                    stream: Readable.from([body]),
                    start: 0,
                    end: body.length - 1,
                    total: body.length,
                    contentType: 'image/jpeg',
                };
            },
            async put() {
                return undefined;
            },
            async delete() {
                return undefined;
            },
        };
        const key = 'music/digest-test/cover.jpg';
        const first = await coverObjectDigest(storage, key, 1);
        expect(first).toBe(createHash('sha256').update(Buffer.from('one')).digest('hex'));
        expect(opens).toBe(1);
        body = Buffer.from('two');
        expect(await coverObjectDigest(storage, key, 1)).toBe(first);
        expect(opens).toBe(1);
        forgetCoverPage(key, 1);
        const next = await coverObjectDigest(storage, key, 1);
        expect(next).toBe(createHash('sha256').update(Buffer.from('two')).digest('hex'));
        expect(next).not.toBe(first);
        expect(opens).toBe(2);
        expect(await coverObjectDigest(null, key, 1)).toBeNull();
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
