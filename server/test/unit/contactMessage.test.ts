/**
 * @file Разбор письма и best-effort пинг владельцу.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { parseContactBody } from '../../contact/validateContact';
import { createNotifyOwner, formatContactPing } from '../../contact/notifyOwner';
import { CONTACT_MESSAGE_MAX_LENGTH, CONTACT_REPLY_CONTACT_MAX_LENGTH } from '../../../shared/contactMessage';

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
});
