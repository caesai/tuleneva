/**
 * @file Главная: нота на орбите ведёт на /music.
 * Текстовой ссылки «Слушать» на главной нет.
 * На публичной музыке нет ссылки в приложение расписания.
 */
import { test, expect } from '@playwright/test';

test('music note on the home orbit opens /music', async ({ page }) => {
    // Орбита крутится, клик ждёт неподвижную точку.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    await expect(page.getByRole('link', { name: 'Слушать' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Telegram' })).toHaveCount(0);
    const note = page.getByRole('link', { name: 'Музыка' });
    await expect(note).toBeVisible();
    await note.click();

    await expect(page).toHaveURL(/\/music$/);
    await expect(page.getByRole('heading', { name: 'Музыка' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Расписание' })).toHaveCount(0);
});

test('envelope sends a message without showing owner contacts', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/contact', async (route) => {
        await route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true }),
        });
    });
    await page.goto('/');

    await page.getByRole('button', { name: 'Написать' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const text = await dialog.innerText();
    expect(text).not.toMatch(/@/);
    expect(text).not.toMatch(/t\.me/i);
    expect(text).not.toMatch(/mailto:/i);
    expect(text).not.toMatch(/\+\d[\d\s()-]{8,}/);
    await dialog.getByRole('textbox', { name: 'Сообщение' }).fill('Здравствуйте');
    await dialog.getByRole('button', { name: 'Отправить' }).click();
    await expect(dialog.getByText('Сообщение отправлено')).toBeVisible();
});
