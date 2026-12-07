/**
 * @file Аренда в браузере: админ видит обоих, участник только себя,
 * колонка расписания и замок дня остаются на месте.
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

const annaMonth = {
    month: '2026-12',
    amountDue: 10000,
    paid: 0,
    outstanding: 10000,
    status: 'unpaid',
    overdue: false,
    dueOn: '2026-12-05',
    waived: false,
    payments: [],
};

const adminLedger = {
    currentMonth: '2026-12',
    nextMonth: '2027-01',
    ledgerStart: '2026-12',
    rate: { amountRubles: 10000, effectiveMonth: '2026-12' },
    rates: [{ amountRubles: 10000, effectiveMonth: '2026-12' }],
    target: null,
    targets: [],
    summary: {
        month: '2026-12',
        billed: 20000,
        paid: 4000,
        outstanding: 16000,
        overdue: 6000,
        targetRubles: null,
        billedGap: null,
        paidGap: null,
        income: 4000,
        stillNeeded: null,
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
            outstanding: 10000,
            months: [annaMonth],
        },
        {
            userId: borisId,
            displayName: 'Борис',
            username: 'boris',
            active: true,
            deleted: false,
            outstanding: 6000,
            months: [{
                ...annaMonth,
                paid: 4000,
                outstanding: 6000,
                status: 'partial',
                overdue: true,
            }],
        },
    ],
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
                ? {
                    contributor: true,
                    currentMonth: '2026-12',
                    active: true,
                    rate: { amountRubles: 10000, effectiveMonth: '2026-12' },
                    months: [annaMonth],
                }
                : {
                    contributor: false,
                    currentMonth: '2026-12',
                    active: false,
                    rate: null,
                    months: [],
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

test('админ отмечает аренду, участник видит только себя', async ({ page }) => {
    await openApp(page, 'admin', false);
    await page.goto('/admin/rent');
    const totals = page.getByRole('region', { name: 'Итоги месяца' });
    await expect(totals.getByText('4 000 ₽', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(totals.getByText('цель ещё не задана')).toHaveCount(0);
    await expect(totals.getByText(/Пришло/)).toHaveCount(0);
    await expect(page.getByRole('article', { name: 'Анна' })).toHaveCount(0);
    await page.getByRole('button', { name: /^Платежи/ }).click();
    const log = page.getByRole('region', { name: 'Платежи' });
    await expect(log.getByText(/Борис ·/)).toBeVisible();
    await expect(log.getByText(/Если доля за этот месяц/)).toHaveCount(0);
    await expect(log.getByText(/входит в приход месяца/)).toHaveCount(0);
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
    await page.getByRole('button', { name: /^Анна/ }).click();
    await page.getByRole('article', { name: 'Анна' }).getByRole('button', { name: 'Оплачено' }).click();
    await page.getByRole('button', { name: 'Закрыть' }).click();
    await page.getByRole('button', { name: /^Борис/ }).click();
    await expect(page.getByRole('article', { name: 'Борис' }).getByText('Частично, просрочено')).toBeVisible();
    await page.getByRole('article', { name: 'Борис' }).getByRole('button', { name: 'Частично' }).click();
    await page.getByLabel('Сколько приняли, ₽').fill('1000');
    await page.getByRole('button', { name: 'Записать', exact: true }).click();
    await page.getByRole('article', { name: 'Борис' }).getByRole('button', { name: 'Списать' }).click();
    await expect(page.getByRole('dialog', { name: /Списать/ })).toBeVisible();
    await page.getByRole('button', { name: 'Списать месяц' }).click();

    await openApp(page, 'user', true);
    await page.goto('/app/rent');
    await expect(page.getByText('10 000 ₽', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Сумму отмечает администратор студии.')).toHaveCount(0);
    await expect(page.getByText('К оплате')).toBeVisible();
    await expect(page.getByText(/до 5 декабря 2026/)).toBeVisible();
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
