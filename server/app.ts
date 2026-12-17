/**
 * Express application factory (no listen, no Telegraf launch).
 * `trust proxy` берётся из `TRUST_PROXY` (по умолчанию `loopback`).
 */
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import jwt, { type JwtPayload, type VerifyErrors } from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Markup as TelegrafMarkup } from 'telegraf';
const Markup = TelegrafMarkup as any;

import User from './models/User';
import RoleChangeLog from './models/RoleChangeLog';
import { createAuthRouter } from './auth/authRoutes';
import { signAuthToken, buildAuthResponse, toPublicUser } from './auth/tokenService';
import {
    parseTelegramUser,
} from './auth/telegramProvider';
import {
    findUserByTelegramId,
    upsertTelegramUser,
} from './auth/identityService';
import { isAdminLike, isStudioRole, canAssignRole, canDeleteUser } from './auth/roleHelpers';
import { requireAdmin } from './auth/requireAdmin';
import { requireDbUser } from './auth/requireDbUser';
import { createOptionalAuth } from './auth/optionalAuth';
import {
    linkEmailCredentials,
    mapDuplicateEmailError,
    getEmailErrorStatus,
} from './auth/emailProvider';
import { createSmtpSendMail } from './auth/mailer';
import { safeNotify } from './notifications/telegramNotify';
import { createBooking } from './booking/createBooking';
import { closeStudioDay, reopenStudioDay } from './booking/closedDays';
import { latestBandNamesByUser } from './booking/latestBandNames';
import { createMusicRouter } from './music/musicRoutes';
import { createBookingStatsRouter } from './booking/statsRoutes';
import { createRentRouter } from './rent/rentRoutes';
import { deactivateContributor } from './rent/ledger';
import { registerMusicHtmlRoutes } from './seo/musicHtml';
import type { ObjectStorage } from './storage/objectStorage';
import { isStealthMode } from './config/stealthMode';
import { resolveTrustProxy } from './config/trustProxy';
import { createPresetRateLimiter } from './auth/rateLimit';
import { createCalendarAccess } from './auth/calendarAccess';
import { createContactRouter } from './contact/contactRoutes';
import { caughtLog, caughtMessage } from './caughtError';

/**
 * Запускает Telegram-уведомление после уже отправленного ответа.
 * Синхронный сбой не уходит в catch, который пишет второй JSON.
 * @param {(() => Promise<unknown>) | undefined} afterResponse
 * @returns {void}
 */
const notifyAfterResponse = (afterResponse: (() => Promise<unknown>) | undefined) => {
    if (!afterResponse) return;
    try {
        safeNotify(afterResponse());
    } catch (err) {
        console.error('Background telegram notify failed:', caughtLog(err));
    }
};

/**
 * @param {object} options
 * @param {string} options.jwtSecret
 * @param {string} options.botToken
 * @param {string} [options.miniAppUrl]
 * @param {string} [options.webAppBaseUrl]
 * @param {Function} [options.notifyAdmins]
 * @param {Function} [options.notifyUser] - Отправка сообщения пользователю (с таймаутом)
 * @param {Function} [options.notifyOwner] - Best-effort пинг super_admin о письме с главной. true, если дошло
 * @param {Function} [options.broadcastUpdate]
 * @param {Function|null} [options.sendMail] - Отправка писем; по умолчанию SMTP из env
 * @param {import('telegraf').Telegraf|null} [options.telegramBot] - Бот для webhook
 * @param {string|null} [options.telegramWebhookSecret] - X-Telegram-Bot-Api-Secret-Token
 * @param {import('./storage/objectStorage').ObjectStorage|null} [options.objectStorage] - Медиа музыки. null: загрузка отвечает 503
 * @param {string} [options.indexHtml] - Готовый index.html для /music. В проде читается dist/index.html
 * @param {string} [options.indexHtmlPath] - Путь к dist/index.html, если он не рядом с cwd сервера
 * @param {boolean} [options.stealthMode] - Календарь только для users. По умолчанию STEALTH_MODE, иначе включён
 */
const createApp = ({
    jwtSecret,
    botToken,
    miniAppUrl = 'https://t.me/tuleneva25_bot',
    webAppBaseUrl = 'https://tuleneva25.ru',
    notifyAdmins = async (..._args: any[]) => {},
    notifyUser = async (..._args: any[]) => {},
    notifyOwner = async () => false,
    broadcastUpdate = (..._args: any[]) => {},
    sendMail = undefined,
    telegramBot = null,
    telegramWebhookSecret = null,
    objectStorage = null,
    indexHtml = undefined,
    indexHtmlPath = undefined,
    stealthMode = undefined,
}: any) => {
    const mailSender = sendMail === undefined ? createSmtpSendMail() : sendMail;
    const booking = createBooking({ broadcastUpdate, notifyAdmins, notifyUser });
    const stealth = typeof stealthMode === 'boolean' ? stealthMode : isStealthMode();
    const calendarAccess = createCalendarAccess({ jwtSecret, botToken, stealth });

    const app = express();
    // Один локальный Nginx. Пустой TRUST_PROXY — loopback, не «доверять всем».
    app.set('trust proxy', resolveTrustProxy());
    const bookLimit = createPresetRateLimiter('book');
    const cancelLimit = createPresetRateLimiter('cancel');
    const closedDayLimit = createPresetRateLimiter('closedDay');
    /**
     * Общий счётчик с POST /api/auth/providers/telegram/register:
     * legacy-алиас не удваивает бюджет.
     */
    const telegramRegisterLimit = createPresetRateLimiter('telegramRegister');
    app.use(cors({
        origin: webAppBaseUrl,
        methods: ['GET', 'POST', 'PUT', 'DELETE'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Telegram-Init-Data'],
    }));
    app.use(express.json({ limit: '32kb' }));

/**
 * @route GET /api/config
 * @description Публичный флаг стелс-режима. Слотов и броней здесь нет.
 * @returns {{ stealthMode: boolean }}
 */
app.get('/api/config', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ stealthMode: stealth });
});

/**
 * @route GET /api/health
 * @description Liveness для CD: 200 только при живом соединении с MongoDB.
 */
app.get('/api/health', (req, res) => {
    const mongoOk = mongoose.connection.readyState === 1;
    if (!mongoOk) {
        return res.status(503).json({ ok: false, mongo: 'disconnected' });
    }
    return res.status(200).json({ ok: true, mongo: 'connected' });
});

/**
 * @route POST /api/telegram/webhook
 * @description Приём обновлений Telegram (вместо long polling на VPS без доступа к api.telegram.org).
 */
app.post('/api/telegram/webhook', (req, res) => {
    if (!telegramBot || !telegramWebhookSecret) {
        return res.sendStatus(404);
    }
    const header = req.get('X-Telegram-Bot-Api-Secret-Token');
    if (header !== telegramWebhookSecret) {
        console.warn(
            'Telegram webhook rejected: secret mismatch or missing header',
            header ? '(header present, value differs)' : '(header absent)',
        );
        return res.sendStatus(401);
    }
    console.log(
        'Telegram webhook update',
        req.body?.update_id,
        req.body?.message?.text || req.body?.message?.entities?.[0]?.type || '',
    );
    // Сразу 200, чтобы Telegram не ретраил; ответ пользователю уходит через Worker отдельно.
    res.sendStatus(200);
    telegramBot.handleUpdate(req.body).catch((err: {
        message?: string;
        on?: { method?: string };
    }) => {
        console.error(
            'Telegram webhook handleUpdate failed:',
            err?.message || err,
            err?.on ? `on ${err.on.method || '?'}` : '',
        );
    });
});

/**
 * Middleware для аутентификации JWT токена.
 * Проверяет заголовок Authorization, верифицирует токен и добавляет информацию о пользователе в req.user.
 * 
 * @param {import('express').Request} req - Объект запроса Express.
 * @param {import('express').Response} res - Объект ответа Express.
 * @param {import('express').NextFunction} next - Функция передачи управления следующему middleware.
 * @returns {void}
 */
const authenticateToken = (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer <token>

    if (token == null) return res.sendStatus(401); // No token

    // Секрет фабрики — строка. В токене лежат userId и role.
    jwt.verify(
        token,
        jwtSecret as string,
        (err: VerifyErrors | null, user: JwtPayload | string | undefined) => {
            if (err) return res.sendStatus(403); // Invalid token
            req.user = user as Express.Request['user'];
            next();
        },
    );
};

/**
 * Middleware для проверки существования пользователя в БД.
 * Проверяет, что пользователь из токена существует в базе данных,
 * и добавляет актуальные данные пользователя в req.dbUser.
 * 
 * @param {import('express').Request} req - Объект запроса Express.
 * @param {import('express').Response} res - Объект ответа Express.
 * @param {import('express').NextFunction} next - Функция передачи управления следующему middleware.
 * @returns {void}
 */
const optionalAuthenticate = createOptionalAuth(jwtSecret);

const verifyUserExists = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const user = await User.findById(req.user!.userId);
        if (!user) {
            return res.status(404).json({ error: 'User not found.' });
        }
        req.dbUser = user; // Актуальные данные из БД
        next();
    } catch (err) {
        console.error('Error verifying user existence:', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
};

app.use('/api/music', createMusicRouter({
    authenticateToken,
    verifyUserExists,
    optionalAuthenticate,
    objectStorage: objectStorage as ObjectStorage | null,
}));

/**
 * Журнал общей аренды. Коллекции создаёт Mongoose при первом обращении.
 * Уведомлений в Telegram здесь нет.
 */
app.use('/api/rent', createRentRouter({
    authenticateToken,
    verifyUserExists,
}));

/**
 * Сводка броней за месяц. Считается по слотам Rehearsal, аренду не читает.
 * @route GET /api/bookings/stats
 */
app.use('/api/bookings', createBookingStatsRouter({
    authenticateToken,
    verifyUserExists,
}));

/**
 * Письма с главной. Гость пишет без JWT. Ящик — только super_admin.
 * Пинг в Telegram не задерживает ответ.
 * @route POST /api/contact
 * @route GET /api/contact/unread-count
 * @route GET /api/contact
 * @route PATCH /api/contact/:id/read
 * @route DELETE /api/contact/:id
 */
app.use('/api/contact', createContactRouter({
    authenticateToken,
    verifyUserExists,
    notifyOwner,
}));

registerMusicHtmlRoutes(app, {
    webAppBaseUrl,
    indexHtml,
    indexHtmlPath,
});

app.use('/api/auth', createAuthRouter({
    jwtSecret: jwtSecret,
    botToken: botToken,
    miniAppUrl,
    webAppBaseUrl: webAppBaseUrl,
    authenticateToken,
    verifyUserExists,
    notifyAdmins,
    sendMail: mailSender,
    broadcastUpdate,
    stealthMode: stealth,
    telegramRegisterLimit,
}));

app.get('/', (req, res) => {
    res.send('Hello World!');
});

/** Совместимость: GET /api/users/info */
app.get('/api/users/info', authenticateToken, verifyUserExists, async (req, res) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;
    const token = signAuthToken(dbUser, jwtSecret);
    const provider = dbUser.identities?.[0]?.provider || (dbUser.telegram_id ? 'telegram' : null);
    res.status(200).json(buildAuthResponse(dbUser, token, provider));
});

/**
 * @route POST /api/users/register
 * @description Регистрация нового пользователя (запрос доступа).
 * Создает пользователя в БД с ролью guest и уведомляет админа.
 * 
 * @param {Object} req.body.initData - Сырые данные инициализации Telegram.
 * @param {string} req.body.user - JSON строка с данными пользователя.
 * @returns {Object} JSON с токеном и данными пользователя.
 */
/** @deprecated Используйте POST /api/auth/providers/telegram/register */
app.post('/api/users/register', telegramRegisterLimit, async (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    const { user: userData } = req.body;
    try {
        const tg = parseTelegramUser(userData, botToken);
        const existing = await findUserByTelegramId(tg.user.id);
        if (stealth && !existing) {
            return res.status(403).json({ valid: false, message: 'Registration is closed.' });
        }
        if (existing) {
            return res.status(400).json({ valid: false, message: 'User already registered' });
        }
        const user = await upsertTelegramUser(tg.user, { role: 'guest' });
        const token = signAuthToken(user, jwtSecret);
        res.status(201).json(buildAuthResponse(user, token, 'telegram'));
        broadcastUpdate('users_update', { reason: 'telegram_register_legacy' });
        safeNotify(
            notifyAdmins(`@${user.username || user.first_name} запрашивает доступ к бронированию.`),
        );
    } catch (error) {
        console.log(error);
        res.status(500).json({ valid: false, message: 'Registration error' });
    }
});

// Protected Endpoints

/**
 * @route GET /api/users
 * @description Получает список всех пользователей.
 * @access Admin
 * @returns {Array<Object>} Список пользователей.
 */
app.get('/api/users', authenticateToken, verifyUserExists, requireAdmin, async (req, res) => {
    try {
        const users = await User.find();
        const bands = await latestBandNamesByUser();
        res.json(users.map((u) => ({
            ...toPublicUser(u),
            bandName: bands.get(String(u._id)) ?? null,
        })));
    } catch (err) {
        res.status(500).json({ message: caughtMessage(err) });
    }
});

// Admin endpoints

/**
 * @route PUT /api/users/:id/role
 * @description Изменяет роль пользователя. Только для администраторов.
 * @access Admin
 * @param {string} req.params.id - ID пользователя.
 * @param {string} req.body.role - Новая роль ('admin', 'user', 'guest').
 * @returns {Object} Обновленный объект пользователя.
 */
app.put('/api/users/:id/role', authenticateToken, verifyUserExists, async (req, res) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;
    if (!isAdminLike(dbUser.role)) {
        return res.status(403).json({ message: 'Access denied' });
    }

    const { id } = req.params;
    const { role } = req.body;

    if (!isStudioRole(role)) {
        return res.status(400).json({ message: 'Invalid role provided.' });
    }

    if (String(id) === String(dbUser._id)) {
        return res.status(403).json({ message: 'Cannot change your own role.' });
    }

    try {
        const user = await User.findById(id);
        if (!user) {
            return res.status(404).json({ message: 'User not found.' });
        }

        if (!canAssignRole(dbUser.role, user.role, role)) {
            return res.status(403).json({ message: 'Insufficient permissions to assign this role.' });
        }

        const oldRole = user.role;
        user.role = role;
        await user.save();

        try {
            await RoleChangeLog.create({
                actorId: dbUser._id,
                targetId: user._id,
                fromRole: oldRole,
                toRole: role,
            });
        } catch (logErr) {
            console.error('Role change log failed:', caughtLog(logErr));
        }

        res.json(toPublicUser(user));
        broadcastUpdate('users_update', { reason: 'role_change' });

        if (oldRole === 'guest' && role === 'user' && user.telegram_id) {
            const message = `
                    Авторизация подтверждена, теперь вы можете бронировать репетиции, для этого запустите мини аппку по кнопке
                `;
            safeNotify(
                notifyUser(
                    user.telegram_id,
                    message,
                    Markup.inlineKeyboard([
                        [Markup.button.webApp('Запустить мини аппку', miniAppUrl)],
                    ]),
                ),
            );
        }
    } catch (err) {
        res.status(500).json({ message: caughtMessage(err) });
    }
});

/**
 * @route GET /api/users/:id/role-log
 * @description Журнал смен ролей для пользователя (компактный список).
 * @access Admin
 */
app.get('/api/users/:id/role-log', authenticateToken, verifyUserExists, async (req, res) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;
    if (!isAdminLike(dbUser.role)) {
        return res.status(403).json({ message: 'Access denied' });
    }

    const { id } = req.params;
    // В типе Express `:id` бывает массивом. На этом маршруте параметр один, строка.
    if (!mongoose.Types.ObjectId.isValid(id as string)) {
        return res.status(400).json({ message: 'Invalid user id.' });
    }

    try {
        const entries = await RoleChangeLog.find({ targetId: id })
            .sort({ createdAt: -1 })
            .limit(20)
            .lean();
        res.json({
            entries: entries.map((e) => ({
                id: String(e._id),
                actorId: String(e.actorId),
                targetId: String(e.targetId),
                fromRole: e.fromRole,
                toRole: e.toRole,
                createdAt: e.createdAt,
            })),
        });
    } catch (err) {
        res.status(500).json({ message: caughtMessage(err) });
    }
});

/**
 * @route DELETE /api/users/:id
 * @description Удаляет пользователя. Только для администраторов.
 * Если он был в аренде, новые месяцы ему не открываются. Уже записанные месяцы остаются.
 * @access Admin
 * @param {string} req.params.id - ID пользователя для удаления.
 * @returns {Object} Сообщение об успешном удалении.
 */
/**
 * @route PUT /api/users/:id/email-login
 * @description Админ задаёт почту и пароль; на почту уходит ссылка подтверждения.
 * @access Admin
 */
app.put('/api/users/:id/email-login', authenticateToken, verifyUserExists, async (req, res) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;
    if (!isAdminLike(dbUser.role)) {
        return res.status(403).json({ message: 'Access denied' });
    }

    const { id } = req.params;
    const { email, password } = req.body || {};

    try {
        const targetUser = await User.findById(id);
        if (!targetUser) {
            return res.status(404).json({ message: 'User not found.' });
        }

        // Те же границы, что для смены роли: admin не трогает admin/super_admin
        if (!canAssignRole(dbUser.role, targetUser.role, targetUser.role)) {
            return res.status(403).json({ message: 'Insufficient permissions to edit this user.' });
        }

        const { user: updated, pendingConfirmation } = await linkEmailCredentials(
            targetUser,
            email,
            password,
            {
                skipCurrentPassword: true,
                webAppBaseUrl,
                sendMail: mailSender,
            },
        );
        res.status(200).json({
            ...toPublicUser(updated),
            pendingConfirmation,
            message: pendingConfirmation
                ? 'Confirmation email sent'
                : 'Password updated',
        });
    } catch (err) {
        const mapped = mapDuplicateEmailError(err);
        console.error('Admin email-login error:', mapped);
        const statusFromErr = getEmailErrorStatus(mapped);
        const mappedMessage = mapped instanceof Error ? mapped.message : '';
        const status = statusFromErr
            || (mappedMessage.includes('Invalid') || mappedMessage.includes('Password')
                || mappedMessage.includes('Current password')
                ? 400
                : 500);
        const message = statusFromErr === 409
            ? 'Email already in use'
            : (statusFromErr && statusFromErr < 500
                ? mappedMessage
                : 'Failed to set email login');
        res.status(status).json({ message });
    }
});

app.delete('/api/users/:id', authenticateToken, verifyUserExists, async (req, res) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;
    if (!isAdminLike(dbUser.role)) {
        return res.status(403).json({ message: 'Access denied' });
    }

    const { id } = req.params;

    try {
        const targetUser = await User.findById(id);
        if (!targetUser) {
            return res.status(404).json({ message: 'User not found.' });
        }

        if (!canDeleteUser(dbUser.role, targetUser, dbUser._id)) {
            return res.status(403).json({ message: 'Insufficient permissions to delete this user.' });
        }

        const user = await User.findByIdAndDelete(id);
        if (!user) {
            return res.status(404).json({ message: 'User not found.' });
        }
        await deactivateContributor(String(id));
        res.json({ message: 'User deleted successfully.' });
        broadcastUpdate('users_update', { reason: 'user_deleted' });
    } catch (err) {
        res.status(500).json({ message: caughtMessage(err) });
    }
});

/**
 * @route POST /api/book
 * @description Создает бронирование репетиции (логика в createBooking).
 * @access Protected (User/Admin)
 * @param {string} req.body.date - Дата бронирования (DD/MM/YYYY).
 * @param {Array<string>} req.body.hours - Массив часов для бронирования.
 * @param {string} req.body.band_name - Название группы (опционально).
 * @returns {Object} Обновленный объект репетиции.
 */
app.post('/api/book', bookLimit, authenticateToken, verifyUserExists, async (req, res) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;

    let result;
    try {
        const { date, hours, band_name, rehearsalType } = req.body;
        result = await booking.book({
            dbUser,
            date,
            hours,
            band_name,
            rehearsalType,
        });
    } catch (err) {
        console.error('An error occurred during booking:', err);
        res.status(500).json({ error: 'An internal server error occurred.' });
        return;
    }
    res.status(result.status).json(result.body);
    notifyAfterResponse(result.afterResponse);
});

/**
 * @route DELETE /api/cancel
 * @description Отменяет бронирование репетиции (логика в createBooking).
 * @access Protected (User can cancel own, Admin can cancel any)
 * @param {string} req.body.date - Дата бронирования (DD/MM/YYYY).
 * @param {Array<string>} req.body.hours - Массив часов для отмены.
 * @returns {Object} Сообщение об успешной отмене и обновленные данные.
 */
app.delete('/api/cancel', cancelLimit, authenticateToken, verifyUserExists, async (req, res) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;

    let result;
    try {
        const { date, hours } = req.body;
        result = await booking.cancel({
            dbUser,
            date,
            hours,
        });
    } catch (err) {
        console.error('An error occurred during cancellation:', err);
        res.status(500).json({ error: 'An internal server error occurred.' });
        return;
    }
    res.status(result.status).json(result.body);
    notifyAfterResponse(result.afterResponse);
});

/**
 * @route POST /api/closed-days
 * @description Закрывает календарный день студии целиком. Брони не отменяет.
 * Telegram уходит только при `notify: true` и только записавшимся на этот день.
 * @access admin / super_admin
 * @param {string} req.body.date - Дата DD/MM/YYYY (сутки Europe/Moscow)
 * @param {string} [req.body.note] - Короткий комментарий, до 200 символов
 * @param {boolean} [req.body.notify] - true отправляет сообщения; иначе тишина
 * @returns {Object} closed, date, note, affectedUsers, notified
 */
app.post('/api/closed-days', closedDayLimit, authenticateToken, verifyUserExists, requireAdmin, async (req, res) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;

    try {
        const result = await closeStudioDay({
            dbUser,
            body: req.body,
            notifyUser,
            broadcastUpdate,
        });
        res.status(result.status).json(result.body);
    } catch (err) {
        console.error('An error occurred while closing a studio day:', err);
        res.status(500).json({ error: 'An internal server error occurred.' });
    }
});

/**
 * @route DELETE /api/closed-days
 * @description Снова открывает день для новых броней. Сообщения не отправляет.
 * @access admin / super_admin
 * @param {string} req.body.date - Дата DD/MM/YYYY
 * @returns {Object} closed: false и date
 */
app.delete('/api/closed-days', closedDayLimit, authenticateToken, verifyUserExists, requireAdmin, async (req, res) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;

    try {
        const result = await reopenStudioDay({
            body: req.body,
            broadcastUpdate,
        });
        res.status(result.status).json(result.body);
    } catch (err) {
        console.error('An error occurred while reopening a studio day:', err);
        res.status(500).json({ error: 'An internal server error occurred.' });
    }
});

/**
 * @route GET /api/timetable
 * @description Даты месяца с бронями (`result`) и закрытые дни (`closed`).
 * Пустой закрытый день есть только во втором списке.
 * Используется для подсветки дат в календаре.
 * @access Public, если STEALTH_MODE выключен. Иначе только пользователь из users (JWT или init data).
 * @param {string} req.query.date - Дата (DD/MM/YYYY) для определения месяца.
 * @returns {Object} JSON с массивом дат (строки DD/MM/YYYY).
 */
app.get('/api/timetable', calendarAccess, async (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');

    try {
        const result = await booking.getMonthDates({ date: req.query.date });
        res.status(result.status).json(result.body);
    } catch (err) {
        console.error('An error occurred while fetching booked hours:', err);
        res.status(500).json({ error: 'An internal server error occurred.' });
    }
});

/**
 * @route GET /api/hours
 * @description Слоты дня и флаг закрытия. Закрытие не зависит от того, есть ли брони.
 * @access Public при выключенном стелсе (опциональный Bearer JWT: PII только для role !== guest).
 * В стелсе — только пользователь из users.
 * @param {string} req.query.date - Дата (DD/MM/YYYY).
 * @returns {Object} JSON с массивом слотов; PII только для авторизованных участников.
 */
app.get('/api/hours', calendarAccess, optionalAuthenticate, async (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');

    try {
        const result = await booking.getDayHours({
            date: req.query.date,
            dbUser: req.dbUser,
        });
        return res.status(result.status).json(result.body);
    } catch (error) {
        console.error('Error fetching hours:', error);
        return res.status(500).json({ message: 'Server error' });
    }
});

    return app;
};

export {
    createApp,
};
