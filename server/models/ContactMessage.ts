/**
 * @file Письмо с главной страницы.
 * Сначала сохраняется здесь, потом best-effort уходит в Telegram.
 */
import mongoose, { type HydratedDocument, type Model } from 'mongoose';
import {
    CONTACT_MESSAGE_MAX_LENGTH,
    CONTACT_REPLY_CONTACT_MAX_LENGTH,
} from '../../shared/contactMessage';

/** Документ письма в MongoDB. */
export interface ContactMessageDoc {
    message: string;
    contact?: string;
    read: boolean;
    telegramNotified: boolean;
    createdAt?: Date;
}

/** Hydrated-документ письма. */
export type ContactMessageDocument = HydratedDocument<ContactMessageDoc>;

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
    },
    { timestamps: { createdAt: true, updatedAt: false } },
);

contactMessageSchema.index({ createdAt: -1 });

const ContactMessage =
    (mongoose.models.ContactMessage as Model<ContactMessageDoc> | undefined)
    ?? mongoose.model<ContactMessageDoc>('ContactMessage', contactMessageSchema);

export default ContactMessage;
