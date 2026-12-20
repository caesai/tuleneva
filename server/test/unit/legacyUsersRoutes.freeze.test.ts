import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * Замороженный список маршрутов `/api/users/*`.
 * Legacy info/register остаются в app.ts; админские — в users/userRoutes.ts.
 * Новый такой маршрут должен появляться только осознанно (и расширять этот список).
 */
const FROZEN_LEGACY_USERS_ROUTES = Object.freeze([
    'GET /api/users/info',
    'POST /api/users/register',
    'GET /api/users',
    'PUT /api/users/:id/role',
    'GET /api/users/:id/role-log',
    'PUT /api/users/:id/email-login',
    'DELETE /api/users/:id',
]);

/**
 * Извлекает объявленные в app.ts маршруты `/api/users…`.
 * @param source Текст app.ts
 * @returns Список строк вида "METHOD /api/users…"
 */
const extractAppUsersRoutes = (source: string): string[] => {
    const routes: string[] = [];
    const re = /app\.(get|post|put|delete|patch)\(\s*['`](\/api\/users[^'`]*)['`]/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) !== null) {
        routes.push(`${match[1].toUpperCase()} ${match[2]}`);
    }
    return routes;
};

/**
 * Извлекает маршруты `createUserRouter` и дополняет префикс `/api/users`.
 * @param source Текст userRoutes.ts
 * @returns Список строк вида "METHOD /api/users…"
 */
const extractUserRouterRoutes = (source: string): string[] => {
    const routes: string[] = [];
    const re = /router\.(get|post|put|delete|patch)\(\s*['`]([^'`]*)['`]/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) !== null) {
        const suffix = match[2] === '/' ? '' : match[2];
        routes.push(`${match[1].toUpperCase()} /api/users${suffix}`);
    }
    return routes;
};

describe('legacy /api/users routes freeze', () => {
    it('keeps the frozen set of /api/users routes in app.ts and userRoutes.ts', () => {
        const testDir = path.dirname(fileURLToPath(import.meta.url));
        const appSource = fs.readFileSync(path.resolve(testDir, '../../app.ts'), 'utf8');
        const userRoutesSource = fs.readFileSync(
            path.resolve(testDir, '../../users/userRoutes.ts'),
            'utf8',
        );
        const found = [
            ...extractAppUsersRoutes(appSource),
            ...extractUserRouterRoutes(userRoutesSource),
        ];
        expect(found).toEqual([...FROZEN_LEGACY_USERS_ROUTES]);
    });
});
