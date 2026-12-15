/**
 * @file HTTP журнала студии.
 * Правки — только admin / super_admin. Участник читает только свой ответ.
 * Напоминания в Telegram этот модуль не отправляет.
 */
import express, { type RequestHandler, type Response } from 'express';
import { requireAdmin } from '../auth/requireAdmin';
import { requireDbUser } from '../auth/requireDbUser';
import {
    AddRentContributorRequestSchema,
    CreateRentGoalRequestSchema,
    RecordRentMovementRequestSchema,
    RemoveRentContributorRequestSchema,
    ResetRentLedgerRequestSchema,
    UpdateRentGoalRequestSchema,
} from '../../shared/contracts/rent';
import {
    RentLedgerError,
    addContributor,
    createGoal,
    deleteGoal,
    deleteIncome,
    deletePayment,
    getAdminLedger,
    getMyLedger,
    parseRentPaidOn,
    recordMovement,
    removeContributor,
    resetLedger,
    updateGoal,
} from './ledger';

interface RentRouterOptions {
    /** JWT обязателен. */
    authenticateToken: RequestHandler;
    /** Пользователь есть в базе. */
    verifyUserExists: RequestHandler;
}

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
 * Пишет отказ журнала или общий 500 без текста исключения.
 * @param res Ответ
 * @param err Пойманная ошибка
 */
const sendRentError = (res: Response, err: unknown): void => {
    if (err instanceof RentLedgerError) {
        res.status(err.status).json({ message: err.message });
        return;
    }
    const message = err instanceof Error ? err.message : 'unknown';
    console.error('Rent ledger failed:', message);
    res.status(500).json({ message: 'Не удалось записать аренду' });
};

/**
 * Маршруты `/api/rent`.
 * @param options Уже собранные middleware приложения
 * @returns Router
 */
export const createRentRouter = ({
    authenticateToken,
    verifyUserExists,
}: RentRouterOptions) => {
    const router = express.Router();
    const member = [authenticateToken, verifyUserExists];
    const admin = [authenticateToken, verifyUserExists, requireAdmin];

    /**
     * @route GET /api/rent/me
     * @description Свой статус. Чужих имён и платежей в ответе нет.
     * Активный участник видит прогресс целей текущего месяца.
     * @access Любой пользователь из базы
     * @returns contributor, итог месяца если человек в списке, свои переводы
     */
    router.get('/me', ...member, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;
        res.set('Cache-Control', 'no-store');
        try {
            const body = await getMyLedger(String(dbUser._id), new Date());
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route GET /api/rent/admin
     * @description Цели, общий котёл, журнал платежей и участники.
     * @access admin / super_admin
     * @returns Журнал студии
     */
    router.get('/admin', ...admin, async (req, res) => {
        if (!requireDbUser(req, res)) return;
        res.set('Cache-Control', 'no-store');
        try {
            res.json(await getAdminLedger(new Date()));
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route POST /api/rent/admin/goals
     * @description Новая цель. Основная — только постоянная, и такая уже может быть.
     * @access admin / super_admin
     * @param {string} req.body.title Название
     * @param {number} req.body.amountRubles Целые рубли
     * @param {'permanent'|'oneoff'} req.body.kind Постоянная или разовая
     * @param {string} req.body.openedMonth YYYY-MM, не раньше текущего
     * @param {boolean} [req.body.main] Сделать основной. Только если её ещё нет
     * @returns Журнал
     */
    router.post('/admin/goals', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;
        const parsed = CreateRentGoalRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: 'Проверьте цель' });
            return;
        }
        try {
            const body = await createGoal({
                title: parsed.data.title,
                amountRubles: parsed.data.amountRubles,
                kind: parsed.data.kind,
                openedMonth: parsed.data.openedMonth,
                main: parsed.data.main === true,
                actorId: String(dbUser._id),
                now: new Date(),
            });
            res.status(201).json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route PATCH /api/rent/admin/goals/:goalId
     * @description Название, новая сумма или остановка. Прошлый месяц не меняется.
     * Аренду остановить нельзя.
     * @access admin / super_admin
     * @param {string} req.params.goalId Id цели
     * @param {string} [req.body.title] Новое название
     * @param {number} [req.body.amountRubles] Новая сумма
     * @param {string} [req.body.effectiveMonth] С какого месяца сумма постоянной цели
     * @param {string} [req.body.retiredMonth] С какого месяца цель больше не учитывать
     * @returns Журнал
     */
    router.patch('/admin/goals/:goalId', ...admin, async (req, res) => {
        if (!requireDbUser(req, res)) return;
        const parsed = UpdateRentGoalRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: 'Проверьте цель' });
            return;
        }
        try {
            const body = await updateGoal({
                goalId: routeParam(req.params.goalId),
                now: new Date(),
                title: parsed.data.title,
                amountRubles: parsed.data.amountRubles,
                effectiveMonth: parsed.data.effectiveMonth,
                retiredMonth: parsed.data.retiredMonth,
            });
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route DELETE /api/rent/admin/goals/:goalId
     * @description Удаляет цель, которая ещё не вошла в прошлый месяц. Аренду не удаляет.
     * @access admin / super_admin
     * @param {string} req.params.goalId Id цели
     * @returns Журнал
     */
    router.delete('/admin/goals/:goalId', ...admin, async (req, res) => {
        if (!requireDbUser(req, res)) return;
        try {
            const body = await deleteGoal({
                goalId: routeParam(req.params.goalId),
                now: new Date(),
            });
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route POST /api/rent/admin/contributors
     * @description Добавляет участника. Месячная сумма ему не назначается.
     * @access admin / super_admin
     * @param {string} req.body.userId Id пользователя
     * @returns Журнал
     */
    router.post('/admin/contributors', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;
        const parsed = AddRentContributorRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: 'Проверьте, кого добавить' });
            return;
        }
        try {
            const body = await addContributor({
                userId: parsed.data.userId,
                actorId: String(dbUser._id),
                now: new Date(),
            });
            res.status(201).json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route DELETE /api/rent/admin/contributors/:userId
     * @description Убирает человека из участников. Платежи котла остаются.
     * С `eraseHistory: true` удаляются его старые начисления.
     * @access admin / super_admin
     * @param {string} req.params.userId Id пользователя
     * @param {boolean} [req.body.eraseHistory] Стереть старые начисления
     * @returns Журнал
     */
    router.delete('/admin/contributors/:userId', ...admin, async (req, res) => {
        if (!requireDbUser(req, res)) return;
        const raw = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
            ? req.body
            : {};
        const parsed = RemoveRentContributorRequestSchema.safeParse(raw);
        if (!parsed.success) {
            res.status(400).json({ message: 'Проверьте, как убрать человека' });
            return;
        }
        try {
            const body = await removeContributor(
                routeParam(req.params.userId),
                new Date(),
                parsed.data.eraseHistory === true,
            );
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route POST /api/rent/admin/payments
     * @description Платёж в общий котёл месяца. К конкретной цели не привязан
     * и старое начисление не закрывает.
     * @access admin / super_admin
     * @param {string} req.body.month Месяц YYYY-MM, не раньше декабря 2026
     * @param {number} req.body.amountRubles Целые рубли
     * @param {string} [req.body.userId] Пользователь из базы. Не вместе с именем
     * @param {string} [req.body.payerName] Имя без аккаунта. Не вместе с userId
     * @param {string} [req.body.paidOn] Дата платежа. Без неё — сейчас
     * @param {string} [req.body.note] Заметка
     * @returns Журнал
     */
    router.post('/admin/payments', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;
        const parsed = RecordRentMovementRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: 'Проверьте платёж' });
            return;
        }
        let paidOn: Date | undefined;
        if (parsed.data.paidOn) {
            const date = parseRentPaidOn(parsed.data.paidOn);
            if (!date) {
                res.status(400).json({ message: 'Проверьте дату платежа' });
                return;
            }
            paidOn = date;
        }
        try {
            const body = await recordMovement({
                month: parsed.data.month,
                amountRubles: parsed.data.amountRubles,
                actorId: String(dbUser._id),
                now: new Date(),
                userId: parsed.data.userId,
                payerName: parsed.data.payerName,
                paidOn,
                note: parsed.data.note,
            });
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route DELETE /api/rent/admin/income/:paymentId
     * @description Удаляет платёж котла. Старые начисления не меняет.
     * @access admin / super_admin
     * @param {string} req.params.paymentId Id платежа
     * @returns Журнал
     */
    router.delete('/admin/income/:paymentId', ...admin, async (req, res) => {
        if (!requireDbUser(req, res)) return;
        try {
            const body = await deleteIncome({
                paymentId: routeParam(req.params.paymentId),
                now: new Date(),
            });
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route DELETE /api/rent/admin/charges/:userId/:month/payments/:paymentId
     * @description Удаляет старую отметку внутри начисления. Котёл месяца пересчитывается.
     * @access admin / super_admin
     * @param {string} req.params.userId Id человека, на котором висит старое начисление
     * @param {string} req.params.month YYYY-MM
     * @param {string} req.params.paymentId Id платежа
     * @returns Журнал
     */
    router.delete('/admin/charges/:userId/:month/payments/:paymentId', ...admin, async (req, res) => {
        if (!requireDbUser(req, res)) return;
        try {
            const body = await deletePayment({
                userId: routeParam(req.params.userId),
                month: routeParam(req.params.month),
                paymentId: routeParam(req.params.paymentId),
                now: new Date(),
            });
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route POST /api/rent/admin/reset
     * @description Удаляет платежи, старые начисления и список участников.
     * Цели остаются. Без `{ confirm: true }` ничего не стирает.
     * @access admin / super_admin
     * @param {true} req.body.confirm Подтверждение очистки
     * @returns Журнал
     */
    router.post('/admin/reset', ...admin, async (req, res) => {
        if (!requireDbUser(req, res)) return;
        const parsed = ResetRentLedgerRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: 'Подтвердите очистку журнала' });
            return;
        }
        try {
            res.json(await resetLedger(new Date()));
        } catch (err) {
            sendRentError(res, err);
        }
    });

    return router;
};
