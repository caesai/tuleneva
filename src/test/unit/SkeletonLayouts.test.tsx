/**
 * @file Скелеты админки повторяют живую вёрстку, без старой сводки библиотеки.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import {
    LibrarySkeleton,
    StatsSkeleton,
    UsersSkeleton,
} from '@/components/Skeleton/layouts.tsx';

const skeletonCss = readFileSync(
    path.resolve(process.cwd(), 'src/components/Skeleton/skeleton.module.css'),
    'utf8',
);

describe('admin skeletons', () => {
    it('библиотека без карточки сводки и с высокими вкладками', () => {
        const { container } = render(<LibrarySkeleton />);
        expect(container.querySelector('[class*="summary"]')).toBeNull();
        expect(skeletonCss).toMatch(/\.libraryRow[\s\S]*min-width: 720px/);
        expect(container.innerHTML).toContain('64');
    });

    it('ряды людей выше прежних 44px', () => {
        render(<UsersSkeleton />);
        expect(skeletonCss).toMatch(/\.userRow[\s\S]*min-height:\s*72px/);
    });

    it('сводка статистики держит место под таблицу и источники', () => {
        const { container } = render(<StatsSkeleton />);
        expect(container.querySelectorAll('[class*="MuiSkeleton"]').length).toBeGreaterThanOrEqual(8);
    });

    it('пауза скелета не прячет кости полностью', () => {
        expect(skeletonCss).toMatch(/\.hold\s*\{[^}]*opacity:\s*0\.38/);
        expect(skeletonCss).not.toMatch(/\.hold\s*\{[^}]*visibility:\s*hidden/);
    });
});
