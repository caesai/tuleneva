/**
 * @file Конфигурация Vitest для клиентских тестов.
 *
 * - jsdom-окружение и `globals: true` для совместимости с `describe/it/expect`
 *   без явного импорта;
 * - `@vitejs/plugin-react` для автоматического JSX-трансформа в тестах
 *   (без него падает `ReferenceError: React is not defined`);
 * - alias `@` → `./src` задан явно, потому что корневой `tsconfig.json`
 *   содержит только `references` и `vite-tsconfig-paths` не подхватывает
 *   `paths` из `tsconfig.app.json`;
 * - тесты лежат в `src/test` (unit и contracts), как `server/test`;
 *   из production-сборки их исключает `tsconfig.app.json`.
 */
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, './src'),
        },
    },
    test: {
        environment: 'jsdom',
        globals: true,
        testTimeout: 15000,
        setupFiles: ['./src/test/setup.ts'],
        include: ['src/test/**/*.test.{ts,tsx}'],
        coverage: {
            include: ['src/**/*.{ts,tsx}', 'shared/**/*.ts'],
            exclude: ['src/test/**', 'shared/test/**'],
        },
    },
});
