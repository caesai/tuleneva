/**
 * @file Обложка для APIC: JPEG и PNG как есть, WebP в JPEG, мусор не роняет тег.
 */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { coverBytesForApic } from '../../music/musicDownload';

describe('coverBytesForApic', () => {
    it('кладёт JPEG и PNG без перекодирования и переводит WebP', async () => {
        const jpeg = await sharp({
            create: { width: 8, height: 8, channels: 3, background: { r: 20, g: 40, b: 60 } },
        }).jpeg().toBuffer();
        const png = await sharp({
            create: { width: 8, height: 8, channels: 3, background: { r: 9, g: 8, b: 7 } },
        }).png().toBuffer();
        const webp = await sharp({
            create: { width: 8, height: 8, channels: 3, background: { r: 1, g: 2, b: 3 } },
        }).webp().toBuffer();

        const asJpeg = await coverBytesForApic(jpeg);
        const asPng = await coverBytesForApic(png);
        const asWebp = await coverBytesForApic(webp);
        expect(asJpeg).toEqual({ mime: 'image/jpeg', bytes: jpeg });
        expect(asPng).toEqual({ mime: 'image/png', bytes: png });
        expect(asWebp?.mime).toBe('image/jpeg');
        expect(asWebp?.bytes[0]).toBe(0xff);
        expect(asWebp?.bytes[1]).toBe(0xd8);
        expect(asWebp?.bytes.equals(webp)).toBe(false);
    });

    it('пропускает битый кадр', async () => {
        const broken = Buffer.concat([
            Buffer.from('RIFF'),
            Buffer.alloc(4),
            Buffer.from('WEBP'),
            Buffer.from('nope'),
        ]);
        expect(await coverBytesForApic(broken)).toBeNull();
        expect(await coverBytesForApic(Buffer.from('not-an-image!!'))).toBeNull();
    });
});
