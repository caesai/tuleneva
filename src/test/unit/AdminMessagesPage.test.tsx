/**
 * @file Ящик /admin/messages: новые сверху, отметка и удаление.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminMessagesPage } from '@/pages/AdminMessagesPage/AdminMessagesPage.tsx';
import type { ContactMessageView } from '../../../shared/contactMessage.ts';

const listMessages = vi.fn();
const setRead = vi.fn();
const deleteMessage = vi.fn();
const replyMessage = vi.fn();

vi.mock('@/api/contact.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/contact.api.ts')>('@/api/contact.api.ts');
    return {
        ...actual,
        APIListContactMessages: (...args: unknown[]) => listMessages(...args),
        APISetContactRead: (...args: unknown[]) => setRead(...args),
        APIDeleteContactMessage: (...args: unknown[]) => deleteMessage(...args),
        APIReplyContactMessage: (...args: unknown[]) => replyMessage(...args),
    };
});

const jsonResponse = (status: number, body: unknown): Response => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
} as Response);

const newer: ContactMessageView = {
    id: 'new',
    message: 'Можно в субботу?',
    contact: '@guest',
    read: false,
    createdAt: '2026-06-01T21:30:00.000Z',
    telegramLinked: false,
    telegramUsername: null,
    telegramFirstName: null,
    thread: [],
};

const older: ContactMessageView = {
    id: 'old',
    message: 'Спасибо',
    contact: null,
    read: true,
    createdAt: '2026-05-01T10:00:00.000Z',
    telegramLinked: false,
    telegramUsername: null,
    telegramFirstName: null,
    thread: [],
};

const linked: ContactMessageView = {
    ...newer,
    telegramLinked: true,
    telegramUsername: 'guest',
    telegramFirstName: 'Мария',
    thread: [{ from: 'visitor', text: 'а вечером?', createdAt: '2026-06-01T22:00:00.000Z' }],
};

describe('AdminMessagesPage', () => {
    beforeEach(() => {
        listMessages.mockReset();
        setRead.mockReset();
        deleteMessage.mockReset();
        replyMessage.mockReset();
    });

    it('shows messages newest first with Moscow time and an unread mark', async () => {
        listMessages.mockResolvedValue(jsonResponse(200, {
            messages: [newer, older],
            unreadCount: 1,
        }));
        render(
            <MemoryRouter>
                <AdminMessagesPage />
            </MemoryRouter>,
        );

        const items = await screen.findAllByRole('listitem');
        expect(items[0]).toHaveTextContent('Можно в субботу?');
        expect(items[0]).toHaveTextContent('@guest');
        expect(items[0]).toHaveTextContent('Новое');
        expect(items[1]).toHaveTextContent('Спасибо');
        expect(items[1]).not.toHaveTextContent('Новое');

        const stamp = new Date(newer.createdAt).toLocaleString('ru-RU', {
            timeZone: 'Europe/Moscow',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
        expect(items[0].querySelector('time')).toHaveTextContent(stamp);
        expect(items[0].querySelector('time')).toHaveAttribute('dateTime', newer.createdAt);
        expect(screen.getByRole('link', { name: 'К разделам' })).toHaveAttribute('href', '/admin');
    });

    it('marks a message read and deletes it after confirmation', async () => {
        const user = userEvent.setup();
        listMessages.mockResolvedValue(jsonResponse(200, {
            messages: [newer],
            unreadCount: 1,
        }));
        setRead.mockResolvedValue(jsonResponse(200, {
            message: { ...newer, read: true },
        }));
        deleteMessage.mockResolvedValue(jsonResponse(204, null));
        render(
            <MemoryRouter>
                <AdminMessagesPage />
            </MemoryRouter>,
        );

        await user.click(await screen.findByRole('button', { name: 'Отметить прочитанным' }));
        expect(setRead).toHaveBeenCalledWith('new', true);
        expect(await screen.findByRole('button', { name: 'Отметить непрочитанным' })).toBeInTheDocument();
        expect(screen.queryByText('Новое')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Удалить' }));
        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveTextContent('Удалить сообщение?');
        await user.click(within(dialog).getByRole('button', { name: 'Удалить сообщение' }));
        expect(deleteMessage).toHaveBeenCalledWith('new');
        expect(await screen.findByText('Сообщений пока нет.')).toBeInTheDocument();
    });

    it('shows an empty inbox', async () => {
        listMessages.mockResolvedValue(jsonResponse(200, { messages: [], unreadCount: 0 }));
        render(
            <MemoryRouter>
                <AdminMessagesPage />
            </MemoryRouter>,
        );
        expect(await screen.findByText('Сообщений пока нет.')).toBeInTheDocument();
    });

    it('shows a linked thread and sends a Telegram reply', async () => {
        const user = userEvent.setup();
        listMessages.mockResolvedValue(jsonResponse(200, {
            messages: [linked],
            unreadCount: 1,
        }));
        replyMessage.mockResolvedValue(jsonResponse(200, {
            message: {
                ...linked,
                read: true,
                thread: [
                    ...linked.thread,
                    { from: 'admin', text: 'да, можно', createdAt: '2026-06-01T22:05:00.000Z' },
                ],
            },
        }));
        render(
            <MemoryRouter>
                <AdminMessagesPage />
            </MemoryRouter>,
        );

        expect(await screen.findByText('Telegram подключён')).toBeInTheDocument();
        expect(screen.getByText('Мария (@guest)')).toBeInTheDocument();
        expect(screen.getByText('а вечером?')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Ответить в Telegram' })).toBeInTheDocument();

        await user.type(screen.getByRole('textbox', { name: 'Ответ в Telegram' }), 'да, можно');
        await user.click(screen.getByRole('button', { name: 'Ответить в Telegram' }));
        expect(replyMessage).toHaveBeenCalledWith('new', 'да, можно');
        expect(await screen.findByText('да, можно')).toBeInTheDocument();
        expect(screen.getByText('Студия')).toBeInTheDocument();
    });

    it('shows a delivery error and keeps the reply draft', async () => {
        const user = userEvent.setup();
        listMessages.mockResolvedValue(jsonResponse(200, {
            messages: [linked],
            unreadCount: 1,
        }));
        replyMessage.mockResolvedValue(jsonResponse(502, {
            message: 'Не удалось доставить ответ в Telegram. Возможно, гость остановил бота.',
        }));
        render(
            <MemoryRouter>
                <AdminMessagesPage />
            </MemoryRouter>,
        );

        await user.type(await screen.findByRole('textbox', { name: 'Ответ в Telegram' }), 'ответ');
        await user.click(screen.getByRole('button', { name: 'Ответить в Telegram' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось доставить ответ в Telegram');
        expect(screen.getByRole('textbox', { name: 'Ответ в Telegram' })).toHaveValue('ответ');
    });
});
