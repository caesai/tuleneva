/**
 * @file robots.txt не предлагает закрытые разделы и указывает карту публичных страниц.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const robotsPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../public/robots.txt',
);

describe('robots.txt', () => {
    const text = fs.readFileSync(robotsPath, 'utf8');

    it('закрывает админку, расписание и API и указывает sitemap', () => {
        expect(text).toMatch(/Disallow:\s*\/admin/);
        expect(text).toMatch(/Disallow:\s*\/app/);
        expect(text).toMatch(/Disallow:\s*\/api\//);
        expect(text).toMatch(/Allow:\s*\//);
        expect(text).toContain('Sitemap: https://tuleneva25.ru/music/sitemap.xml');
    });
});
