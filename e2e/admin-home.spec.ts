/**
 * @file Главная админки: плитки ведут в существующие разделы, участник туда не попадает.
 */
import { devices, expect, test, type Page } from '@playwright/test';
import { bookingMonthKey, formatBookingMonthTitle, shiftBookingMonth } from '../shared/bookingStats';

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
    goals: [],
};

/**
 * Сводка, которую рисует /admin/stats без боевого API.
 * @param period Период из query
 * @param month Месяц, если период — месяц
 * @returns Тело GET /api/music/admin/stats
 */
const musicStatsPayload = (period: string, month: string) => ({
    period: {
        kind: period,
        ...(period === 'month' ? { month } : {}),
        from: period === 'all' ? null : '2026-12-10T21:00:00.000Z',
        to: '2026-12-17T21:00:00.000Z',
        granularity: period === 'all' ? 'month' : 'day',
    },
    summary: { plays: 4, completes: 2, downloads: 1, shares: 1 },
    timeline: [
        { bucket: '2026-12-16', label: '16 дек', plays: 1, completes: 0, downloads: 0, shares: 0 },
        { bucket: '2026-12-17', label: '17 дек', plays: 3, completes: 2, downloads: 1, shares: 1 },
    ],
    sources: [{ source: '', count: 2 }, { source: 'share', count: 2 }],
    tracks: [{
        trackId: 't1',
        title: 'Ночь',
        credits: 'Север',
        albumTitle: 'Тишина',
        published: true,
        plays: 4,
        completes: 2,
        downloads: 1,
        shares: 1,
    }],
});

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
        if (path === '/api/contact/unread-count') {
            await json({ unreadCount: role === 'super_admin' ? 2 : 0 });
            return;
        }
        if (path === '/api/contact' && route.request().method() === 'GET') {
            const unread = role === 'super_admin' ? 2 : 0;
            await json({
                messages: role === 'super_admin' ? [{
                    id: 'm1',
                    message: 'Можно в субботу?',
                    contact: null,
                    read: false,
                    createdAt: '2026-12-17T09:00:00.000Z',
                }] : [],
                unreadCount: unread,
            });
            return;
        }
        if (path === '/api/contact/m1/read' && route.request().method() === 'PATCH') {
            await json({
                message: {
                    id: 'm1',
                    message: 'Можно в субботу?',
                    contact: null,
                    read: true,
                    createdAt: '2026-12-17T09:00:00.000Z',
                },
            });
            return;
        }
        if (path === '/api/music/admin/stats') {
            const url = new URL(route.request().url());
            const period = url.searchParams.get('period') ?? '7d';
            const month = url.searchParams.get('month') ?? bookingMonthKey();
            await json(musicStatsPayload(period, month));
            return;
        }
        await json({});
    });
};

test('админ открывает участников, аренду, брони, музыку и статистику', async ({ page }) => {
    await signIn(page, 'admin');
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('link', { name: /Участники/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Аренда/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Брони/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Музыка/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Статистика/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Сообщения/ })).toHaveCount(0);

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

    await page.getByRole('link', { name: /Музыка/ }).click();
    await expect(page.getByRole('heading', { name: 'Музыка' })).toBeVisible();
    await expect(page.getByText(/только администратор/)).toHaveCount(0);
    await page.getByRole('link', { name: 'К разделам' }).click();
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();

    await page.getByRole('link', { name: /Статистика/ }).click();
    await expect(page.getByRole('heading', { name: 'Статистика' })).toBeVisible();
    await expect(page.getByText(/только администратор/)).toHaveCount(0);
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
    await expect(page.getByRole('link', { name: /Сообщения/ })).toContainText('2');
    await music.click();
    await expect(page.getByRole('heading', { name: 'Музыка' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Статистика' })).toHaveAttribute('href', '/admin/stats');
    await page.getByRole('link', { name: 'К разделам' }).click();
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();
});

test('участник не открывает админку', async ({ page }) => {
    await signIn(page, 'user');
    for (const path of ['/admin', '/admin/users', '/admin/rent', '/admin/bookings', '/admin/music', '/admin/stats', '/admin/messages']) {
        await page.goto(path);
        await expect(page.getByRole('img', { name: 'Tuleneva 25' })).toBeVisible({ timeout: 20_000 });
        await expect(page.getByRole('link', { name: 'Музыка' })).toHaveAttribute('href', '/music');
        await expect(page.getByRole('heading', { name: 'Админ-панель' })).toHaveCount(0);
        await expect(page.getByRole('heading', { name: 'Управление пользователями' })).toHaveCount(0);
        await expect(page).toHaveURL(/\/$/);
    }
});

test('супер-админ смотрит статистику музыки на телефоне', async ({ page }) => {
    await signIn(page, 'super_admin');
    await page.goto('/admin/stats');
    await expect(page.getByRole('heading', { name: 'Статистика' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: 'Музыка' })).toBeVisible();
    await expect(page.getByText('50% от прослушиваний')).toBeVisible();
    await expect(page.getByRole('row', { name: /Ночь/ })).toBeVisible();
    await expect(page.getByText('Без метки')).toBeVisible();
    const phoneOverflow = await page.evaluate(() => (
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    ));
    expect(phoneOverflow).toBe(false);

    const current = bookingMonthKey();
    const previous = shiftBookingMonth(current, -1);
    await page.getByRole('tab', { name: 'Месяц' }).click();
    await expect(page.getByRole('heading', { name: formatBookingMonthTitle(current) })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Следующий месяц' })).toBeDisabled();
    await page.getByRole('button', { name: 'Предыдущий месяц' }).click();
    await expect(page.getByRole('heading', { name: formatBookingMonthTitle(previous!) })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Следующий месяц' })).toBeEnabled();

    await page.setViewportSize({ width: 1280, height: 800 });
    const wideOverflow = await page.evaluate(() => (
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    ));
    expect(wideOverflow).toBe(false);
    await page.getByRole('link', { name: 'К разделам' }).click();
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();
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
    await page.goto('/admin/music');
    await expect(page.getByRole('heading', { name: 'Музыка' })).toBeVisible();
    await page.goto('/admin/stats');
    await expect(page.getByRole('heading', { name: 'Статистика' })).toBeVisible();
    await page.goto('/admin/messages');
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Сообщения' })).toHaveCount(0);
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();
});

test('супер-админ читает письмо с главной', async ({ page }) => {
    await signIn(page, 'super_admin');
    await page.goto('/admin/messages');
    await expect(page.getByRole('heading', { name: 'Сообщения' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Можно в субботу?')).toBeVisible();
    await expect(page.getByText('Новое')).toBeVisible();
    await page.getByRole('button', { name: 'Отметить прочитанным' }).click();
    await expect(page.getByText('Новое')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Отметить непрочитанным' })).toBeVisible();
});
