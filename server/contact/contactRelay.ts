/**
 * @file Связка письма с Telegram и переписка через бота.
 * Личность super_admin гостю не показывается: пишет сам бот.
 */
import ContactMessage, { type ContactMessageDocument } from '../models/ContactMessage';
import User from '../models/User';
import { CONTACT_THREAD_TEXT_MAX_LENGTH } from '../../shared/contactMessage';
import type { OwnerNotifyReceipt } from './notifyOwner';
import {
    formatContactFollowUpPing,
    formatContactLinkedPing,
    formatVisitorTelegramLabel,
} from './notifyOwner';
import { parseContactStartPayload } from './replyToken';

/** Ответ гостю: ссылка уже занята другим чатом или токен неизвестен. */
export const CONTACT_LINK_INVALID_TEXT = 'Эта ссылка уже использована или недействительна.';

/** Ответ гостю после успешной привязки. */
export const CONTACT_LINK_OK_TEXT = (
    'Сообщение связано. Ответ студии придёт в этот чат. Можно писать сюда уточнения.'
);

/** Гость прислал слишком длинное продолжение. */
export const CONTACT_FOLLOW_UP_TOO_LONG_TEXT = 'Сообщение слишком длинное.';

/** Подтверждение super_admin, что ответ ушёл. */
export const CONTACT_REPLY_DELIVERED_TEXT = 'Ответ отправлен.';

/** Telegram не принял ответ гостю. */
export const CONTACT_REPLY_FAILED_TEXT = 'Не удалось доставить ответ в Telegram. Возможно, гость остановил бота.';

/** Данные чата Telegram при `/start msg_<token>`. */
export interface ContactTelegramPeer {
    chatId: number;
    username?: string | null;
    firstName?: string | null;
}

/** Результат привязки ссылки к чату. */
export type ContactLinkResult =
    | { ok: true; doc: ContactMessageDocument; firstLink: boolean }
    | { ok: false; reason: 'invalid' | 'taken' };

/**
 * Пишет квитанции уведомлений, чтобы на любое из них можно было ответить свайпом.
 * @param id Письмо
 * @param receipts Успешные sendMessage владельцу
 */
export const recordOwnerNotifications = async (
    id: ContactMessageDocument['_id'],
    receipts: OwnerNotifyReceipt[],
): Promise<void> => {
    if (receipts.length === 0) {
        return;
    }
    await ContactMessage.updateOne(
        { _id: id },
        { $push: { ownerNotifications: { $each: receipts } } },
    );
};

/**
 * Ищет письмо по токену из `/start`.
 * @param payload Payload после `/start`
 * @returns Документ или null
 */
export const findContactByStartPayload = async (
    payload: string | undefined | null,
): Promise<ContactMessageDocument | null> => {
    const token = parseContactStartPayload(payload);
    if (!token) {
        return null;
    }
    return ContactMessage.findOne({ replyToken: token });
};

/**
 * Привязывает чат гостя к письму.
 * Чужой уже привязанный чат не перезаписывается.
 * @param payload Payload `/start`
 * @param peer Чат и необязательные имя/username
 * @returns Документ либо причина отказа
 */
export const linkContactTelegram = async (
    payload: string | undefined | null,
    peer: ContactTelegramPeer,
): Promise<ContactLinkResult> => {
    const token = parseContactStartPayload(payload);
    if (!token) {
        return { ok: false, reason: 'invalid' };
    }
    const doc = await ContactMessage.findOne({ replyToken: token });
    if (!doc) {
        return { ok: false, reason: 'invalid' };
    }
    if (doc.telegramChatId != null && doc.telegramChatId !== peer.chatId) {
        return { ok: false, reason: 'taken' };
    }
    const firstLink = doc.telegramChatId == null;
    doc.telegramChatId = peer.chatId;
    if (peer.username) {
        doc.telegramUsername = String(peer.username).replace(/^@/, '').slice(0, 64);
    }
    if (peer.firstName) {
        doc.telegramFirstName = String(peer.firstName).slice(0, 128);
    }
    if (firstLink || !doc.telegramLinkedAt) {
        doc.telegramLinkedAt = new Date();
    }
    await doc.save();
    return { ok: true, doc, firstLink };
};

/**
 * Последнее письмо, которое этот чат открыл по ссылке.
 * @param chatId Личка гостя
 * @returns Документ или null
 */
export const findLatestLinkedContact = async (
    chatId: number,
): Promise<ContactMessageDocument | null> => (
    ContactMessage.findOne({ telegramChatId: chatId }).sort({ telegramLinkedAt: -1, createdAt: -1 })
);

/**
 * Письмо, на уведомление о котором ответили в этом чате.
 * @param chatId Чат, где висит уведомление
 * @param messageId message_id уведомления бота
 * @returns Документ или null
 */
export const findContactByOwnerNotification = async (
    chatId: number,
    messageId: number,
): Promise<ContactMessageDocument | null> => (
    ContactMessage.findOne({
        ownerNotifications: { $elemMatch: { chatId, messageId } },
    })
);

/**
 * Добавляет реплику в переписку.
 * @param doc Письмо
 * @param from Кто написал
 * @param text Уже обрезанный текст
 * @param read Новое значение флага прочитанности
 * @returns Сохранённый документ
 */
export const appendContactThread = async (
    doc: ContactMessageDocument,
    from: 'visitor' | 'admin',
    text: string,
    read: boolean,
): Promise<ContactMessageDocument> => {
    doc.thread.push({ from, text, createdAt: new Date() });
    doc.read = read;
    await doc.save();
    return doc;
};

/**
 * Проверяет, что telegram_id принадлежит super_admin.
 * @param telegramId Id отправителя
 * @returns true, если это владелец
 */
export const isSuperAdminTelegram = async (telegramId: number): Promise<boolean> => {
    const user = await User.findOne({ telegram_id: telegramId, role: 'super_admin' });
    return Boolean(user);
};

/**
 * Текст ответа студии гостю. Имени владельца в нём нет.
 * @param text Ответ super_admin
 * @returns Сообщение бота
 */
export const formatStudioReplyForVisitor = (text: string): string => (
    `Ответ студии:\n\n${text}`
);

/**
 * Обрезает текст продолжения. Пустое и слишком длинное отсекает вызывающий код.
 * @param text Сырой текст
 * @returns Обрезанная строка
 */
export const trimThreadText = (text: string): string => text.trim();

/**
 * Продолжение длиннее лимита письма.
 * @param text Обрезанный текст
 * @returns true, если нельзя сохранить
 */
export const isThreadTextTooLong = (text: string): boolean => (
    text.length > CONTACT_THREAD_TEXT_MAX_LENGTH
);

/**
 * Собирает пинг о первой привязке.
 * @param doc Письмо
 * @returns Текст владельцу
 */
export const linkedPingText = (doc: ContactMessageDocument): string => (
    formatContactLinkedPing(
        doc.message,
        formatVisitorTelegramLabel(doc.telegramUsername, doc.telegramFirstName),
    )
);

/**
 * Собирает пинг о продолжении.
 * @param text Текст гостя
 * @returns Текст владельцу
 */
export const followUpPingText = (text: string): string => formatContactFollowUpPing(text);
