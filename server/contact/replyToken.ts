/**
 * @file Токен ответа на письмо с главной.
 * В ссылку бота идёт случайная строка, не внутренний id Mongo.
 */
import crypto from 'crypto';

/** Префикс payload `/start`. Вместе с токеном короче лимита Telegram в 64 символа. */
export const CONTACT_START_PREFIX = 'msg_';

/** 16 байт hex: payload `msg_` + 32 символа. */
export const CONTACT_REPLY_TOKEN_BYTES = 16;

/** Допустимый вид токена после префикса. */
const TOKEN_PATTERN = /^[0-9a-f]{32}$/;

/**
 * Случайный токен для ссылки `?start=msg_<token>`.
 * @returns 32 hex-символа
 */
export const createContactReplyToken = (): string => (
    crypto.randomBytes(CONTACT_REPLY_TOKEN_BYTES).toString('hex')
);

/**
 * Достаёт токен из payload `/start`.
 * Чужой или битый payload не считается ссылкой на письмо.
 * @param payload Строка после `/start`
 * @returns Токен или null
 */
export const parseContactStartPayload = (payload: string | undefined | null): string | null => {
    if (!payload || !payload.startsWith(CONTACT_START_PREFIX)) {
        return null;
    }
    const token = payload.slice(CONTACT_START_PREFIX.length);
    return TOKEN_PATTERN.test(token) ? token : null;
};

/**
 * Имя бота без `@` и без URL.
 * Пустая строка и мусор дают null: тогда гостю ссылку не отдаём.
 * @param value Имя, `@name` или `https://t.me/name`
 * @returns Имя бота или null
 */
export const parseBotUsername = (value: string | null | undefined): string | null => {
    if (value == null) {
        return null;
    }
    const trimmed = String(value).trim().replace(/^@/, '');
    if (!trimmed) {
        return null;
    }
    const fromUrl = trimmed.match(/(?:https?:\/\/)?t\.me\/([A-Za-z0-9_]+)/i);
    const username = fromUrl ? fromUrl[1] : trimmed;
    if (!/^[A-Za-z0-9_]{5,32}$/.test(username)) {
        return null;
    }
    return username;
};

/**
 * Ссылка, по которой гость открывает бота и жмёт Start.
 * @param botUsername Имя бота без `@`
 * @param token Токен письма
 * @returns URL вида `https://t.me/<bot>?start=msg_<token>`
 */
export const buildTelegramReplyUrl = (botUsername: string, token: string): string => (
    `https://t.me/${botUsername}?start=${CONTACT_START_PREFIX}${token}`
);
