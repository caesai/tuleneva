/**
 * @file Разбор письма и best-effort пинг владельцу.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { parseContactBody } from '../../contact/validateContact';
import { parseContactReplyBody } from '../../contact/validateReply';
import {
    createNotifyOwner,
    createNotifyOwnerReceipts,
    formatContactPing,
} from '../../contact/notifyOwner';
import {
    buildTelegramReplyUrl,
    createContactReplyToken,
    parseBotUsername,
    parseContactStartPayload,
} from '../../contact/replyToken';
import {
    CONTACT_MESSAGE_MAX_LENGTH,
    CONTACT_REPLY_CONTACT_MAX_LENGTH,
    CONTACT_THREAD_TEXT_MAX_LENGTH,
} from '../../../shared/contactMessage';

describe('parseContactBody', () => {
    it('trims the message and optional contact', () => {
        expect(parseContactBody({
            message: '  привет  ',
            contact: '  @guest  ',
        })).toEqual({
            ok: true,
            honeypot: false,
            draft: { message: 'привет', contact: '@guest' },
        });
    });

    it('omits a blank contact', () => {
        expect(parseContactBody({ message: 'привет', contact: '   ' })).toEqual({
            ok: true,
            honeypot: false,
            draft: { message: 'привет' },
        });
    });

    it('rejects an empty message', () => {
        expect(parseContactBody({ message: '  ' })).toEqual({
            ok: false,
            message: 'Напишите сообщение',
        });
        expect(parseContactBody({})).toEqual({
            ok: false,
            message: 'Напишите сообщение',
        });
    });

    it('rejects text over the limit', () => {
        expect(parseContactBody({ message: 'а'.repeat(CONTACT_MESSAGE_MAX_LENGTH + 1) })).toEqual({
            ok: false,
            message: 'Сообщение слишком длинное',
        });
        expect(parseContactBody({
            message: 'привет',
            contact: 'б'.repeat(CONTACT_REPLY_CONTACT_MAX_LENGTH + 1),
        })).toEqual({
            ok: false,
            message: 'Контакт слишком длинный',
        });
    });

    it('treats a filled website field as a honeypot before validation', () => {
        expect(parseContactBody({
            message: '',
            website: ' https://spam.example ',
        })).toEqual({ ok: true, honeypot: true });
    });

    it('ignores a blank honeypot', () => {
        expect(parseContactBody({ message: 'привет', website: '  ' })).toEqual({
            ok: true,
            honeypot: false,
            draft: { message: 'привет' },
        });
    });
});

describe('createNotifyOwner', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('formats a plain ping with the visitor contact', () => {
        expect(formatContactPing('привет', '@guest')).toBe(
            'Новое сообщение с сайта\n\nпривет\n\nКонтакт: @guest',
        );
    });

    it('returns true when a super_admin chat accepts the message', async () => {
        const sendMessage = vi.fn().mockResolvedValue({ message_id: 7 });
        const notify = createNotifyOwner({
            bot: { telegram: { sendMessage } },
            User: {
                find: async () => [{ telegram_id: 42 }, { telegram_id: null }],
            },
        });

        await expect(notify('привет')).resolves.toBe(true);
        expect(sendMessage).toHaveBeenCalledTimes(1);
        expect(sendMessage).toHaveBeenCalledWith(42, 'привет');
    });

    it('dedupes the env chat id and a super_admin with the same id', async () => {
        const sendMessage = vi.fn().mockResolvedValue({ message_id: 1 });
        const notify = createNotifyOwner({
            bot: { telegram: { sendMessage } },
            User: { find: async () => [{ telegram_id: 42 }] },
            chatId: 42,
        });

        await expect(notify('привет')).resolves.toBe(true);
        expect(sendMessage).toHaveBeenCalledTimes(1);
    });

    it('returns false when every send fails and does not throw', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const sendMessage = vi.fn().mockRejectedValue(new Error('down'));
        const notify = createNotifyOwner({
            bot: { telegram: { sendMessage } },
            User: { find: async () => [{ telegram_id: 42 }] },
        });

        await expect(notify('привет')).resolves.toBe(false);
    });

    it('returns false when the bot or recipients are missing', async () => {
        const notify = createNotifyOwner({
            bot: null,
            User: { find: async () => [{ telegram_id: 42 }] },
        });
        await expect(notify('привет')).resolves.toBe(false);

        const unconfigured = createNotifyOwner({
            bot: { telegram: { sendMessage: vi.fn() } },
            User: { find: async () => [] },
        });
        await expect(unconfigured('привет')).resolves.toBe(false);
    });

    it('returns message receipts for a successful owner ping', async () => {
        const sendMessage = vi.fn().mockResolvedValue({ message_id: 11 });
        const notify = createNotifyOwnerReceipts({
            bot: { telegram: { sendMessage } },
            User: { find: async () => [{ telegram_id: 42 }] },
        });
        await expect(notify('привет')).resolves.toEqual({
            delivered: true,
            receipts: [{ chatId: 42, messageId: 11 }],
        });
    });
});

describe('contact reply token', () => {
    it('builds a start payload under the Telegram limit', () => {
        const token = createContactReplyToken();
        expect(token).toMatch(/^[0-9a-f]{32}$/);
        expect(parseContactStartPayload(`msg_${token}`)).toBe(token);
        expect(`msg_${token}`.length).toBeLessThanOrEqual(64);
        expect(buildTelegramReplyUrl('tuleneva25_bot', token)).toBe(
            `https://t.me/tuleneva25_bot?start=msg_${token}`,
        );
    });

    it('rejects a foreign or short start payload', () => {
        expect(parseContactStartPayload('invite_abc')).toBeNull();
        expect(parseContactStartPayload('msg_xyz')).toBeNull();
        expect(parseContactStartPayload('')).toBeNull();
    });

    it('parses a bot username and omits a blank one', () => {
        expect(parseBotUsername('@tuleneva25_bot')).toBe('tuleneva25_bot');
        expect(parseBotUsername('https://t.me/tuleneva25_bot')).toBe('tuleneva25_bot');
        expect(parseBotUsername('')).toBeNull();
        expect(parseBotUsername(null)).toBeNull();
    });
});

describe('parseContactReplyBody', () => {
    it('trims a reply and rejects empty or long text', () => {
        expect(parseContactReplyBody({ text: '  да  ' })).toEqual({ ok: true, text: 'да' });
        expect(parseContactReplyBody({ text: '  ' })).toEqual({ ok: false, message: 'Напишите ответ' });
        expect(parseContactReplyBody({})).toEqual({ ok: false, message: 'Напишите ответ' });
        expect(parseContactReplyBody({
            text: 'а'.repeat(CONTACT_THREAD_TEXT_MAX_LENGTH + 1),
        })).toEqual({ ok: false, message: 'Ответ слишком длинный' });
    });
});
