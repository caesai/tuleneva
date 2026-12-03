/**
 * @file Шумная обложка больше кадра хранения. Сплошной цвет сжимается в несколько килобайт
 * и не показывает, что загрузка стала легче.
 */
import sharp from 'sharp';

/**
 * JPEG со стороной больше 1200 px.
 * @param edge Сторона квадрата
 * @param seed Сдвиг цвета, чтобы два файла не совпали
 * @returns Байты
 */
export const noisyJpeg = async (edge = 1500, seed = 1): Promise<Buffer> => {
    const raw = Buffer.alloc(edge * edge * 3);
    for (let y = 0; y < edge; y += 1) {
        for (let x = 0; x < edge; x += 1) {
            const i = (y * edge + x) * 3;
            raw[i] = (x + seed * 13) & 255;
            raw[i + 1] = (y + seed * 29) & 255;
            raw[i + 2] = ((x * 3) ^ (y * seed)) & 255;
        }
    }
    return sharp(raw, { raw: { width: edge, height: edge, channels: 3 } })
        .jpeg({ quality: 95 })
        .toBuffer();
};
