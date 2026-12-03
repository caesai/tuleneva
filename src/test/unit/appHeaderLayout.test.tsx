/**
 * @file Шапка музыки держит белую полосу выше экрана. Расписание этот класс не получает.
 * Визуальный прогон вебвью Telegram здесь неподъёмен: jsdom не рисует iOS.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import css from '@/components/AppHeader/AppHeader.module.css';

const headerCss = readFileSync(
    path.resolve(process.cwd(), 'src/components/AppHeader/AppHeader.module.css'),
    'utf8',
);

describe('AppHeader на страницах с обложкой', () => {
    it('включает полосу над экраном только по holdTop', () => {
        const music = render(
            <MemoryRouter>
                <AppHeader title="Музыка" holdTop />
            </MemoryRouter>,
        );
        expect(music.container.querySelector('header')).toHaveClass(css.bar, css.barHold);
        music.unmount();

        const schedule = render(
            <MemoryRouter>
                <AppHeader title="Расписание" />
            </MemoryRouter>,
        );
        const bar = schedule.container.querySelector('header');
        expect(bar).toHaveClass(css.bar);
        expect(bar).not.toHaveClass(css.barHold);
    });

    it('фон липкой шапки продолжается выше viewport и не занимает место в потоке', () => {
        expect(headerCss).toMatch(/position:\s*sticky/);
        expect(headerCss).toMatch(/--header-bleed:\s*200px/);
        expect(headerCss).toMatch(/top:\s*calc\(-1 \* var\(--header-bleed\)\)/);
        expect(headerCss).toMatch(/margin-top:\s*calc\(-1 \* var\(--header-bleed\)\)/);
        expect(headerCss).toContain('z-index: 20');
    });
});
