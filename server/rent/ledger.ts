/**
 * @file Журнал целей студии. Онлайн-оплаты и сообщений в Telegram здесь нет.
 * Старая цель аренды при первом чтении становится основной постоянной целью.
 * Новые месячные начисления людям больше не создаются: список — участники,
 * а платежи падают в общий котёл. Старые отметки в начислениях остаются
 * в журнале и тоже входят в котёл своего месяца.
 */
import mongoose from 'mongoose';
import User from '../models/User';
import RentContributor from '../models/RentContributor';
import RentTarget from '../models/RentTarget';
import RentSkippedMonth from '../models/RentSkippedMonth';
import RentCharge from '../models/RentCharge';
import RentIncome from '../models/RentIncome';
import RentGoal from '../models/RentGoal';
import {
    RENT_LEDGER_START_MONTH,
    allocateRentMonth,
    assembleRentPaymentLog,
    isRentAmount,
    isRentMonthKey,
    moscowMonthKey,
    rentDisplayName,
    shiftRentMonth,
    type RentAdminResponse,
    type RentGoalKind,
    type RentGoalView,
    type RentMeResponse,
    type RentMonthSummary,
    type RentPaymentLogEntry,
    type RentTransferView,
} from '../../shared/rentLedger';

/**
 * Ожидаемый отказ журнала: статус и короткая фраза для интерфейса.
 */
export class RentLedgerError extends Error {
    /** HTTP-статус. */
    readonly status: number;

    /**
     * @param status Код ответа
     * @param message Текст для администратора или участника
     */
    constructor(status: number, message: string) {
        super(message);
        this.name = 'RentLedgerError';
        this.status = status;
    }
}

/**
 * Ошибка уникального индекса.
 * @param err Пойманная ошибка
 * @returns true для кода 11000
 */
const isDuplicateKey = (err: unknown): boolean => (
    typeof err === 'object'
    && err !== null
    && 'code' in err
    && (err as { code?: unknown }).code === 11000
);

/**
 * Сохраняет id платежа, если документ записали ещё без него.
 * Иначе каждое чтение выдавало бы новый id и удаление не находило платёж.
 * @param userId Если задан — только начисления этого человека
 */
const persistPaymentIds = async (userId?: string): Promise<void> => {
    const charges = await RentCharge.find(userId ? { userId } : {})
        .select({ payments: 1 })
        .lean();
    for (const charge of charges) {
        const payments = charge.payments ?? [];
        if (payments.every((payment) => payment._id != null)) {
            continue;
        }
        await RentCharge.updateOne(
            { _id: charge._id },
            {
                $set: {
                    payments: payments.map((payment) => ({
                        _id: payment._id ?? new mongoose.Types.ObjectId(),
                        amountRubles: payment.amountRubles,
                        recordedAt: payment.recordedAt,
                        recordedBy: payment.recordedBy,
                        note: payment.note ?? '',
                    })),
                },
            },
        );
    }
};

/**
 * Переносит историю RentTarget в одну основную цель «Аренда».
 * Повторный вызов ничего не копирует. Сами документы цели не удаляются.
 * @returns Ничего. Гонка двух чтений упирается в уникальный индекс основной цели
 */
export const ensureRentGoalsMigrated = async (): Promise<void> => {
    const existing = await RentGoal.exists({ main: true });
    if (existing) {
        return;
    }
    const targets = await RentTarget.find().sort({ effectiveMonth: 1 }).lean();
    if (targets.length === 0) {
        return;
    }
    try {
        await RentGoal.create({
            title: 'Аренда',
            kind: 'permanent',
            main: true,
            openedMonth: targets[0].effectiveMonth,
            retiredMonth: null,
            amounts: targets.map((target) => ({
                effectiveMonth: target.effectiveMonth,
                amountRubles: target.amountRubles,
            })),
            sortOrder: 0,
            createdBy: targets[0].setBy,
        });
    } catch (err) {
        if (!isDuplicateKey(err)) {
            throw err;
        }
    }
};

/**
 * Все цели по порядку добавления.
 * @returns Цели для журнала и расчёта котла
 */
const loadGoals = async (): Promise<RentGoalView[]> => {
    const docs = await RentGoal.find().sort({ sortOrder: 1 }).lean();
    return docs.map((doc) => ({
        id: String(doc._id),
        title: doc.title,
        kind: doc.kind,
        main: Boolean(doc.main),
        openedMonth: doc.openedMonth,
        retiredMonth: doc.retiredMonth || null,
        amounts: (doc.amounts ?? [])
            .map((point) => ({
                effectiveMonth: point.effectiveMonth,
                amountRubles: point.amountRubles,
            }))
            .sort((left, right) => (left.effectiveMonth < right.effectiveMonth ? -1 : 1)),
        sortOrder: doc.sortOrder ?? 0,
    }));
};

/**
 * Платежи котла: старые отметки в начислениях и отдельные приходы.
 * Сумма начисления сама по себе деньгами не считается.
 * @returns Пары месяц и рубли
 */
const loadPotPayments = async (): Promise<{ month: string; amountRubles: number }[]> => {
    const charges = await RentCharge.find().select({ month: 1, payments: 1 }).lean();
    const incomes = await RentIncome.find().select({ month: 1, amountRubles: 1 }).lean();
    const rows: { month: string; amountRubles: number }[] = [];
    for (const charge of charges) {
        for (const payment of charge.payments ?? []) {
            rows.push({ month: charge.month, amountRubles: payment.amountRubles });
        }
    }
    for (const income of incomes) {
        rows.push({ month: income.month, amountRubles: income.amountRubles });
    }
    return rows;
};

/**
 * Проверяет месяц правки. Прошлый месяц и месяцы до декабря 2026 не меняются.
 * @param month Ключ YYYY-MM
 * @param now Опорный момент
 * @param pastMessage Текст, если месяц уже прошёл
 */
const assertEditableMonth = (month: string, now: Date, pastMessage: string): void => {
    if (!isRentMonthKey(month)) {
        throw new RentLedgerError(400, 'Проверьте месяц');
    }
    if (month < RENT_LEDGER_START_MONTH) {
        throw new RentLedgerError(400, 'Цели начинаются с декабря 2026');
    }
    if (month < moscowMonthKey(now)) {
        throw new RentLedgerError(400, pastMessage);
    }
};

/**
 * Журнал платежей из начислений и приходов. Новые сверху.
 * @param charges Начисления с платежами
 * @param incomes Приходы котла
 * @param nameByUser Имена участников
 * @returns Строки журнала
 */
const buildPaymentLog = (
    charges: {
        userId: string;
        month: string;
        payments?: { _id?: unknown; amountRubles: number; recordedAt: Date | string; note?: string }[];
    }[],
    incomes: {
        _id?: unknown;
        month: string;
        amountRubles: number;
        paidOn: Date | string;
        payerName: string;
        userId?: string;
        note?: string;
    }[],
    nameByUser: Map<string, string>,
): RentPaymentLogEntry[] => assembleRentPaymentLog(
    charges.map((charge) => ({
        userId: charge.userId,
        month: charge.month,
        payerName: nameByUser.get(charge.userId) || 'Без имени',
        payments: (charge.payments ?? []).map((payment) => ({
            id: String(payment._id),
            amountRubles: payment.amountRubles,
            recordedAt: new Date(payment.recordedAt).toISOString(),
            note: payment.note ?? '',
        })),
    })),
    incomes.map((income) => ({
        id: String(income._id),
        month: income.month,
        amountRubles: income.amountRubles,
        paidOn: new Date(income.paidOn).toISOString(),
        payerName: income.payerName,
        userId: income.userId || null,
        note: income.note ?? '',
    })),
);

/**
 * Собирает админский журнал. Новых начислений при чтении не создаёт.
 * @param now Опорный момент
 * @returns Цели, котёл текущего месяца, платежи и участники
 */
export const getAdminLedger = async (now: Date): Promise<RentAdminResponse> => {
    await ensureRentGoalsMigrated();
    await persistPaymentIds();
    const currentMonth = moscowMonthKey(now);
    const nextMonth = shiftRentMonth(currentMonth, 1) ?? currentMonth;
    const goals = await loadGoals();
    const contributors = await RentContributor.find().lean();
    const charges = await RentCharge.find().lean();
    const incomes = await RentIncome.find().lean();
    const ids = contributors
        .map((person) => person.userId)
        .filter((id) => mongoose.isValidObjectId(id));
    const users = await User.find({ _id: { $in: ids } })
        .select('first_name last_name username')
        .lean();
    const usersById = new Map(users.map((user) => [String(user._id), user]));
    const rows = contributors.map((person) => {
        const user = usersById.get(person.userId);
        return {
            userId: person.userId,
            displayName: user ? rentDisplayName(user) : (person.displayName || 'Удалённый пользователь'),
            username: user?.username ?? null,
            active: Boolean(person.active),
            deleted: !user,
        };
    });
    rows.sort((left, right) => {
        if (left.active !== right.active) {
            return left.active ? -1 : 1;
        }
        return left.displayName.localeCompare(right.displayName, 'ru');
    });
    const nameByUser = new Map(rows.map((person) => [person.userId, person.displayName]));
    const payments = buildPaymentLog(charges, incomes, nameByUser);
    const summary = allocateRentMonth(
        currentMonth,
        goals,
        payments.map((payment) => ({ month: payment.month, amountRubles: payment.amountRubles })),
    );
    return {
        currentMonth,
        nextMonth,
        ledgerStart: RENT_LEDGER_START_MONTH,
        goals,
        summary,
        payments,
        contributors: rows,
    };
};

/**
 * Свои переводы: старые отметки в начислениях и платежи котла с этим userId.
 * Заметки и чужие люди в список не входят.
 * @param userId Id пользователя
 * @returns Новые сверху
 */
const loadOwnTransfers = async (userId: string): Promise<RentTransferView[]> => {
    const charges = await RentCharge.find({ userId }).select({ month: 1, payments: 1 }).lean();
    const incomes = await RentIncome.find({ userId }).lean();
    const transfers: RentTransferView[] = [];
    for (const charge of charges) {
        for (const payment of charge.payments ?? []) {
            transfers.push({
                id: String(payment._id),
                month: charge.month,
                amountRubles: payment.amountRubles,
                paidOn: new Date(payment.recordedAt).toISOString(),
            });
        }
    }
    for (const income of incomes) {
        transfers.push({
            id: String(income._id),
            month: income.month,
            amountRubles: income.amountRubles,
            paidOn: new Date(income.paidOn).toISOString(),
        });
    }
    transfers.sort((left, right) => {
        if (left.paidOn !== right.paidOn) {
            return left.paidOn < right.paidOn ? 1 : -1;
        }
        return left.id < right.id ? 1 : -1;
    });
    return transfers;
};

/**
 * Личный журнал. Выборка только по id вызывающего.
 * Активный участник видит прогресс целей без имён. Чужие платежи не отдаются.
 * @param userId Id пользователя
 * @param now Опорный момент
 * @returns Свои переводы и, если человек в списке, итог месяца
 */
export const getMyLedger = async (userId: string, now: Date): Promise<RentMeResponse> => {
    const currentMonth = moscowMonthKey(now);
    const membership = await RentContributor.findOne({ userId }).lean();
    const [chargeCount, incomeCount] = await Promise.all([
        RentCharge.countDocuments({ userId }),
        RentIncome.countDocuments({ userId }),
    ]);
    const active = Boolean(membership?.active);
    const contributor = active || chargeCount > 0 || incomeCount > 0;
    if (!contributor) {
        return {
            contributor: false,
            currentMonth,
            active: false,
            summary: null,
            transfers: [],
        };
    }
    await ensureRentGoalsMigrated();
    await persistPaymentIds(userId);
    const transfers = await loadOwnTransfers(userId);
    let summary: RentMonthSummary | null = null;
    if (active) {
        summary = allocateRentMonth(currentMonth, await loadGoals(), await loadPotPayments());
    }
    return {
        contributor: true,
        currentMonth,
        active,
        summary,
        transfers,
    };
};

/**
 * Добавляет цель. Основная может быть только одна и только постоянная.
 * @param input Название, сумма, вид и месяц открытия
 * @returns Журнал
 */
export const createGoal = async (input: {
    title: string;
    amountRubles: number;
    kind: RentGoalKind;
    openedMonth: string;
    main: boolean;
    actorId: string;
    now: Date;
}): Promise<RentAdminResponse> => {
    await ensureRentGoalsMigrated();
    const title = input.title.trim();
    if (!title || title.length > 80) {
        throw new RentLedgerError(400, 'Укажите название');
    }
    if (!isRentAmount(input.amountRubles)) {
        throw new RentLedgerError(400, 'Укажите сумму в целых рублях');
    }
    if (input.kind !== 'permanent' && input.kind !== 'oneoff') {
        throw new RentLedgerError(400, 'Проверьте вид цели');
    }
    assertEditableMonth(input.openedMonth, input.now, 'Прошлый месяц не меняем');
    if (input.main) {
        if (input.kind !== 'permanent') {
            throw new RentLedgerError(400, 'Основная цель повторяется каждый месяц');
        }
        const existing = await RentGoal.exists({ main: true });
        if (existing) {
            throw new RentLedgerError(409, 'Основная цель уже есть');
        }
    }
    const last = await RentGoal.findOne().sort({ sortOrder: -1 }).select({ sortOrder: 1 }).lean();
    const sortOrder = (last?.sortOrder ?? -1) + 1;
    try {
        await RentGoal.create({
            title: title.slice(0, 80),
            kind: input.kind,
            main: input.main,
            openedMonth: input.openedMonth,
            retiredMonth: null,
            amounts: [{ effectiveMonth: input.openedMonth, amountRubles: input.amountRubles }],
            sortOrder,
            createdBy: input.actorId,
        });
    } catch (err) {
        if (isDuplicateKey(err)) {
            throw new RentLedgerError(409, 'Основная цель уже есть');
        }
        throw err;
    }
    return getAdminLedger(input.now);
};

/**
 * Меняет название, сумму или останавливает цель.
 * Сумма постоянной цели пишется новой точкой и прошлый месяц не трогает.
 * Аренду остановить нельзя.
 * @param input Что поменять
 * @returns Журнал
 */
export const updateGoal = async (input: {
    goalId: string;
    now: Date;
    title?: string;
    amountRubles?: number;
    effectiveMonth?: string;
    retiredMonth?: string;
}): Promise<RentAdminResponse> => {
    await ensureRentGoalsMigrated();
    if (!mongoose.isValidObjectId(input.goalId)) {
        throw new RentLedgerError(400, 'Проверьте цель');
    }
    const goal = await RentGoal.findById(input.goalId);
    if (!goal) {
        throw new RentLedgerError(404, 'Такой цели нет');
    }
    if (input.title != null) {
        const title = input.title.trim();
        if (!title) {
            throw new RentLedgerError(400, 'Укажите название');
        }
        goal.title = title.slice(0, 80);
    }
    if (input.retiredMonth != null) {
        if (goal.main) {
            throw new RentLedgerError(409, 'Аренда остаётся основной целью');
        }
        assertEditableMonth(input.retiredMonth, input.now, 'Прошлый месяц не меняем');
        if (input.retiredMonth < goal.openedMonth) {
            throw new RentLedgerError(400, 'Проверьте месяц');
        }
        goal.retiredMonth = input.retiredMonth;
    }
    if (input.amountRubles != null) {
        if (!isRentAmount(input.amountRubles)) {
            throw new RentLedgerError(400, 'Укажите сумму в целых рублях');
        }
        if (goal.kind === 'oneoff') {
            if (goal.openedMonth < moscowMonthKey(input.now)) {
                throw new RentLedgerError(409, 'Сумму разовой цели прошлого месяца не меняем');
            }
            goal.amounts = [{ effectiveMonth: goal.openedMonth, amountRubles: input.amountRubles }];
            goal.markModified('amounts');
        } else {
            if (!input.effectiveMonth) {
                throw new RentLedgerError(400, 'Укажите месяц');
            }
            assertEditableMonth(
                input.effectiveMonth,
                input.now,
                'Прошлый месяц сохраняет прежнюю сумму',
            );
            if (input.effectiveMonth < goal.openedMonth) {
                throw new RentLedgerError(400, 'Проверьте месяц');
            }
            const amounts = goal.amounts
                .map((point) => ({
                    effectiveMonth: point.effectiveMonth,
                    amountRubles: point.amountRubles,
                }))
                .filter((point) => point.effectiveMonth !== input.effectiveMonth);
            amounts.push({
                effectiveMonth: input.effectiveMonth,
                amountRubles: input.amountRubles,
            });
            amounts.sort((left, right) => (left.effectiveMonth < right.effectiveMonth ? -1 : 1));
            goal.amounts = amounts;
            goal.markModified('amounts');
        }
    }
    await goal.save();
    return getAdminLedger(input.now);
};

/**
 * Удаляет цель, которая ещё не попала в прошлый месяц.
 * Аренду и уже начавшуюся историю не стирает: такую цель останавливают.
 * @param input Id цели и опорный момент
 * @returns Журнал
 */
export const deleteGoal = async (input: {
    goalId: string;
    now: Date;
}): Promise<RentAdminResponse> => {
    if (!mongoose.isValidObjectId(input.goalId)) {
        throw new RentLedgerError(400, 'Проверьте цель');
    }
    const goal = await RentGoal.findById(input.goalId);
    if (!goal) {
        throw new RentLedgerError(404, 'Такой цели нет');
    }
    if (goal.main) {
        throw new RentLedgerError(409, 'Аренду не удаляем');
    }
    if (goal.openedMonth < moscowMonthKey(input.now)) {
        throw new RentLedgerError(409, 'Прошлый месяц хранит эту цель');
    }
    await goal.deleteOne();
    return getAdminLedger(input.now);
};

/**
 * Добавляет человека в участники целей. Начисление ему не открывается.
 * @param input Кого добавить
 * @returns Журнал
 */
export const addContributor = async (input: {
    userId: string;
    actorId: string;
    now: Date;
}): Promise<RentAdminResponse> => {
    if (!mongoose.isValidObjectId(input.userId)) {
        throw new RentLedgerError(400, 'Некорректный пользователь');
    }
    const user = await User.findById(input.userId);
    if (!user) {
        throw new RentLedgerError(404, 'Пользователь не найден');
    }
    const displayName = rentDisplayName(user).slice(0, 200);
    const existing = await RentContributor.findOne({ userId: input.userId });
    if (existing?.active) {
        throw new RentLedgerError(409, 'Этот человек уже в списке');
    }
    if (existing) {
        existing.active = true;
        existing.removedAt = null;
        existing.displayName = displayName;
        existing.addedBy = input.actorId;
        await existing.save();
    } else {
        try {
            await RentContributor.create({
                userId: input.userId,
                active: true,
                addedBy: input.actorId,
                displayName,
            });
        } catch (err) {
            if (isDuplicateKey(err)) {
                throw new RentLedgerError(409, 'Этот человек уже в списке');
            }
            throw err;
        }
    }
    return getAdminLedger(input.now);
};

/**
 * Убирает человека из участников. Новых начислений и раньше не будет.
 * С `eraseHistory` стирает его старые начисления. Платежи котла остаются.
 * @param userId Id пользователя
 * @param now Опорный момент
 * @param eraseHistory Стереть старые начисления этого человека
 * @returns Журнал
 */
export const removeContributor = async (
    userId: string,
    now: Date,
    eraseHistory = false,
): Promise<RentAdminResponse> => {
    if (!mongoose.isValidObjectId(userId)) {
        throw new RentLedgerError(400, 'Некорректный пользователь');
    }
    const existing = await RentContributor.findOne({ userId, active: true });
    if (!existing) {
        throw new RentLedgerError(404, 'Этого человека нет в списке');
    }
    existing.active = false;
    existing.removedAt = now;
    await existing.save();
    if (eraseHistory) {
        await RentCharge.deleteMany({ userId });
        await RentSkippedMonth.deleteMany({ userId });
    }
    return getAdminLedger(now);
};

/**
 * Снимает человека со списка при удалении пользователя.
 * Платежи и старые начисления не стирает.
 * @param userId Id удалённого пользователя
 * @param now Опорный момент
 */
export const deactivateContributor = async (
    userId: string,
    now: Date = new Date(),
): Promise<void> => {
    await RentContributor.updateOne(
        { userId, active: true },
        { $set: { active: false, removedAt: now } },
    );
};

/**
 * Разбирает дату платежа. День без времени — полдень UTC, чтобы календарь Москвы
 * показал тот же день. Пустая строка не ожидается.
 * @param value YYYY-MM-DD или разбор, который понимает Date
 * @returns Момент или null, если дата не существует
 */
export const parseRentPaidOn = (value: string): Date | null => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const [year, month, day] = value.split('-').map(Number);
        const probe = new Date(Date.UTC(year, month - 1, day));
        if (
            probe.getUTCFullYear() !== year
            || probe.getUTCMonth() !== month - 1
            || probe.getUTCDate() !== day
        ) {
            return null;
        }
        return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        return null;
    }
    return parsed;
};

/**
 * Записывает платёж в общий котёл месяца. К цели он не привязан
 * и в старое начисление не кладётся, даже если оно ещё открыто.
 * @param input Кто, за какой месяц, сколько и когда
 * @returns Журнал
 */
export const recordMovement = async (input: {
    month: string;
    amountRubles: number;
    actorId: string;
    now: Date;
    userId?: string;
    payerName?: string;
    paidOn?: Date;
    note?: string;
}): Promise<RentAdminResponse> => {
    if (!isRentMonthKey(input.month) || input.month < RENT_LEDGER_START_MONTH) {
        throw new RentLedgerError(400, 'Проверьте месяц');
    }
    if (!isRentAmount(input.amountRubles)) {
        throw new RentLedgerError(400, 'Укажите сумму в целых рублях');
    }
    const userId = input.userId?.trim() ?? '';
    const payerName = input.payerName?.trim() ?? '';
    if (Boolean(userId) === Boolean(payerName)) {
        throw new RentLedgerError(400, 'Укажите, кто заплатил');
    }
    if (payerName.length > 200) {
        throw new RentLedgerError(400, 'Слишком длинное имя');
    }
    const note = (input.note ?? '').trim().slice(0, 500);
    const paidOn = input.paidOn ?? input.now;
    let storedName = payerName.slice(0, 200);
    let storedUserId = '';
    if (userId) {
        if (!mongoose.isValidObjectId(userId)) {
            throw new RentLedgerError(400, 'Некорректный пользователь');
        }
        const user = await User.findById(userId);
        if (!user) {
            throw new RentLedgerError(404, 'Пользователь не найден');
        }
        storedName = rentDisplayName(user).slice(0, 200);
        storedUserId = userId;
    }
    await RentIncome.create({
        month: input.month,
        amountRubles: input.amountRubles,
        paidOn,
        payerName: storedName,
        userId: storedUserId,
        note,
        recordedBy: input.actorId,
    });
    return getAdminLedger(input.now);
};

/**
 * Удаляет платёж котла. Старые начисления не трогает.
 * @param input Id платежа и опорный момент
 * @returns Журнал
 */
export const deleteIncome = async (input: {
    paymentId: string;
    now: Date;
}): Promise<RentAdminResponse> => {
    if (!mongoose.isValidObjectId(input.paymentId)) {
        throw new RentLedgerError(400, 'Проверьте платёж');
    }
    const income = await RentIncome.findById(input.paymentId);
    if (!income) {
        throw new RentLedgerError(404, 'Такого платежа нет');
    }
    await income.deleteOne();
    return getAdminLedger(input.now);
};

/**
 * Удаляет одну старую отметку внутри начисления.
 * Само начисление остаётся, чтобы история месяца не пропадала целиком.
 * @param input Платёж и опорный момент
 * @returns Журнал
 */
export const deletePayment = async (input: {
    userId: string;
    month: string;
    paymentId: string;
    now: Date;
}): Promise<RentAdminResponse> => {
    if (!mongoose.isValidObjectId(input.userId) || !isRentMonthKey(input.month)) {
        throw new RentLedgerError(400, 'Проверьте участника и месяц');
    }
    if (!mongoose.isValidObjectId(input.paymentId)) {
        throw new RentLedgerError(400, 'Проверьте платёж');
    }
    const charge = await RentCharge.findOne({ userId: input.userId, month: input.month });
    if (!charge) {
        throw new RentLedgerError(404, 'Начисления за этот месяц нет');
    }
    const index = charge.payments.findIndex((payment) => String(payment._id) === input.paymentId);
    if (index < 0) {
        throw new RentLedgerError(404, 'Такого платежа нет');
    }
    charge.payments.splice(index, 1);
    charge.markModified('payments');
    await charge.save();
    return getAdminLedger(input.now);
};

/**
 * Стирает платежи, старые начисления и список участников.
 * Цели остаются. Доля каждого больше не используется и тоже не стирается.
 * @param now Опорный момент
 * @returns Журнал без платежей, с прежними целями
 */
export const resetLedger = async (now: Date): Promise<RentAdminResponse> => {
    await RentContributor.deleteMany({});
    await RentCharge.deleteMany({});
    await RentSkippedMonth.deleteMany({});
    await RentIncome.deleteMany({});
    return getAdminLedger(now);
};
