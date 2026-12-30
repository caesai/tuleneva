/**
 * @file Письма с главной: публичная отправка и ящик super_admin.
 * Сначала MongoDB. Telegram после ответа и не меняет статус HTTP.
 * Ответ в Telegram ждёт доставку: гостю нельзя показать успех, если бот не отправил.
 */
import express, { type RequestHandler, type Response } from 'express';
import mongoose from 'mongoose';
import ContactMessage from '../models/ContactMessage';
import type { ContactMessageView, ContactThreadEntry } from '../../shared/contactMessage';
import { createPresetRateLimiter } from '../auth/rateLimit';
import { requireSuperAdmin } from '../auth/requireSuperAdmin';
import { formatNotifyError } from '../notifications/telegramNotify';
import { formatContactPing } from './notifyOwner';
import { parseContactBody } from './validateContact';
import { parseContactReplyBody } from './validateReply';
import {
    buildTelegramReplyUrl,
    createContactReplyToken,
    parseBotUsername,
} from './replyToken';
import { formatStudioReplyForVisitor } from './contactRelay';

interface ContactRouterOptions {
    /** JWT обязателен на админских маршрутах. */
    authenticateToken: RequestHandler;
    /** Пользователь есть в базе. */
    verifyUserExists: RequestHandler;
    /**
     * Пинг владельцу. true — хотя бы одна доставка прошла.
     * По умолчанию ничего не шлёт.
     */
    notifyOwner?: (text: string) => Promise<boolean>;
    /**
     * Имя бота для ссылки `?start=msg_<token>`.
     * Пусто — гостю ссылку не отдаём.
     */
    botUsername?: string | null;
    /**
     * Сообщение гостю от имени бота.
     * Должна бросать ошибку или вернуть пустое значение, если Telegram не принял текст.
     */
    sendVisitorReply?: (chatId: number, text: string) => Promise<unknown>;
}

/**
 * Реплики переписки в вид админки.
 * @param thread Поле документа
 * @returns Массив с ISO-временем
 */
const threadToView = (
    thread: Array<{ from: 'visitor' | 'admin'; text: string; createdAt?: Date }> | undefined,
): ContactThreadEntry[] => {
    if (!Array.isArray(thread)) {
        return [];
    }
    return thread.map((entry) => ({
        from: entry.from,
        text: entry.text,
        createdAt: entry.createdAt ? entry.createdAt.toISOString() : new Date(0).toISOString(),
    }));
};

/**
 * Пишет письмо так, как его видит админка.
 * Токен ответа и chat id гостю и в список не входят.
 * @param doc Документ Mongo
 * @returns Поля без флага Telegram-пинга
 */
const toView = (doc: {
    _id: unknown;
    message: string;
    contact?: string | null;
    read: boolean;
    createdAt?: Date;
    telegramChatId?: number | null;
    telegramUsername?: string | null;
    telegramFirstName?: string | null;
    thread?: Array<{ from: 'visitor' | 'admin'; text: string; createdAt?: Date }>;
}): ContactMessageView => ({
    id: String(doc._id),
    message: doc.message,
    contact: doc.contact ? doc.contact : null,
    read: Boolean(doc.read),
    createdAt: doc.createdAt ? doc.createdAt.toISOString() : new Date(0).toISOString(),
    telegramLinked: doc.telegramChatId != null,
    telegramUsername: doc.telegramUsername ? doc.telegramUsername : null,
    telegramFirstName: doc.telegramFirstName ? doc.telegramFirstName : null,
    thread: threadToView(doc.thread),
});

/**
 * Express 5 отдаёт param строкой или массивом.
 * @param value Параметр маршрута
 * @returns Одна строка
 */
const routeParam = (value: string | string[] | undefined): string => {
    if (Array.isArray(value)) {
        return value[0] ?? '';
    }
    return value ?? '';
};

/**
 * 500 без текста исключения.
 * @param res Ответ
 * @param err Пойманная ошибка
 * @param fallback Фраза для клиента
 */
const sendContactError = (res: Response, err: unknown, fallback: string): void => {
    console.error('Contact route failed:', formatNotifyError(err));
    if (!res.headersSent) {
        res.status(500).json({ message: fallback });
    }
};

/**
 * Ставит пинг в фон и помечает telegramNotified только после доставки.
 * Ответ HTTP этот промис не ждёт.
 * @param id Сохранённое письмо
 * @param text Текст пинга
 * @param notifyOwner Отправка
 */
const queueOwnerPing = (
    id: mongoose.Types.ObjectId,
    text: string,
    notifyOwner: (text: string) => Promise<boolean>,
): void => {
    void Promise.resolve()
        .then(() => notifyOwner(text))
        .then(async (delivered) => {
            if (!delivered) {
                return;
            }
            await ContactMessage.updateOne({ _id: id }, { $set: { telegramNotified: true } });
        })
        .catch((err) => {
            console.error('Contact telegram ping failed:', formatNotifyError(err));
        });
};

/**
 * Маршруты /api/contact.
 * @param options Middleware приложения, пинг владельцу и имя бота
 * @returns Router
 */
export const createContactRouter = ({
    authenticateToken,
    verifyUserExists,
    notifyOwner = async () => false,
    botUsername = null,
    sendVisitorReply = async () => {
        throw new Error('telegram unavailable');
    },
}: ContactRouterOptions) => {
    const router = express.Router();
    const contactLimit = createPresetRateLimiter('contact');
    const owner = [authenticateToken, verifyUserExists, requireSuperAdmin];
    const resolvedBotUsername = parseBotUsername(botUsername);

    /**
     * @route POST /api/contact
     * @description Письмо гостя. Ловушка `website` отвечает 201 и ничего не пишет.
     * Лимит по IP. Сохранение в MongoDB не зависит от Telegram.
     * Если имя бота задано, в ответе есть `telegramReplyUrl` с одноразовым токеном.
     * @access публично
     * @returns {{ ok: true, telegramReplyUrl?: string }}
     */
    router.post('/', contactLimit, async (req, res) => {
        const parsed = parseContactBody(req.body);
        if (!parsed.ok) {
            res.status(400).json({ message: parsed.message });
            return;
        }
        if (parsed.honeypot) {
            res.status(201).json({ ok: true });
            return;
        }
        try {
            const replyToken = createContactReplyToken();
            const saved = await ContactMessage.create({
                message: parsed.draft.message,
                replyToken,
                ...(parsed.draft.contact ? { contact: parsed.draft.contact } : {}),
            });
            queueOwnerPing(
                saved._id,
                formatContactPing(parsed.draft.message, parsed.draft.contact),
                notifyOwner,
            );
            const body: { ok: true; telegramReplyUrl?: string } = { ok: true };
            if (resolvedBotUsername) {
                body.telegramReplyUrl = buildTelegramReplyUrl(resolvedBotUsername, replyToken);
            }
            res.status(201).json(body);
        } catch (err) {
            sendContactError(res, err, 'Не удалось отправить сообщение');
        }
    });

    /**
     * @route GET /api/contact/unread-count
     * @description Только число непрочитанных, без текстов писем.
     * Точка на /app не тянет ящик целиком.
     * @access super_admin
     * @returns {{ unreadCount: number }}
     */
    router.get('/unread-count', ...owner, async (_req, res) => {
        try {
            const unreadCount = await ContactMessage.countDocuments({ read: false });
            res.set('Cache-Control', 'no-store');
            res.json({ unreadCount });
        } catch (err) {
            sendContactError(res, err, 'Не удалось посчитать сообщения');
        }
    });

    /**
     * @route GET /api/contact
     * @description Письма, новые сверху, и число непрочитанных.
     * @access super_admin
     * @returns Список и unreadCount
     */
    router.get('/', ...owner, async (_req, res) => {
        try {
            const [docs, unreadCount] = await Promise.all([
                ContactMessage.find().sort({ createdAt: -1, _id: -1 }),
                ContactMessage.countDocuments({ read: false }),
            ]);
            res.set('Cache-Control', 'no-store');
            res.json({
                messages: docs.map(toView),
                unreadCount,
            });
        } catch (err) {
            sendContactError(res, err, 'Не удалось загрузить сообщения');
        }
    });

    /**
     * @route POST /api/contact/:id/reply
     * @description Ответ гостю в Telegram. Пишет переписку только после доставки.
     * @access super_admin
     * @param req.params.id ObjectId
     * @param req.body.text Текст ответа
     * @returns Обновлённое письмо
     */
    router.post('/:id/reply', ...owner, async (req, res) => {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(404).json({ message: 'Сообщение не найдено' });
            return;
        }
        const parsed = parseContactReplyBody(req.body);
        if (!parsed.ok) {
            res.status(400).json({ message: parsed.message });
            return;
        }
        try {
            const doc = await ContactMessage.findById(id);
            if (!doc) {
                res.status(404).json({ message: 'Сообщение не найдено' });
                return;
            }
            if (doc.telegramChatId == null) {
                res.status(409).json({ message: 'Telegram ещё не подключён' });
                return;
            }
            try {
                const sent = await sendVisitorReply(
                    doc.telegramChatId,
                    formatStudioReplyForVisitor(parsed.text),
                );
                if (sent == null) {
                    res.status(502).json({
                        message: 'Не удалось доставить ответ в Telegram. Возможно, гость остановил бота.',
                    });
                    return;
                }
            } catch (err) {
                console.error('Contact telegram reply failed:', formatNotifyError(err));
                res.status(502).json({
                    message: 'Не удалось доставить ответ в Telegram. Возможно, гость остановил бота.',
                });
                return;
            }
            doc.thread.push({ from: 'admin', text: parsed.text, createdAt: new Date() });
            doc.read = true;
            await doc.save();
            res.json({ message: toView(doc) });
        } catch (err) {
            sendContactError(res, err, 'Не удалось отправить ответ');
        }
    });

    /**
     * @route PATCH /api/contact/:id/read
     * @description Пометить письмо прочитанным или непрочитанным.
     * @access super_admin
     * @param req.params.id ObjectId
     * @param req.body.read boolean
     * @returns Обновлённое письмо
     */
    router.patch('/:id/read', ...owner, async (req, res) => {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(404).json({ message: 'Сообщение не найдено' });
            return;
        }
        if (typeof req.body?.read !== 'boolean') {
            res.status(400).json({ message: 'Укажите read: true или false' });
            return;
        }
        try {
            const doc = await ContactMessage.findByIdAndUpdate(
                id,
                { $set: { read: req.body.read } },
                { new: true },
            );
            if (!doc) {
                res.status(404).json({ message: 'Сообщение не найдено' });
                return;
            }
            res.json({ message: toView(doc) });
        } catch (err) {
            sendContactError(res, err, 'Не удалось обновить сообщение');
        }
    });

    /**
     * @route DELETE /api/contact/:id
     * @description Удаляет письмо.
     * @access super_admin
     * @param req.params.id ObjectId
     * @returns 204
     */
    router.delete('/:id', ...owner, async (req, res) => {
        const id = routeParam(req.params.id);
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(404).json({ message: 'Сообщение не найдено' });
            return;
        }
        try {
            const doc = await ContactMessage.findByIdAndDelete(id);
            if (!doc) {
                res.status(404).json({ message: 'Сообщение не найдено' });
                return;
            }
            res.sendStatus(204);
        } catch (err) {
            sendContactError(res, err, 'Не удалось удалить сообщение');
        }
    });

    return router;
};
