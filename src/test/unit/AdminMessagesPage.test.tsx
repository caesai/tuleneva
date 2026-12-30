/**
 * @file Ящик /admin/messages: новые сверху, отметка и удаление.
 * Набор ответа в одном письме не перерисовывает остальные карточки.
 */
import { Profiler, type ComponentProps } from 'react';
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
const cardCommits = vi.hoisted(() => ({ byId: {} as Record<string, number> }));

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

vi.mock('@/pages/AdminMessagesPage/AdminMessageCard.tsx', async () => {
    const actual = await vi.importActual<typeof import('@/pages/AdminMessagesPage/AdminMessageCard.tsx')>(
        '@/pages/AdminMessagesPage/AdminMessageCard.tsx',
    );
    /**
     * Считает коммиты одной карточки, не подменяя её разметку.
     * @param props Пропсы настоящей карточки
     * @returns Карточка внутри Profiler
     */
    const CountingCard = (props: ComponentProps<typeof actual.AdminMessageCard>) => (
        <Profiler
            id={props.item.id}
            onRender={() => {
                cardCommits.byId[props.item.id] = (cardCommits.byId[props.item.id] ?? 0) + 1;
            }}
        >
            <actual.AdminMessageCard {...props} />
        </Profiler>
    );
    return {
        ...actual,
        AdminMessageCard: CountingCard,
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

const linkedOlder: ContactMessageView = {
    ...older,
    id: 'old-linked',
    read: false,
    telegramLinked: true,
    telegramUsername: 'ivan',
    telegramFirstName: 'Иван',
    thread: [],
};

/**
 * Рендерит ящик в MemoryRouter.
 * @returns Результат render
 */
const renderInbox = (): ReturnType<typeof render> => render(
    <MemoryRouter>
        <AdminMessagesPage />
    </MemoryRouter>,
);

/**
 * Поле ответа внутри карточки с этим текстом письма.
 * @param messageText Текст письма
 * @returns Textarea ответа
 */
const replyBoxFor = (messageText: string): HTMLElement => {
    const card = screen.getByText(messageText).closest('li');
    if (!card) {
        throw new Error(`no card for ${messageText}`);
    }
    return within(card).getByRole('textbox', { name: 'Ответ в Telegram' });
};

describe('AdminMessagesPage', () => {
    beforeEach(() => {
        listMessages.mockReset();
        setRead.mockReset();
        deleteMessage.mockReset();
        replyMessage.mockReset();
        cardCommits.byId = {};
    });

    it('shows messages newest first with Moscow time and an unread mark', async () => {
        listMessages.mockResolvedValue(jsonResponse(200, {
            messages: [newer, older],
            unreadCount: 1,
        }));
        renderInbox();
        expect(screen.queryByText('Загрузка...')).not.toBeInTheDocument();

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
        renderInbox();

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
        renderInbox();
        expect(await screen.findByText('Сообщений пока нет.')).toBeInTheDocument();
    });

    it('shows a load error', async () => {
        listMessages.mockResolvedValue(jsonResponse(500, { message: 'Не удалось загрузить сообщения' }));
        renderInbox();
        expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить сообщения');
        expect(screen.queryByText('Сообщений пока нет.')).not.toBeInTheDocument();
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
        renderInbox();

        expect(await screen.findByText('Telegram подключён')).toBeInTheDocument();
        expect(screen.getByText('Мария (@guest)')).toBeInTheDocument();
        expect(screen.getByText('а вечером?')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Ответить в Telegram' })).toBeInTheDocument();

        await user.type(screen.getByRole('textbox', { name: 'Ответ в Telegram' }), 'да, можно');
        await user.click(screen.getByRole('button', { name: 'Ответить в Telegram' }));
        expect(replyMessage).toHaveBeenCalledWith('new', 'да, можно');
        expect(await screen.findByText('да, можно')).toBeInTheDocument();
        expect(screen.getByText('Студия')).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Ответ в Telegram' })).toHaveValue('');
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
        renderInbox();

        await user.type(await screen.findByRole('textbox', { name: 'Ответ в Telegram' }), 'ответ');
        await user.click(screen.getByRole('button', { name: 'Ответить в Telegram' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось доставить ответ в Telegram');
        expect(screen.getByRole('textbox', { name: 'Ответ в Telegram' })).toHaveValue('ответ');
    });

    it('asks for a reply before sending an empty draft', async () => {
        const user = userEvent.setup();
        listMessages.mockResolvedValue(jsonResponse(200, {
            messages: [linked],
            unreadCount: 1,
        }));
        renderInbox();

        await user.click(await screen.findByRole('button', { name: 'Ответить в Telegram' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Напишите ответ');
        expect(replyMessage).not.toHaveBeenCalled();
    });

    it('keeps reply drafts independent and does not re-render the other card while typing', async () => {
        const user = userEvent.setup();
        listMessages.mockResolvedValue(jsonResponse(200, {
            messages: [linked, linkedOlder],
            unreadCount: 1,
        }));
        renderInbox();

        await screen.findByText('Можно в субботу?');
        const firstBox = replyBoxFor('Можно в субботу?');
        const secondBox = replyBoxFor('Спасибо');
        await user.type(secondBox, 'черновик Ивана');

        const firstAfterLoad = cardCommits.byId.new ?? 0;
        const secondAfterTyping = cardCommits.byId['old-linked'] ?? 0;
        expect(firstAfterLoad).toBeGreaterThan(0);
        expect(secondAfterTyping).toBeGreaterThan(0);

        await user.type(firstBox, 'ответ Марии');

        expect(firstBox).toHaveValue('ответ Марии');
        expect(secondBox).toHaveValue('черновик Ивана');
        expect(cardCommits.byId.new).toBeGreaterThan(firstAfterLoad);
        expect(cardCommits.byId['old-linked']).toBe(secondAfterTyping);
    });

    it('keeps a typed draft after marking the other message read', async () => {
        const user = userEvent.setup();
        listMessages.mockResolvedValue(jsonResponse(200, {
            messages: [linked, linkedOlder],
            unreadCount: 1,
        }));
        setRead.mockResolvedValue(jsonResponse(200, {
            message: { ...linkedOlder, read: true },
        }));
        renderInbox();

        await screen.findByText('Можно в субботу?');
        const firstBox = replyBoxFor('Можно в субботу?');
        await user.type(firstBox, 'не терять');
        const olderCard = screen.getByText('Спасибо').closest('li');
        if (!olderCard) {
            throw new Error('no older card');
        }
        await user.click(within(olderCard).getByRole('button', { name: 'Отметить прочитанным' }));
        expect(setRead).toHaveBeenCalledWith('old-linked', true);
        expect(await within(olderCard).findByRole('button', { name: 'Отметить непрочитанным' })).toBeInTheDocument();
        expect(firstBox).toHaveValue('не терять');
    });
});
