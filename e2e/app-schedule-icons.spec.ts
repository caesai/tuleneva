/**
 * @file Расписание /app на iPhone: календарь по центру на прежней ширине,
 * почта и админка — в верхней шапке, не на стрелках и слотах.
 */
import { devices, expect, test, type Page } from '@playwright/test';

const iphone = devices['iPhone 13'];

test.use({
    /* Высота экрана iPhone 13, без панели Safari: в Mini App её нет. */
    viewport: { width: iphone.viewport.width, height: 844 },
    userAgent: iphone.userAgent,
    isMobile: iphone.isMobile,
    hasTouch: iphone.hasTouch,
    deviceScaleFactor: iphone.deviceScaleFactor,
});

const ADMIN_TOKEN = 'e30.e30.sig';

/**
 * Расписание без боевого API.
 * @param page - Страница Playwright
 * @param options - Роль, закрытый день и число непрочитанных писем
 */
const openSchedule = async (
    page: Page,
    options: {
        role: 'super_admin' | 'user';
        closed?: boolean;
        note?: string;
        /** Ответ GET /api/contact/unread-count. По умолчанию писем нет. */
        unread?: number;
    } = { role: 'super_admin' },
) => {
    const role = options.role ?? 'super_admin';
    await page.addInitScript((token) => {
        localStorage.setItem('authToken', token);
    }, ADMIN_TOKEN);
    await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/api/auth/session') {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    valid: true,
                    token: ADMIN_TOKEN,
                    authProvider: 'web',
                    user: {
                        _id: role === 'user' ? 'user1' : 'admin1',
                        first_name: role === 'user' ? 'Member' : 'Admin',
                        role,
                    },
                }),
            });
            return;
        }
        if (path.startsWith('/api/timetable')) {
            const date = new URL(route.request().url()).searchParams.get('date') ?? '';
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    result: [],
                    closed: options.closed && date ? [date] : [],
                }),
            });
            return;
        }
        if (path === '/api/contact/unread-count') {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ unreadCount: options.unread ?? 0 }),
            });
            return;
        }
        if (path.startsWith('/api/hours')) {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    hours: [],
                    closed: options.closed === true,
                    note: options.note ?? '',
                }),
            });
            return;
        }
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: '{}',
        });
    });
    await page.goto('/app');
};

test('на расписании нет входа в музыку, иконки не накрывают стрелки', async ({ page }) => {
    await openSchedule(page);

    await expect(page.getByRole('link', { name: 'Музыка' })).toHaveCount(0);

    const email = page.getByRole('button', { name: 'Вход в браузере' });
    const lock = page.getByRole('button', { name: 'Закрыть день' });
    const admin = page.getByRole('button', { name: 'Админ-панель' });
    const nextMonth = page.getByRole('button', { name: 'Следующий месяц' });
    await expect(email).toBeVisible({ timeout: 20_000 });
    await expect(lock).toBeVisible();
    await expect(admin).toBeVisible();
    await expect(nextMonth).toBeVisible();
    await expect(page.getByRole('button', { name: 'Закрыть день' })).toHaveCount(1);
    await expect(page.getByRole('status', { name: 'Студия закрыта' })).toHaveCount(0);

    const emailBox = await email.boundingBox();
    const lockBox = await lock.boundingBox();
    const adminBox = await admin.boundingBox();
    const nextBox = await nextMonth.boundingBox();
    expect(emailBox).not.toBeNull();
    expect(lockBox).not.toBeNull();
    expect(adminBox).not.toBeNull();
    expect(nextBox).not.toBeNull();
    if (!emailBox || !lockBox || !adminBox || !nextBox) {
        return;
    }

    expect(emailBox.width).toBeGreaterThanOrEqual(44);
    expect(emailBox.height).toBeGreaterThanOrEqual(44);
    expect(lockBox.width).toBeGreaterThanOrEqual(44);
    expect(lockBox.height).toBeGreaterThanOrEqual(44);
    expect(adminBox.width).toBeGreaterThanOrEqual(44);
    expect(adminBox.height).toBeGreaterThanOrEqual(44);
    expect(emailBox.x + emailBox.width).toBeLessThanOrEqual(lockBox.x + 1);
    expect(lockBox.x + lockBox.width).toBeLessThanOrEqual(adminBox.x + 1);
    expect(Math.abs(emailBox.y - adminBox.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(lockBox.y - adminBox.y)).toBeLessThanOrEqual(2);
    expect(overlaps(emailBox, nextBox)).toBe(false);
    expect(overlaps(lockBox, nextBox)).toBe(false);
    expect(overlaps(adminBox, nextBox)).toBe(false);

    const calendar = page.getByRole('grid', { name: /2026/ });
    const calendarBox = await calendar.boundingBox();
    const viewport = page.viewportSize();
    expect(calendarBox).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (calendarBox && viewport) {
        const center = calendarBox.x + calendarBox.width / 2;
        expect(Math.abs(center - viewport.width / 2)).toBeLessThan(12);
        expect(calendarBox.width).toBeGreaterThanOrEqual(300);
        expect(calendarBox.width).toBeLessThanOrEqual(340);
    }

    const slots = page.getByRole('button', { name: /^Слот / });
    const slotCount = await slots.count();
    expect(slotCount).toBeGreaterThan(0);
    for (let index = 0; index < slotCount; index += 1) {
        const slotBox = await slots.nth(index).boundingBox();
        if (!slotBox) {
            continue;
        }
        expect(overlaps(emailBox, slotBox)).toBe(false);
        expect(overlaps(lockBox, slotBox)).toBe(false);
        expect(overlaps(adminBox, slotBox)).toBe(false);
    }

    const headerPosition = await email.evaluate((node) => {
        const header = node.closest('header');
        return header ? getComputedStyle(header).position : '';
    });
    expect(headerPosition).toBe('sticky');

    await page.screenshot({
        path: '/opt/cursor/artifacts/app-schedule-pill-iphone.png',
        fullPage: false,
    });

    const scrollLock = await page.evaluate(() => ({
        html: getComputedStyle(document.documentElement).overflow,
        body: getComputedStyle(document.body).overflow,
    }));
    expect(scrollLock.html).toBe('hidden');
    expect(scrollLock.body).toBe('hidden');

    const scroller = page.locator('[data-hours-scroll]');
    await scroller.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
    });
    const emailAfterScroll = await email.boundingBox();
    expect(emailAfterScroll).not.toBeNull();
    if (emailAfterScroll) {
        expect(Math.abs(emailAfterScroll.y - emailBox.y)).toBeLessThan(2);
        expect(Math.abs(emailAfterScroll.x - emailBox.x)).toBeLessThan(2);
    }
    await page.screenshot({
        path: '/opt/cursor/artifacts/app-schedule-pill-scrolled-iphone.png',
        fullPage: false,
    });
});

test('кнопка брони остаётся над нижним краем, часы листаются', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await openSchedule(page);
    await page.evaluate(() => {
        document.documentElement.style.setProperty('--tg-viewport-stable-height', '640px');
        document.documentElement.style.setProperty('--tg-viewport-content-safe-area-inset-bottom', '48px');
    });

    const slot = page.getByRole('button', { name: /свободен$/ }).and(page.locator(':enabled')).first();
    await expect(slot).toBeVisible({ timeout: 20_000 });
    await slot.click();

    const book = page.getByRole('button', { name: 'Забронировать' });
    await expect(book).toBeVisible();
    const screenBox = await page.locator('[data-schedule-screen]').boundingBox();
    const bookBox = await book.boundingBox();
    expect(screenBox).not.toBeNull();
    expect(bookBox).not.toBeNull();
    if (!screenBox || !bookBox) {
        return;
    }
    const gap = screenBox.y + screenBox.height - (bookBox.y + bookBox.height);
    expect(gap).toBeGreaterThanOrEqual(40);
    expect(gap).toBeLessThanOrEqual(64);
    expect(bookBox.y + bookBox.height).toBeLessThanOrEqual(640);

    const scroller = page.locator('[data-hours-scroll]');
    const overflow = await scroller.evaluate((node) => node.scrollHeight > node.clientHeight + 8);
    expect(overflow).toBe(true);
    await scroller.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
    });
    const bookAfter = await book.boundingBox();
    expect(bookAfter).not.toBeNull();
    if (bookAfter) {
        expect(Math.abs(bookAfter.y - bookBox.y)).toBeLessThan(2);
    }

    await page.screenshot({
        path: '/opt/cursor/artifacts/app-schedule-dock-iphone.png',
        fullPage: false,
    });

    await page.getByRole('button', { name: 'Закрыть день' }).click();
    await expect(page.getByRole('dialog', { name: 'Закрыть день' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Закрыть без уведомления' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Закрыть и уведомить' })).toHaveCount(0);
    await expect(page.getByText(/уведомлять некого/)).toBeVisible();
    await page.screenshot({
        path: '/opt/cursor/artifacts/app-schedule-close-dialog-iphone.png',
        fullPage: false,
    });
});

test('закрытый день виден всем, замок только у администратора', async ({ page }) => {
    await openSchedule(page, { role: 'user', closed: true, note: 'ремонт' });
    await expect(page.getByRole('status', { name: 'Студия закрыта' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('ремонт')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Закрыть день' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Открыть день' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Админ-панель' })).toHaveCount(0);

    await openSchedule(page, { role: 'super_admin', closed: true, note: 'ремонт' });
    await expect(page.getByRole('status', { name: 'Студия закрыта' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Закрыть день' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Открыть день' }).click();
    await expect(page.getByRole('dialog', { name: 'Открыть день' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Закрыть и уведомить' })).toHaveCount(0);
    await expect(page.getByText(/не отправляются/)).toBeVisible();
    await page.screenshot({
        path: '/opt/cursor/artifacts/app-schedule-closed-day-iphone.png',
        fullPage: false,
    });
});

test('у super_admin точка на админке, только когда есть непрочитанные', async ({ page }) => {
    await openSchedule(page, { unread: 0 });
    const quiet = page.getByRole('button', { name: 'Админ-панель', exact: true });
    await expect(quiet).toBeVisible({ timeout: 20_000 });
    await expect(quiet.locator('span')).toHaveCount(0);

    await openSchedule(page, { unread: 2 });
    const admin = page.getByRole('button', { name: 'Админ-панель, есть непрочитанные' });
    await expect(admin).toBeVisible({ timeout: 20_000 });
    await expect(admin.locator('span')).toBeVisible();
    await page.screenshot({
        path: '/opt/cursor/artifacts/app-admin-unread-dot-iphone.png',
        fullPage: false,
    });
    await admin.click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();
});

/**
 * Прямоугольники пересекаются.
 * @param a - Первый бокс
 * @param b - Второй бокс
 * @returns true, если области наезжают друг на друга
 */
const overlaps = (
    a: { x: number; y: number; width: number; height: number },
    b: { x: number; y: number; width: number; height: number },
): boolean => a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
