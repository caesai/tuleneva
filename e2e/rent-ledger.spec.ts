/**
 * @file Аренда в браузере: админ видит цели и участников, участник — цели без чужих платежей.
 * Колонка расписания и замок дня остаются на месте.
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
const annaId = 'a'.repeat(24);
const borisId = 'b'.repeat(24);

const rentGoalId = 'e'.repeat(24);

const adminLedger = {
    currentMonth: '2026-12',
    nextMonth: '2027-01',
    ledgerStart: '2026-12',
    goals: [{
        id: rentGoalId,
        title: 'Аренда',
        kind: 'permanent',
        main: true,
        openedMonth: '2026-12',
        retiredMonth: null,
        amounts: [{ amountRubles: 50000, effectiveMonth: '2026-12' }],
        sortOrder: 0,
    }],
    summary: {
        month: '2026-12',
        potRubles: 4000,
        goals: [{
            id: rentGoalId,
            title: 'Аренда',
            kind: 'permanent',
            main: true,
            amountRubles: 50000,
            coveredRubles: 4000,
            remainingRubles: 46000,
        }],
        goalsTotalRubles: 50000,
        incomeRubles: 0,
        stillNeededRubles: 46000,
    },
    payments: [{
        id: 'd'.repeat(24),
        source: 'charge',
        month: '2026-12',
        amountRubles: 4000,
        paidOn: '2026-12-06T09:00:00.000Z',
        payerName: 'Борис',
        userId: borisId,
        note: '',
    }],
    contributors: [
        {
            userId: annaId,
            displayName: 'Анна',
            username: 'anna',
            active: true,
            deleted: false,
        },
        {
            userId: borisId,
            displayName: 'Борис',
            username: 'boris',
            active: true,
            deleted: false,
        },
    ],
};

const memberLedger = {
    contributor: true,
    currentMonth: '2026-12',
    active: true,
    summary: adminLedger.summary,
    transfers: [],
};

/**
 * Сессия и ответы аренды без боевого API.
 * @param page Страница
 * @param role Кто вошёл
 * @param contributor Виден ли вход в свою аренду
 */
const openApp = async (
    page: Page,
    role: 'admin' | 'user',
    contributor: boolean,
) => {
    await page.addInitScript((token) => {
        localStorage.setItem('authToken', token);
    }, TOKEN);
    await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
        const path = new URL(route.request().url()).pathname;
        const json = (body: unknown, status = 200) => route.fulfill({
            status,
            contentType: 'application/json',
            body: JSON.stringify(body),
        });
        if (path === '/api/auth/session') {
            await json({
                valid: true,
                token: TOKEN,
                authProvider: 'web',
                user: {
                    _id: role === 'admin' ? 'admin1' : annaId,
                    first_name: role === 'admin' ? 'Василий' : 'Анна',
                    role: role === 'admin' ? 'admin' : 'user',
                },
            });
            return;
        }
        if (path === '/api/config') {
            await json({ stealthMode: false });
            return;
        }
        if (path === '/api/rent/me') {
            await json(contributor
                ? memberLedger
                : {
                    contributor: false,
                    currentMonth: '2026-12',
                    active: false,
                    summary: null,
                    transfers: [],
                });
            return;
        }
        if (path === '/api/rent/admin') {
            await json(adminLedger);
            return;
        }
        if (path === '/api/users') {
            await json([
                { _id: annaId, first_name: 'Анна', role: 'user' },
                { _id: borisId, first_name: 'Борис', role: 'user' },
            ]);
            return;
        }
        if (path.startsWith('/api/timetable')) {
            await json({ result: [], closed: [] });
            return;
        }
        if (path.startsWith('/api/hours')) {
            await json({ hours: [], closed: false, note: '' });
            return;
        }
        if (path.includes('/payments')) {
            await json(adminLedger);
            return;
        }
        await json({});
    });
};

test('админ видит цели, участник не видит чужие платежи', async ({ page }) => {
    await openApp(page, 'admin', false);
    await page.goto('/admin/rent');
    const totals = page.getByRole('region', { name: 'Итоги месяца' });
    await expect(totals.getByText('4 000 ₽ из 50 000 ₽')).toBeVisible({ timeout: 20_000 });
    await expect(totals.getByText('Доход 0 ₽')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Оплачено' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Частично' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Списать' })).toHaveCount(0);
    await page.getByRole('button', { name: /^Платежи/ }).click();
    const log = page.getByRole('region', { name: 'Платежи' });
    await expect(log.getByText(/Борис ·/)).toBeVisible();
    await page.getByRole('button', { name: 'Закрыть' }).click();
    await page.getByRole('button', { name: 'Отметить платёж' }).click();
    await page.getByLabel('Кто заплатил').selectOption('other');
    await page.getByLabel('Имя').fill('Пётр');
    await page.getByLabel('Сумма платежа, рубли').fill('3000');
    await page.getByLabel('Заметка').fill('перевод');
    const movement = page.waitForRequest((request) => (
        request.method() === 'POST' && request.url().includes('/api/rent/admin/payments')
    ));
    await page.getByRole('button', { name: 'Записать платёж' }).click();
    expect((await movement).postDataJSON()).toMatchObject({
        month: '2026-12',
        amountRubles: 3000,
        payerName: 'Пётр',
        note: 'перевод',
    });
    await expect(page.getByRole('region', { name: 'Участники' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Анна' })).toHaveCount(0);
    await page.getByRole('button', { name: /^Участники/ }).click();
    const people = page.getByRole('region', { name: 'Участники' });
    const anna = people.getByRole('button', { name: 'Анна' });
    await expect(anna).toBeVisible();
    await expect(anna.getByText('@anna')).toBeVisible();
    await expect(anna.getByText('Пользователь')).toBeVisible();
    await anna.click();
    await expect(page.getByRole('article', { name: 'Анна' }).getByRole('button', { name: 'Убрать из списка' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Оплачено' })).toHaveCount(0);

    await openApp(page, 'user', true);
    await page.goto('/app/rent');
    await expect(page.getByText('4 000 ₽ из 50 000 ₽')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Доход 0 ₽')).toBeVisible();
    await expect(page.getByText('К оплате')).toHaveCount(0);
    await expect(page.getByText(/до 5 декабря 2026/)).toHaveCount(0);
    await expect(page.getByText('Борис')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Оплачено' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Записать платёж' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Платежи' })).toHaveCount(0);

    await page.goto('/app');
    await expect(page.getByRole('button', { name: 'Аренда' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Закрыть день' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Админ-панель' })).toHaveCount(0);
    const book = page.getByRole('button', { name: /свободен$/ }).first();
    await expect(book).toBeVisible();
});

test('у человека вне списка нет входа в аренду, замок админа на месте', async ({ page }) => {
    await openApp(page, 'user', false);
    await page.goto('/app');
    await expect(page.getByRole('button', { name: /свободен$/ }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Аренда' })).toHaveCount(0);

    await openApp(page, 'admin', false);
    await page.goto('/app');
    const lock = page.getByRole('button', { name: 'Закрыть день' });
    const admin = page.getByRole('button', { name: 'Админ-панель' });
    await expect(lock).toBeVisible({ timeout: 20_000 });
    await expect(admin).toBeVisible();
    await expect(page.getByRole('button', { name: 'Аренда' })).toHaveCount(0);
    const lockBox = await lock.boundingBox();
    const adminBox = await admin.boundingBox();
    expect(lockBox).not.toBeNull();
    expect(adminBox).not.toBeNull();
    if (lockBox && adminBox) {
        expect(lockBox.x + lockBox.width).toBeLessThanOrEqual(adminBox.x + 1);
    }
});
