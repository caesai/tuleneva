/**
 * @file Обработчики бота для писем с главной.
 * `/start msg_<token>` не трогает обычный `/start`. Чужие личные реплики бот по-прежнему молчит.
 */
import type { Context, Telegraf } from 'telegraf';
import { caughtLog } from '../caughtError';
import { formatNotifyError } from '../notifications/telegramNotify';
import type { OwnerNotifyReceipt, OwnerNotifyResult } from './notifyOwner';
import {
    CONTACT_FOLLOW_UP_TOO_LONG_TEXT,
    CONTACT_LINK_INVALID_TEXT,
    CONTACT_LINK_OK_TEXT,
    CONTACT_REPLY_DELIVERED_TEXT,
    CONTACT_REPLY_FAILED_TEXT,
    appendContactThread,
    findContactByOwnerNotification,
    findLatestLinkedContact,
    followUpPingText,
    formatStudioReplyForVisitor,
    isSuperAdminTelegram,
    isThreadTextTooLong,
    linkContactTelegram,
    linkedPingText,
    recordOwnerNotifications,
    trimThreadText,
} from './contactRelay';
import { parseContactStartPayload } from './replyToken';

/** Зависимости переписки: пинг владельцу и отправка гостю. */
export interface ContactBotDeps {
    /**
     * Пинг super_admin с квитанциями.
     * Если нет, уведомления некуда записать для ответа свайпом.
     */
    notifyOwnerReceipts?: (text: string) => Promise<OwnerNotifyResult | OwnerNotifyReceipt[] | boolean>;
    /**
     * Сообщение гостю от имени бота.
     * Должна бросать ошибку, если Telegram не принял текст.
     */
    sendVisitor?: (chatId: number, text: string) => Promise<unknown>;
}

/**
 * Нормализует ответ пинга: тесты могут вернуть boolean или массив квитанций.
 * @param result Ответ notifyOwnerReceipts
 * @returns Квитанции
 */
const asReceipts = (
    result: OwnerNotifyResult | OwnerNotifyReceipt[] | boolean | undefined,
): OwnerNotifyReceipt[] => {
    if (!result || result === true) {
        return [];
    }
    if (Array.isArray(result)) {
        return result;
    }
    return result.receipts ?? [];
};

/**
 * Шлёт пинг и записывает message_id на письмо.
 * Ошибка пинга не откатывает уже сохранённую переписку.
 * @param deps Зависимости бота
 * @param messageId Id письма
 * @param text Текст владельцу
 */
const pingOwnerAndRecord = async (
    deps: ContactBotDeps,
    messageId: Parameters<typeof recordOwnerNotifications>[0],
    text: string,
): Promise<void> => {
    if (!deps.notifyOwnerReceipts) {
        return;
    }
    try {
        const receipts = asReceipts(await deps.notifyOwnerReceipts(text));
        await recordOwnerNotifications(messageId, receipts);
    } catch (err) {
        console.error('Contact owner ping failed:', formatNotifyError(err));
    }
};

/**
 * Текст сообщения, если это обычная текстовая реплика.
 * @param ctx Контекст Telegraf
 * @returns Текст или null
 */
const messageText = (ctx: Context): string | null => {
    const message = ctx.message;
    if (!message || !('text' in message) || typeof message.text !== 'string') {
        return null;
    }
    return message.text;
};

/**
 * Сообщение, на которое ответили свайпом.
 * @param ctx Контекст Telegraf
 * @returns chat id и message_id уведомления либо null
 */
const repliedNotification = (ctx: Context): { chatId: number; messageId: number } | null => {
    const message = ctx.message;
    if (!message || !('reply_to_message' in message) || !message.reply_to_message) {
        return null;
    }
    const chatId = ctx.chat?.id;
    const repliedId = message.reply_to_message.message_id;
    if (typeof chatId !== 'number' || typeof repliedId !== 'number') {
        return null;
    }
    return { chatId, messageId: repliedId };
};

/**
 * Отправляет ответ студии гостю.
 * @param deps Зависимости
 * @param chatId Чат гостя
 * @param text Ответ без префикса
 * @returns true, если Telegram принял
 */
const deliverStudioReply = async (
    deps: ContactBotDeps,
    chatId: number,
    text: string,
): Promise<boolean> => {
    if (!deps.sendVisitor) {
        return false;
    }
    try {
        const sent = await deps.sendVisitor(chatId, formatStudioReplyForVisitor(text));
        return sent != null;
    } catch (err) {
        console.error('Contact visitor reply failed:', formatNotifyError(err));
        return false;
    }
};

/**
 * Ответ свайпом super_admin или продолжение гостя.
 * Команды и чужие личные реплики не трогает.
 * @param ctx Контекст текстового сообщения
 * @param deps Пинг владельцу и отправка гостю
 */
export const handleContactText = async (ctx: Context, deps: ContactBotDeps): Promise<void> => {
    const text = messageText(ctx);
    if (text == null) {
        return;
    }
    if (text.startsWith('/')) {
        return;
    }
    const chatId = ctx.chat?.id;
    const fromId = ctx.from?.id;
    if (typeof chatId !== 'number' || typeof fromId !== 'number') {
        return;
    }

    try {
        const replied = repliedNotification(ctx);
        if (replied && await isSuperAdminTelegram(fromId)) {
            const linked = await findContactByOwnerNotification(replied.chatId, replied.messageId);
            if (linked?.telegramChatId != null) {
                const replyText = trimThreadText(text);
                if (!replyText || isThreadTextTooLong(replyText)) {
                    await ctx.reply(
                        !replyText ? 'Напишите ответ.' : 'Ответ слишком длинный.',
                    );
                    return;
                }
                const delivered = await deliverStudioReply(deps, linked.telegramChatId, replyText);
                if (!delivered) {
                    await ctx.reply(CONTACT_REPLY_FAILED_TEXT);
                    return;
                }
                await appendContactThread(linked, 'admin', replyText, true);
                await ctx.reply(CONTACT_REPLY_DELIVERED_TEXT);
                return;
            }
        }

        if (ctx.chat?.type !== 'private') {
            return;
        }
        const conversation = await findLatestLinkedContact(chatId);
        if (!conversation) {
            return;
        }
        const followUp = trimThreadText(text);
        if (!followUp) {
            return;
        }
        if (isThreadTextTooLong(followUp)) {
            await ctx.reply(CONTACT_FOLLOW_UP_TOO_LONG_TEXT);
            return;
        }
        await appendContactThread(conversation, 'visitor', followUp, false);
        await pingOwnerAndRecord(deps, conversation._id, followUpPingText(followUp));
    } catch (err) {
        console.error('Contact bot text handler failed:', caughtLog(err));
    }
};

/**
 * Вешает на бота ответ свайпом и продолжения гостя.
 * Привязку `/start msg_…` делает {@link handleContactStart}.
 * @param bot Экземпляр Telegraf
 * @param deps Пинг владельцу и отправка гостю
 */
export const attachContactTextHandler = (bot: Telegraf, deps: ContactBotDeps): void => {
    bot.on('text', async (ctx) => {
        await handleContactText(ctx, deps);
    });
};

/**
 * Обрабатывает `/start msg_<token>`.
 * @param ctx Контекст start
 * @param payload Payload после `/start`
 * @param deps Пинг владельцу
 * @returns true, если это ссылка на письмо (даже если токен неверный)
 */
export const handleContactStart = async (
    ctx: Context,
    payload: string | undefined,
    deps: ContactBotDeps,
): Promise<boolean> => {
    if (!parseContactStartPayload(payload) && !(payload && payload.startsWith('msg_'))) {
        return false;
    }
    const chatId = ctx.chat?.id;
    if (typeof chatId !== 'number') {
        await ctx.reply(CONTACT_LINK_INVALID_TEXT);
        return true;
    }
    try {
        const linked = await linkContactTelegram(payload, {
            chatId,
            username: ctx.from?.username ?? null,
            firstName: ctx.from?.first_name ?? null,
        });
        if (!linked.ok) {
            await ctx.reply(CONTACT_LINK_INVALID_TEXT);
            return true;
        }
        await ctx.reply(CONTACT_LINK_OK_TEXT);
        if (linked.firstLink) {
            await pingOwnerAndRecord(deps, linked.doc._id, linkedPingText(linked.doc));
        }
        return true;
    } catch (err) {
        console.error('Contact start link failed:', caughtLog(err));
        await ctx.reply(CONTACT_LINK_INVALID_TEXT);
        return true;
    }
};
