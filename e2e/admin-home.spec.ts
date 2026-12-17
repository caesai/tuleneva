/**
 * @file Главная админки: плитки ведут в существующие разделы, участник туда не попадает.
 */
import { devices, expect, test, type Page } from '@playwright/test';

const iphone = devices['iPhone 13'];

test.use({
    viewport: { width: iphone.viewport.width, height: 844 },
    userAgent: iphone.userAgent,
    isMobile: iphone.isMobile,
    hasTouch: iphone.hasTouch,
    deviceScaleFactor: iphone.deviceScaleFactor,
});

const TOKEN = 'e30.e30.sig';

const emptyStats = {
    month: '2026-12',
    hours: 0,
    sessions: 0,
    byType: [],
    members: [],
};

const emptyLedger = {
    currentMonth: '2026-12',
    nextMonth: '2027-01',
    ledgerStart: '2026-12',
    rate: null,
    rates: [],
    target: null,
    targets: [],
    summary: {
        month: '2026-12',
        billed: 0,
        paid: 0,
        outstanding: 0,
        overdue: 0,
        targetRubles: null,
        billedGap: null,
        paidGap: null,
        income: 0,
        stillNeeded: null,
    },
    payments: [],
    contributors: [],
};

const emptyMusicStats = {
    days: 7,
    summary: {
        plays: 0,
        downloads: 0,
        completes: 0,
        shares: 0,
        topSources: [],
        topTracks: [],
    },
    tracks: {},
    albums: {},
    playlists: {},
};

/**
 * Сессия без боевого API.
 * @param page Страница Playwright
 * @param role Роль в ответе /api/auth/session
 */
const signIn = async (page: Page, role: 'admin' | 'super_admin' | 'user') => {
    await page.addInitScript((token) => {
        localStorage.setItem('authToken', token);
    }, TOKEN);
    await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
        const path = new URL(route.request().url()).pathname;
        const json = (body: unknown) => route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(body),
        });
        if (path === '/api/auth/session') {
            await json({
                valid: true,
                token: TOKEN,
                authProvider: 'web',
                user: {
                    _id: 'admin1',
                    first_name: role === 'user' ? 'Анна' : 'Василий',
                    role,
                },
            });
            return;
        }
        if (path === '/api/users') {
            await json([]);
            return;
        }
        if (path === '/api/auth/invite/history') {
            await json({ live: [], history: [] });
            return;
        }
        if (path === '/api/bookings/stats') {
            await json(emptyStats);
            return;
        }
        if (path === '/api/rent/admin') {
            await json(emptyLedger);
            return;
        }
        if (path === '/api/music/admin/tracks') {
            await json({ tracks: [] });
            return;
        }
        if (path === '/api/music/admin/collections') {
            await json({ collections: [] });
            return;
        }
        if (path === '/api/music/admin/stats') {
            await json(emptyMusicStats);
            return;
        }
        await json({});
    });
};

test('админ открывает участников, аренду и брони и возвращается к плиткам', async ({ page }) => {
    await signIn(page, 'admin');
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('link', { name: /Участники/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Аренда/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Брони/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Музыка/ })).toHaveCount(0);

    await page.getByRole('link', { name: /Участники/ }).click();
    await expect(page.getByRole('heading', { name: 'Управление пользователями' })).toBeVisible();
    await page.getByRole('link', { name: 'К разделам' }).click();
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();

    await page.getByRole('link', { name: /^Аренда/ }).click();
    await expect(page.getByRole('heading', { name: 'Аренда', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'К разделам' }).click();
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();

    await page.getByRole('link', { name: /Брони/ }).click();
    await expect(page.getByRole('heading', { name: 'Брони' })).toBeVisible();
    await page.getByRole('link', { name: 'К разделам' }).click();
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();

    await page.getByRole('link', { name: 'К расписанию' }).click();
    await expect(page).toHaveURL(/\/app$/);
});

test('супер-админ открывает музыку из плитки', async ({ page }) => {
    await signIn(page, 'super_admin');
    await page.goto('/admin');
    const music = page.getByRole('link', { name: /Музыка/ });
    await expect(music).toBeVisible({ timeout: 20_000 });
    await music.click();
    await expect(page.getByRole('heading', { name: 'Музыка' })).toBeVisible();
    await page.getByRole('link', { name: 'К разделам' }).click();
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();
});

test('участник не открывает админку', async ({ page }) => {
    await signIn(page, 'user');
    for (const path of ['/admin', '/admin/users', '/admin/rent', '/admin/bookings', '/admin/music']) {
        await page.goto(path);
        await expect(page.getByRole('img', { name: 'Tuleneva 25' })).toBeVisible({ timeout: 20_000 });
        await expect(page.getByRole('link', { name: 'Музыка' })).toHaveAttribute('href', '/music');
        await expect(page.getByRole('heading', { name: 'Админ-панель' })).toHaveCount(0);
        await expect(page.getByRole('heading', { name: 'Управление пользователями' })).toHaveCount(0);
        await expect(page).toHaveURL(/\/$/);
    }
});

test('прямые адреса разделов по-прежнему открываются', async ({ page }) => {
    await signIn(page, 'admin');
    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { name: 'Управление пользователями' })).toBeVisible({
        timeout: 20_000,
    });
    await page.goto('/admin/rent');
    await expect(page.getByRole('heading', { name: 'Аренда', exact: true })).toBeVisible();
    await page.goto('/admin/bookings');
    await expect(page.getByRole('heading', { name: 'Брони' })).toBeVisible();
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();
});
