/**
 * @file Письмо с главной страницы.
 * Сначала сохраняется здесь, потом best-effort уходит в Telegram.
 * `replyToken` связывает гостя с ботом; внутренний `_id` в ссылку не попадает.
 */
import mongoose, { type HydratedDocument, type Model } from 'mongoose';
import {
    CONTACT_MESSAGE_MAX_LENGTH,
    CONTACT_REPLY_CONTACT_MAX_LENGTH,
    CONTACT_THREAD_TEXT_MAX_LENGTH,
    type ContactThreadFrom,
} from '../../shared/contactMessage';

/** Реплика переписки в документе Mongo. */
export interface ContactThreadDoc {
    from: ContactThreadFrom;
    text: string;
    createdAt: Date;
}

/** Уведомление владельцу, на которое можно ответить свайпом в Telegram. */
export interface ContactOwnerNotificationDoc {
    chatId: number;
    messageId: number;
}

/** Документ письма в MongoDB. */
export interface ContactMessageDoc {
    message: string;
    contact?: string;
    read: boolean;
    telegramNotified: boolean;
    replyToken?: string;
    telegramChatId?: number;
    telegramUsername?: string;
    telegramFirstName?: string;
    telegramLinkedAt?: Date;
    thread: ContactThreadDoc[];
    ownerNotifications: ContactOwnerNotificationDoc[];
    createdAt?: Date;
}

/** Hydrated-документ письма. */
export type ContactMessageDocument = HydratedDocument<ContactMessageDoc>;

const threadEntrySchema = new mongoose.Schema(
    {
        from: {
            type: String,
            enum: ['visitor', 'admin'],
            required: true,
        },
        text: {
            type: String,
            required: true,
            maxlength: CONTACT_THREAD_TEXT_MAX_LENGTH,
        },
        createdAt: {
            type: Date,
            required: true,
        },
    },
    { _id: false },
);

const ownerNotificationSchema = new mongoose.Schema(
    {
        chatId: {
            type: Number,
            required: true,
        },
        messageId: {
            type: Number,
            required: true,
        },
    },
    { _id: false },
);

const contactMessageSchema = new mongoose.Schema(
    {
        message: {
            type: String,
            required: true,
            maxlength: CONTACT_MESSAGE_MAX_LENGTH,
        },
        contact: {
            type: String,
            maxlength: CONTACT_REPLY_CONTACT_MAX_LENGTH,
        },
        read: {
            type: Boolean,
            default: false,
        },
        telegramNotified: {
            type: Boolean,
            default: false,
        },
        replyToken: {
            type: String,
        },
        telegramChatId: {
            type: Number,
        },
        telegramUsername: {
            type: String,
            maxlength: 64,
        },
        telegramFirstName: {
            type: String,
            maxlength: 128,
        },
        telegramLinkedAt: {
            type: Date,
        },
        thread: {
            type: [threadEntrySchema],
            default: [],
        },
        ownerNotifications: {
            type: [ownerNotificationSchema],
            default: [],
        },
    },
    { timestamps: { createdAt: true, updatedAt: false } },
);

contactMessageSchema.index({ createdAt: -1 });
contactMessageSchema.index({ replyToken: 1 }, { unique: true, sparse: true });
contactMessageSchema.index({ telegramChatId: 1, telegramLinkedAt: -1 });
contactMessageSchema.index({ 'ownerNotifications.chatId': 1, 'ownerNotifications.messageId': 1 });

const ContactMessage =
    (mongoose.models.ContactMessage as Model<ContactMessageDoc> | undefined)
    ?? mongoose.model<ContactMessageDoc>('ContactMessage', contactMessageSchema);

export default ContactMessage;
