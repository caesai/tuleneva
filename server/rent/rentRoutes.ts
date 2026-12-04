/**
 * @file HTTP журнала аренды.
 * Правки — только admin / super_admin. Участник читает только свой журнал.
 * Напоминания в Telegram этот модуль не отправляет.
 */
import express, { type RequestHandler, type Response } from 'express';
import { requireAdmin } from '../auth/requireAdmin';
import { requireDbUser } from '../auth/requireDbUser';
import {
    AddRentContributorRequestSchema,
    RecordRentPaymentRequestSchema,
    SetRentRateRequestSchema,
} from '../../shared/contracts/rent';
import {
    RentLedgerError,
    addContributor,
    getAdminLedger,
    getMyLedger,
    recordPayment,
    removeContributor,
    setSharedRate,
    waiveMonth,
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
     * @description Свой статус и история. Чужих имён и сумм в ответе нет.
     * Текущий месяц активного участника открывается при чтении.
     * @access Любой пользователь из базы
     * @returns contributor, ставка если человек в списке, свои месяцы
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
     * @description Список платящих, ставка и остатки.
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
     * @route PUT /api/rent/admin/rate
     * @description Общая сумма с месяца. Прошлый месяц не меняется.
     * @access admin / super_admin
     * @param {number} req.body.amountRubles Целые рубли
     * @param {string} req.body.effectiveMonth YYYY-MM, не раньше текущего
     * @returns Журнал, сколько месяцев обновлено и сколько заморожено
     */
    router.put('/admin/rate', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;
        const parsed = SetRentRateRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: 'Проверьте сумму и месяц' });
            return;
        }
        try {
            const body = await setSharedRate({
                amountRubles: parsed.data.amountRubles,
                effectiveMonth: parsed.data.effectiveMonth,
                setBy: String(dbUser._id),
                now: new Date(),
            });
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route POST /api/rent/admin/contributors
     * @description Добавляет человека. Текущий месяц входит в журнал, если его не списать.
     * @access admin / super_admin
     * @param {string} req.body.userId Id пользователя
     * @param {boolean} [req.body.waiveCurrentMonth] Сразу списать текущий месяц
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
                waiveCurrentMonth: parsed.data.waiveCurrentMonth === true,
                now: new Date(),
            });
            res.status(201).json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route DELETE /api/rent/admin/contributors/:userId
     * @description Будущие месяцы этому человеку не открываются. Текущий остаётся.
     * @access admin / super_admin
     * @param {string} req.params.userId Id пользователя
     * @returns Журнал
     */
    router.delete('/admin/contributors/:userId', ...admin, async (req, res) => {
        if (!requireDbUser(req, res)) return;
        try {
            const body = await removeContributor(routeParam(req.params.userId), new Date());
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route POST /api/rent/admin/charges/:userId/:month/payments
     * @description Отмечает полную или частичную оплату. Сумма не больше остатка.
     * @access admin / super_admin
     * @param {string} req.params.userId Id участника
     * @param {string} req.params.month YYYY-MM
     * @param {number} req.body.amountRubles Принятые рубли
     * @returns Журнал
     */
    router.post('/admin/charges/:userId/:month/payments', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;
        const parsed = RecordRentPaymentRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: 'Укажите сумму в целых рублях' });
            return;
        }
        try {
            const body = await recordPayment({
                userId: routeParam(req.params.userId),
                month: routeParam(req.params.month),
                amountRubles: parsed.data.amountRubles,
                actorId: String(dbUser._id),
                now: new Date(),
            });
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    /**
     * @route POST /api/rent/admin/charges/:userId/:month/waive
     * @description Списывает остаток месяца. Уже принятые деньги остаются в истории.
     * @access admin / super_admin
     * @param {string} req.params.userId Id участника
     * @param {string} req.params.month YYYY-MM
     * @returns Журнал
     */
    router.post('/admin/charges/:userId/:month/waive', ...admin, async (req, res) => {
        const dbUser = requireDbUser(req, res);
        if (!dbUser) return;
        try {
            const body = await waiveMonth({
                userId: routeParam(req.params.userId),
                month: routeParam(req.params.month),
                actorId: String(dbUser._id),
                now: new Date(),
            });
            res.json(body);
        } catch (err) {
            sendRentError(res, err);
        }
    });

    return router;
};
