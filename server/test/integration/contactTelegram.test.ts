/**
 * @file Привязка письма через `/start msg_<token>` и переписка в боте.
 * Обычный `/start` без payload письма не трогает: handleContactStart возвращает false.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Context } from 'telegraf';
import ContactMessage from '../../models/ContactMessage';
import {
    handleContactStart,
    handleContactText,
} from '../../contact/contactBot';
import {
    CONTACT_LINK_INVALID_TEXT,
    CONTACT_LINK_OK_TEXT,
    CONTACT_REPLY_DELIVERED_TEXT,
    CONTACT_REPLY_FAILED_TEXT,
} from '../../contact/contactRelay';
import {
    clearTestDb,
    connectTestDb,
    disconnectTestDb,
    seedUser,
} from '../helpers/testApp';

/**
 * Контекст бота без сети Telegram.
 * @param fields Чат, отправитель и текст
 * @returns ctx и журнал ответов
 */
const fakeCtx = (fields: {
    chatId: number;
    text: string;
    username?: string;
    firstName?: string;
    replyTo?: number;
    chatType?: 'private' | 'group';
    fromId?: number;
}) => {
    const replies: string[] = [];
    const ctx = {
        chat: {
            id: fields.chatId,
            type: fields.chatType ?? 'private',
        },
        from: {
            id: fields.fromId ?? fields.chatId,
            first_name: fields.firstName ?? 'Guest',
            username: fields.username,
        },
        message: {
            text: fields.text,
            ...(fields.replyTo != null ? { reply_to_message: { message_id: fields.replyTo } } : {}),
        },
        reply: async (text: string) => {
            replies.push(text);
            return { message_id: replies.length };
        },
    };
    return { ctx: ctx as unknown as Context, replies };
};

describe('contact telegram relay', () => {
    beforeAll(async () => {
        await connectTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
    });

    /**
     * Зависимости переписки с журналом исходящих.
     * @param sendVisitor Отправка гостю
     * @returns deps и журнал
     */
    const makeDeps = (sendVisitor?: (chatId: number, text: string) => Promise<unknown>) => {
        const outgoing: Array<{ chatId: number; text: string; messageId: number }> = [];
        let nextId = 1;
        const notifyOwnerReceipts = vi.fn(async (text: string) => {
            const messageId = nextId;
            nextId += 1;
            outgoing.push({ chatId: 900, text, messageId });
            return { delivered: true, receipts: [{ chatId: 900, messageId }] };
        });
        const visitorSend = sendVisitor ?? vi.fn(async (chatId: number, text: string) => {
            const messageId = nextId;
            nextId += 1;
            outgoing.push({ chatId, text, messageId });
            return { message_id: messageId };
        });
        return {
            outgoing,
            notifyOwnerReceipts,
            visitorSend,
            deps: {
                notifyOwnerReceipts,
                sendVisitor: visitorSend,
            },
        };
    };

    it('links /start msg_<token> and leaves a plain /start unhandled', async () => {
        const { deps, outgoing, notifyOwnerReceipts } = makeDeps();
        const saved = await ContactMessage.create({
            message: 'можно в субботу?',
            replyToken: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        });

        const start = fakeCtx({
            chatId: 555,
            text: '/start msg_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            username: 'guest',
            firstName: 'Мария',
        });
        await expect(handleContactStart(
            start.ctx,
            'msg_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            deps,
        )).resolves.toBe(true);

        const linked = await ContactMessage.findById(saved._id);
        expect(linked?.telegramChatId).toBe(555);
        expect(linked?.telegramUsername).toBe('guest');
        expect(linked?.telegramFirstName).toBe('Мария');
        expect(start.replies).toEqual([CONTACT_LINK_OK_TEXT]);
        expect(notifyOwnerReceipts).toHaveBeenCalled();
        expect(linked?.ownerNotifications).toHaveLength(1);
        expect(linked?.ownerNotifications[0].chatId).toBe(900);
        expect(outgoing[0].text).toContain('Telegram подключён');

        const plain = fakeCtx({ chatId: 555, text: '/start' });
        await expect(handleContactStart(plain.ctx, '', deps)).resolves.toBe(false);
        expect(plain.replies).toEqual([]);
        expect((await ContactMessage.findById(saved._id))?.telegramChatId).toBe(555);
    });

    it('rejects an invalid token and does not steal a link from another chat', async () => {
        const { deps } = makeDeps();
        const saved = await ContactMessage.create({
            message: 'привет',
            replyToken: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
            telegramChatId: 111,
            telegramLinkedAt: new Date(),
        });

        const hijack = fakeCtx({
            chatId: 222,
            text: '/start msg_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        });
        await handleContactStart(hijack.ctx, 'msg_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', deps);
        expect(hijack.replies).toEqual([CONTACT_LINK_INVALID_TEXT]);
        expect((await ContactMessage.findById(saved._id))?.telegramChatId).toBe(111);

        const missing = fakeCtx({
            chatId: 222,
            text: '/start msg_cccccccccccccccccccccccccccccccc',
        });
        await handleContactStart(missing.ctx, 'msg_cccccccccccccccccccccccccccccccc', deps);
        expect(missing.replies).toEqual([CONTACT_LINK_INVALID_TEXT]);
        expect(await ContactMessage.countDocuments({ telegramChatId: 222 })).toBe(0);

        const malformed = fakeCtx({ chatId: 222, text: '/start msg_short' });
        await expect(handleContactStart(malformed.ctx, 'msg_short', deps)).resolves.toBe(true);
        expect(malformed.replies).toEqual([CONTACT_LINK_INVALID_TEXT]);
    });

    it('relays a visitor follow-up and a super_admin swipe-reply', async () => {
        await seedUser({ role: 'super_admin', telegram_id: 900 });
        const { deps, visitorSend } = makeDeps();
        const saved = await ContactMessage.create({
            message: 'привет',
            replyToken: 'dddddddddddddddddddddddddddddddd',
            telegramChatId: 555,
            telegramLinkedAt: new Date(),
            ownerNotifications: [{ chatId: 900, messageId: 70 }],
            read: true,
        });

        const follow = fakeCtx({ chatId: 555, text: 'а в воскресенье?' });
        await handleContactText(follow.ctx, deps);
        let stored = await ContactMessage.findById(saved._id);
        expect(stored?.read).toBe(false);
        expect(stored?.thread[0]).toEqual(expect.objectContaining({
            from: 'visitor',
            text: 'а в воскресенье?',
        }));
        expect(stored?.ownerNotifications.some((row) => row.messageId !== 70)).toBe(true);

        const swipeId = stored!.ownerNotifications.find((row) => row.messageId !== 70)!.messageId;
        const swipe = fakeCtx({
            chatId: 900,
            fromId: 900,
            text: 'да, можно',
            replyTo: swipeId,
        });
        await handleContactText(swipe.ctx, deps);
        stored = await ContactMessage.findById(saved._id);
        expect(stored?.read).toBe(true);
        expect(stored?.thread.map((entry) => entry.from)).toEqual(['visitor', 'admin']);
        expect(visitorSend).toHaveBeenCalledWith(555, 'Ответ студии:\n\nда, можно');
        expect(swipe.replies).toEqual([CONTACT_REPLY_DELIVERED_TEXT]);
    });

    it('reports a failed swipe-reply and stays silent for an unlinked private text', async () => {
        await seedUser({ role: 'super_admin', telegram_id: 900 });
        const visitorSend = vi.fn(async () => {
            throw new Error('blocked');
        });
        const { deps } = makeDeps(visitorSend);
        const saved = await ContactMessage.create({
            message: 'привет',
            replyToken: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
            telegramChatId: 555,
            telegramLinkedAt: new Date(),
            ownerNotifications: [{ chatId: 900, messageId: 80 }],
        });

        const swipe = fakeCtx({
            chatId: 900,
            fromId: 900,
            text: 'ответ',
            replyTo: 80,
        });
        await handleContactText(swipe.ctx, deps);
        expect(swipe.replies).toEqual([CONTACT_REPLY_FAILED_TEXT]);
        expect((await ContactMessage.findById(saved._id))?.thread).toEqual([]);

        const stranger = fakeCtx({ chatId: 333, text: 'случайный текст' });
        await handleContactText(stranger.ctx, deps);
        expect(stranger.replies).toEqual([]);
    });
});
