import type { NextFunction, Request, Response } from 'express';
import { isSuperAdmin } from './roleHelpers';
import { requireDbUser } from './requireDbUser';

/**
 * Middleware: доступ только для super_admin (после verifyUserExists).
 * Нет пользователя — 401, как у `requireDbUser`. Любая другая роль — 403.
 * Письма с главной — личные, их не открывает обычный admin.
 * @param req Express request
 * @param res Express response
 * @param next Следующий middleware
 */
const requireSuperAdmin = (req: Request, res: Response, next: NextFunction) => {
    const dbUser = requireDbUser(req, res);
    if (!dbUser) return;
    if (!isSuperAdmin(dbUser.role)) {
        return res.status(403).json({ message: 'Access denied' });
    }
    next();
};

export {
    requireSuperAdmin,
};
