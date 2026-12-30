/**
 * @file Админские маршруты пользователей: список, роль, журнал, почта, удаление.
 * Legacy GET /api/users/info и POST /api/users/register остаются в app.ts.
 */
import express, { type RequestHandler } from 'express';
import mongoose from 'mongoose';
import { Markup as TelegrafMarkup } from 'telegraf';
const Markup = TelegrafMarkup as any;

import User from '../models/User';
import RoleChangeLog from '../models/RoleChangeLog';
import { toPublicUser } from '../auth/tokenService';
import { isStudioRole, canAssignRole, canDeleteUser } from '../auth/roleHelpers';
import { requireAdmin } from '../auth/requireAdmin';
import { requireDbUser } from '../auth/requireDbUser';
import {
    linkEmailCredentials,
    mapDuplicateEmailError,
    getEmailErrorStatus,
} from '../auth/emailProvider';
import { safeNotify } from '../notifications/telegramNotify';
import { latestBandNamesByUser } from '../booking/latestBandNames';
import { deactivateContributor } from '../rent/ledger';
import { caughtLog, caughtMessage } from '../caughtError';

interface UserRouterOptions {
    /** JWT обязателен. */
    authenticateToken: RequestHandler;
    /** Пользователь есть в базе. */
    verifyUserExists: RequestHandler;
    /** Отправка сообщения пользователю (с таймаутом). */
    notifyUser: (chatId: string | number, text: string, extra?: object) => Promise<unknown>;
    /** URL Mini App для кнопки после подтверждения гостя. */
    miniAppUrl: string;
    /** Базовый URL веб-приложения для ссылки подтверждения почты. */
    webAppBaseUrl: string;
    /** Отправка писем; null, если SMTP не настроен. */
    sendMail: ((message: {
        to: string;
        subject: string;
        text: string;
        html?: string;
    }) => Promise<void> | void) | null;
    /** WebSocket broadcast (например users_update). */
    broadcastUpdate: (...args: any[]) => void;
}

/**
 * Маршруты `/api/users` для админки.
 * @param options Auth, почта, Telegram и broadcast приложения
 * @returns Router
 */
export const createUserRouter = ({
    authenticateToken,
    verifyUserExists,
    notifyUser,
    miniAppUrl,
    webAppBaseUrl,
    sendMail,
    broadcastUpdate,
}: UserRouterOptions) => {
    const router = express.Router();
    const admin = [authenticateToken, verifyUserExists, requireAdmin];

    /**
     * @route GET /api/users
     * @description Получает список всех пользователей.
     * @access Admin
     * @returns {Array<Object>} Список пользователей.
     */
    router.get('/', ...admin, async (req, res) => {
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

    /**
     * @route PUT /api/users/:id/role
     * @description Изменяет роль пользователя. Только для администраторов.
     * @access Admin
     * @param {string} req.params.id - ID пользователя.
     * @param {string} req.body.role - Новая роль ('admin', 'user', 'guest').
     * @returns {Object} Обновленный объект пользователя.
     */
    router.put('/:id/role', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;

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
    router.get('/:id/role-log', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;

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
     * @route PUT /api/users/:id/email-login
     * @description Админ задаёт почту и пароль; на почту уходит ссылка подтверждения.
     * @access Admin
     */
    router.put('/:id/email-login', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;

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
                    sendMail,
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

    /**
     * @route DELETE /api/users/:id
     * @description Удаляет пользователя. Только для администраторов.
     * Если он был в аренде, новые месяцы ему не открываются. Уже записанные месяцы остаются.
     * @access Admin
     * @param {string} req.params.id - ID пользователя для удаления.
     * @returns {Object} Сообщение об успешном удалении.
     */
    router.delete('/:id', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;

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

    return router;
};
