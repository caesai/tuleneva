/**
 * @file Стартовый HTML рисует логотип без ожидания отдельного SVG.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('boot html', () => {
    it('вшивает логотип и на главной ставит размер лендинга', () => {
        const template = readFileSync(path.join(process.cwd(), 'index.template.html'), 'utf8');
        const built = readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
        for (const html of [template, built]) {
            expect(html).toContain('data-boot-logo');
            expect(html).toContain('<svg data-boot-logo');
            expect(html).toContain('data-boot-landing');
            expect(html).toContain('width: 12em');
            expect(html).not.toContain('src="/logo_main512.svg" alt="Загрузка"');
        }
    });
});
