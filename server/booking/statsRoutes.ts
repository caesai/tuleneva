/**
 * @file Чтение сводки броней. Только admin и super_admin.
 * Запись броней, отмена и журнал аренды здесь не меняются.
 */
import express, { type RequestHandler, type Response } from 'express';
import { resolveBookingStatsMonth } from '../../shared/bookingStats';
import { requireAdmin } from '../auth/requireAdmin';
import { requireDbUser } from '../auth/requireDbUser';
import { loadBookingMonthStats } from './stats';

interface BookingStatsRouterOptions {
    /** JWT обязателен. */
    authenticateToken: RequestHandler;
    /** Пользователь есть в базе. */
    verifyUserExists: RequestHandler;
}

/**
 * Пишет 500 без текста исключения.
 * @param res Ответ
 * @param err Пойманная ошибка
 */
const sendStatsError = (res: Response, err: unknown): void => {
    const message = err instanceof Error ? err.message : 'unknown';
    console.error('Booking stats failed:', message);
    res.status(500).json({ message: 'Не удалось посчитать брони' });
};

/**
 * Маршрут GET /api/bookings/stats.
 * @param options Уже собранные middleware приложения
 * @returns Router
 */
export const createBookingStatsRouter = ({
    authenticateToken,
    verifyUserExists,
}: BookingStatsRouterOptions) => {
    const router = express.Router();
    const admin = [authenticateToken, verifyUserExists, requireAdmin];

    /**
     * @route GET /api/bookings/stats
     * @description Часы и сессии за месяц. Без month — текущий месяц Москвы.
     * Считается по слотам Rehearsal. Отменённых слотов в документах уже нет.
     * Закрытый день сюда не входит: это не бронь.
     * @access admin / super_admin
     * @param {string} [req.query.month] YYYY-MM
     * @returns Итог студии и люди, у которых в этом месяце есть брони
     */
    router.get('/stats', ...admin, async (req, res) => {
        if (!requireDbUser(req, res)) return;
        const monthQuery = req.query.month;
        const raw = Array.isArray(monthQuery) ? monthQuery[0] : monthQuery;
        const resolved = resolveBookingStatsMonth(raw, new Date());
        if (!resolved.ok) {
            res.status(400).json({ message: 'Некорректный месяц' });
            return;
        }
        res.set('Cache-Control', 'no-store');
        try {
            res.json(await loadBookingMonthStats(resolved.month));
        } catch (err) {
            sendStatsError(res, err);
        }
    });

    return router;
};
