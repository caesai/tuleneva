/**
 * @file Главная: орбита и письмо студии без контактов владельца.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LandingScreen } from '@/components/LandingScreen/LandingScreen.tsx';

vi.mock('@/hooks/usePageMeta.ts', () => ({
    usePageMeta: vi.fn(),
}));

const { postContact } = vi.hoisted(() => ({
    postContact: vi.fn(),
}));

vi.mock('@/api/contact.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/contact.api.ts')>('@/api/contact.api.ts');
    return {
        ...actual,
        APIPostContact: (...args: unknown[]) => postContact(...args),
    };
});

const jsonResponse = (status: number, body: unknown): Response => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
} as Response);

describe('LandingScreen', () => {
    beforeEach(() => {
        postContact.mockReset();
    });

    it('держит ноту, ВК и YouTube на орбите без Telegram', () => {
        render(
            <MemoryRouter>
                <LandingScreen />
            </MemoryRouter>,
        );

        expect(screen.queryByRole('link', { name: 'Слушать' })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Telegram' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Показать соцсети студии' })).not.toBeInTheDocument();

        expect(screen.getByRole('navigation', { name: 'Ссылки студии' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Музыка' })).toHaveAttribute('href', '/music');
        expect(screen.getByRole('link', { name: 'ВКонтакте' })).toHaveAttribute('href', 'https://vk.com/tuleneva25');
        expect(screen.getByRole('link', { name: 'YouTube' })).toHaveAttribute('href', 'https://www.youtube.com/@tuleneva25');
        expect(screen.getByRole('button', { name: 'Написать' })).toBeInTheDocument();
    });

    it('opens a message form that does not show owner contacts', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <LandingScreen />
            </MemoryRouter>,
        );

        await user.click(screen.getByRole('button', { name: 'Написать' }));
        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveTextContent('Сообщение');
        expect(dialog).toHaveTextContent('Контакт для ответа (по желанию)');

        const html = dialog.innerHTML;
        expect(html).not.toMatch(/mailto:/i);
        expect(html).not.toMatch(/t\.me/i);
        expect(html).not.toMatch(/tel:/i);
        expect(html).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
        expect(dialog.textContent ?? '').not.toMatch(/@[A-Za-z0-9_]{3,}/);
        expect(html).not.toMatch(/\+\d[\d\s()-]{8,}/);

        const honeypot = dialog.querySelector('input[name="website"]');
        expect(honeypot).toHaveAttribute('tabindex', '-1');
        expect(honeypot).toHaveAttribute('autocomplete', 'off');
    });

    it('asks for a message before sending', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <LandingScreen />
            </MemoryRouter>,
        );
        await user.click(screen.getByRole('button', { name: 'Написать' }));
        await user.click(screen.getByRole('button', { name: 'Отправить' }));
        expect(screen.getByRole('alert')).toHaveTextContent('Напишите сообщение');
        expect(postContact).not.toHaveBeenCalled();
    });

    it('submits the message and shows success', async () => {
        const user = userEvent.setup();
        postContact.mockResolvedValue(jsonResponse(201, { ok: true }));
        render(
            <MemoryRouter>
                <LandingScreen />
            </MemoryRouter>,
        );
        await user.click(screen.getByRole('button', { name: 'Написать' }));
        await user.type(screen.getByRole('textbox', { name: 'Сообщение' }), '  Здравствуйте  ');
        await user.type(screen.getByRole('textbox', { name: /Контакт для ответа/ }), ' @guest ');
        fireEvent.change(screen.getByRole('dialog').querySelector('input[name="website"]') as HTMLInputElement, {
            target: { value: '' },
        });
        await user.click(screen.getByRole('button', { name: 'Отправить' }));

        expect(await screen.findByRole('status')).toHaveTextContent('Сообщение отправлено');
        expect(screen.queryByRole('link', { name: 'Получить ответ в Telegram' })).not.toBeInTheDocument();
        expect(postContact).toHaveBeenCalledWith({
            message: 'Здравствуйте',
            contact: '@guest',
        });
    });

    it('offers a Telegram reply link after submit when the server returns one', async () => {
        const user = userEvent.setup();
        postContact.mockResolvedValue(jsonResponse(201, {
            ok: true,
            telegramReplyUrl: 'https://t.me/tuleneva25_bot?start=msg_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        }));
        render(
            <MemoryRouter>
                <LandingScreen />
            </MemoryRouter>,
        );
        await user.click(screen.getByRole('button', { name: 'Написать' }));
        await user.type(screen.getByRole('textbox', { name: 'Сообщение' }), 'Здравствуйте');
        await user.click(screen.getByRole('button', { name: 'Отправить' }));

        expect(await screen.findByRole('status')).toHaveTextContent('Сообщение отправлено');
        const link = screen.getByRole('link', { name: 'Получить ответ в Telegram' });
        expect(link).toHaveAttribute(
            'href',
            'https://t.me/tuleneva25_bot?start=msg_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        );
        expect(screen.getByText(/Откройте бота и нажмите Start/)).toBeInTheDocument();
    });

    it('shows a rate-limit error from the server', async () => {
        const user = userEvent.setup();
        postContact.mockResolvedValue(jsonResponse(429, {
            message: 'Слишком много сообщений. Подождите немного.',
        }));
        render(
            <MemoryRouter>
                <LandingScreen />
            </MemoryRouter>,
        );
        await user.click(screen.getByRole('button', { name: 'Написать' }));
        await user.type(screen.getByRole('textbox', { name: 'Сообщение' }), 'ещё раз');
        await user.click(screen.getByRole('button', { name: 'Отправить' }));
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Слишком много сообщений. Подождите немного.',
        );
    });

    it('shows loading while the request is in flight', async () => {
        const user = userEvent.setup();
        let finish: (response: Response) => void = () => {};
        postContact.mockReturnValue(new Promise<Response>((resolve) => {
            finish = resolve;
        }));
        render(
            <MemoryRouter>
                <LandingScreen />
            </MemoryRouter>,
        );
        await user.click(screen.getByRole('button', { name: 'Написать' }));
        await user.type(screen.getByRole('textbox', { name: 'Сообщение' }), 'жду');
        await user.click(screen.getByRole('button', { name: 'Отправить' }));
        expect(screen.getByRole('button', { name: 'Отправка...' })).toBeDisabled();
        finish(jsonResponse(201, { ok: true }));
        expect(await screen.findByRole('status')).toHaveTextContent('Сообщение отправлено');
    });

    it('не отправляет письмо дважды в одном тике', async () => {
        const user = userEvent.setup();
        let finish: (response: Response) => void = () => {};
        postContact.mockReturnValue(new Promise<Response>((resolve) => {
            finish = resolve;
        }));
        render(
            <MemoryRouter>
                <LandingScreen />
            </MemoryRouter>,
        );
        await user.click(screen.getByRole('button', { name: 'Написать' }));
        await user.type(screen.getByRole('textbox', { name: 'Сообщение' }), 'дважды');
        const form = screen.getByRole('dialog').querySelector('form');
        expect(form).not.toBeNull();
        form!.requestSubmit();
        form!.requestSubmit();
        expect(postContact).toHaveBeenCalledTimes(1);
        finish(jsonResponse(201, { ok: true }));
        expect(await screen.findByRole('status')).toHaveTextContent('Сообщение отправлено');
    });

    it('показывает статус проверки приглашения', () => {
        render(
            <MemoryRouter>
                <LandingScreen inviteChecking />
            </MemoryRouter>,
        );
        expect(screen.getByRole('status')).toHaveTextContent('Проверяем приглашение…');
    });
});
