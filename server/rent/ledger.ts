/**
 * @file Журнал общей аренды. Онлайн-оплаты и сообщений в Telegram здесь нет.
 * Начисление текущего месяца появляется при чтении и при правке списка,
 * отдельный cron и ручная миграция не нужны. Месяцы до декабря 2026
 * и пропущенные прошлые месяцы сами не дописываются.
 * Удалённый месяц записан отдельно: иначе следующее чтение откроет его снова.
 * Деньги без открытого начисления лежат отдельно и тоже входят в цель месяца.
 */
import mongoose from 'mongoose';
import User from '../models/User';
import RentContributor from '../models/RentContributor';
import RentRate from '../models/RentRate';
import RentTarget from '../models/RentTarget';
import RentSkippedMonth from '../models/RentSkippedMonth';
import RentCharge from '../models/RentCharge';
import RentIncome from '../models/RentIncome';
import {
    RENT_LEDGER_START_MONTH,
    applicableRentRate,
    assembleRentPaymentLog,
    assessRentMonth,
    isRentAmount,
    isRentMonthKey,
    moscowMonthKey,
    rentDisplayName,
    shiftRentMonth,
    summarizeRentMonth,
    type RentAdminResponse,
    type RentMeResponse,
    type RentMonthView,
    type RentRateView,
    type SetRentRateResult,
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
 * Сумма уже принятых платежей.
 * @param charge Начисление
 * @returns Рубли
 */
const sumPayments = (charge: { payments?: { amountRubles: number }[] }): number => (
    (charge.payments ?? []).reduce((sum, payment) => sum + payment.amountRubles, 0)
);

/**
 * Месяц в ответ API. Id администратора, который принял деньги, наружу не отдаём.
 * @param charge Документ начисления
 * @param now Опорный момент для просрочки
 * @returns Месяц журнала
 */
const toMonthView = (charge: {
    month: string;
    amountDue: number;
    waived: boolean;
    payments?: { _id?: unknown; amountRubles: number; recordedAt: Date | string }[];
}, now: Date): RentMonthView => {
    const assessed = assessRentMonth({
        month: charge.month,
        amountDue: charge.amountDue,
        paid: sumPayments(charge),
        waived: charge.waived,
        now,
    });
    return {
        ...assessed,
        payments: (charge.payments ?? []).map((payment) => ({
            id: String(payment._id),
            amountRubles: payment.amountRubles,
            recordedAt: new Date(payment.recordedAt).toISOString(),
        })),
    };
};

/**
 * История ставок по возрастанию месяца.
 * @returns Точки ставки
 */
const loadRates = async (): Promise<RentRateView[]> => {
    const docs = await RentRate.find().sort({ effectiveMonth: 1 }).lean();
    return docs.map((doc) => ({
        effectiveMonth: doc.effectiveMonth,
        amountRubles: doc.amountRubles,
    }));
};

/**
 * История цели студии по возрастанию месяца.
 * @returns Точки цели
 */
const loadTargets = async (): Promise<RentRateView[]> => {
    const docs = await RentTarget.find().sort({ effectiveMonth: 1 }).lean();
    return docs.map((doc) => ({
        effectiveMonth: doc.effectiveMonth,
        amountRubles: doc.amountRubles,
    }));
};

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
 * Проверяет сумму и месяц для доли или цели. Прошлый месяц не переписывается.
 * @param amountRubles Целые рубли
 * @param effectiveMonth Месяц, с которого сумма действует
 * @param now Опорный момент
 * @param pastMessage Текст, если месяц уже прошёл
 */
const assertUpcomingAmount = (
    amountRubles: number,
    effectiveMonth: string,
    now: Date,
    pastMessage: string,
): void => {
    if (!isRentAmount(amountRubles)) {
        throw new RentLedgerError(400, 'Укажите сумму в целых рублях');
    }
    if (!isRentMonthKey(effectiveMonth)) {
        throw new RentLedgerError(400, 'Проверьте месяц');
    }
    if (effectiveMonth < RENT_LEDGER_START_MONTH) {
        throw new RentLedgerError(400, 'Начисления начинаются с декабря 2026');
    }
    if (effectiveMonth < moscowMonthKey(now)) {
        throw new RentLedgerError(400, pastMessage);
    }
};

/**
 * Открывает текущий месяц тем, кто сейчас в списке, если ставка уже есть
 * и месяц не раньше декабря 2026. Повторный вызов второй документ не создаёт.
 * Месяц, который админ удалил, снова не открывается.
 * @param now Опорный момент
 * @returns Сколько новых начислений записано
 */
export const ensureCurrentCharges = async (now: Date): Promise<number> => {
    const month = moscowMonthKey(now);
    if (month < RENT_LEDGER_START_MONTH) {
        return 0;
    }
    const rate = applicableRentRate(await loadRates(), month);
    if (!rate) {
        return 0;
    }
    const contributors = await RentContributor.find({ active: true }).lean();
    const skipped = new Set(
        (await RentSkippedMonth.find({ month }).select({ userId: 1 }).lean())
            .map((row) => row.userId),
    );
    let created = 0;
    for (const person of contributors) {
        if (!mongoose.isValidObjectId(person.userId)) {
            continue;
        }
        if (skipped.has(person.userId)) {
            continue;
        }
        const userExists = await User.exists({ _id: person.userId });
        if (!userExists) {
            continue;
        }
        const existing = await RentCharge.exists({ userId: person.userId, month });
        if (existing) {
            continue;
        }
        try {
            await RentCharge.create({
                userId: person.userId,
                month,
                amountDue: rate.amountRubles,
                payments: [],
                waived: false,
            });
            created += 1;
        } catch (err) {
            if (!isDuplicateKey(err)) {
                throw err;
            }
        }
    }
    return created;
};

/**
 * Собирает админский журнал. Перед чтением открывает текущий месяц.
 * @param now Опорный момент
 * @returns Журнал всех, кто когда-либо был в списке
 */
export const getAdminLedger = async (now: Date): Promise<RentAdminResponse> => {
    await ensureCurrentCharges(now);
    await persistPaymentIds();
    const currentMonth = moscowMonthKey(now);
    const nextMonth = shiftRentMonth(currentMonth, 1) ?? currentMonth;
    const rates = await loadRates();
    const rate = applicableRentRate(rates, currentMonth);
    const targets = await loadTargets();
    const target = applicableRentRate(targets, currentMonth);
    const contributors = await RentContributor.find().lean();
    const charges = await RentCharge.find().lean();
    const ids = contributors
        .map((person) => person.userId)
        .filter((id) => mongoose.isValidObjectId(id));
    const users = await User.find({ _id: { $in: ids } })
        .select('first_name last_name username')
        .lean();
    const usersById = new Map(users.map((user) => [String(user._id), user]));
    const chargesByUser = new Map<string, typeof charges>();
    for (const charge of charges) {
        const list = chargesByUser.get(charge.userId) ?? [];
        list.push(charge);
        chargesByUser.set(charge.userId, list);
    }

    const rows = contributors.map((person) => {
        const user = usersById.get(person.userId);
        const months = (chargesByUser.get(person.userId) ?? [])
            .slice()
            .sort((left, right) => (left.month < right.month ? 1 : left.month > right.month ? -1 : 0))
            .map((charge) => toMonthView(charge, now));
        const outstanding = months.reduce((sum, month) => sum + month.outstanding, 0);
        return {
            userId: person.userId,
            displayName: user ? rentDisplayName(user) : (person.displayName || 'Удалённый пользователь'),
            username: user?.username ?? null,
            active: Boolean(person.active),
            deleted: !user,
            outstanding,
            months,
        };
    });
    rows.sort((left, right) => {
        if (left.active !== right.active) {
            return left.active ? -1 : 1;
        }
        return left.displayName.localeCompare(right.displayName, 'ru');
    });

    const incomes = await RentIncome.find().lean();
    const nameByUser = new Map(rows.map((person) => [person.userId, person.displayName]));
    const payments = assembleRentPaymentLog(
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
    const summary = summarizeRentMonth(
        currentMonth,
        rows.flatMap((person) => person.months),
        target?.amountRubles ?? null,
        incomes,
    );

    return {
        currentMonth,
        nextMonth,
        ledgerStart: RENT_LEDGER_START_MONTH,
        rate: rate ? { amountRubles: rate.amountRubles, effectiveMonth: rate.effectiveMonth } : null,
        rates,
        target: target ? { amountRubles: target.amountRubles, effectiveMonth: target.effectiveMonth } : null,
        targets,
        summary,
        payments,
        contributors: rows,
    };
};

/**
 * Личный журнал. Выборка только по id вызывающего.
 * @param userId Id пользователя
 * @param now Опорный момент
 * @returns Свои месяцы или пустой ответ, если человек не в аренде
 */
export const getMyLedger = async (userId: string, now: Date): Promise<RentMeResponse> => {
    const currentMonth = moscowMonthKey(now);
    const membership = await RentContributor.findOne({ userId }).lean();
    const chargeCount = await RentCharge.countDocuments({ userId });
    const active = Boolean(membership?.active);
    const contributor = active || chargeCount > 0;
    if (!contributor) {
        return {
            contributor: false,
            currentMonth,
            active: false,
            rate: null,
            months: [],
        };
    }
    if (active) {
        await ensureCurrentCharges(now);
    }
    await persistPaymentIds(userId);
    const charges = await RentCharge.find({ userId }).sort({ month: -1 });
    const rate = active
        ? applicableRentRate(await loadRates(), currentMonth)
        : null;
    return {
        contributor: true,
        currentMonth,
        active,
        rate: rate ? { amountRubles: rate.amountRubles, effectiveMonth: rate.effectiveMonth } : null,
        months: charges.map((charge) => toMonthView(charge, now)),
    };
};

/**
 * Задаёт общую ставку с указанного месяца. Прошлый месяц не переписывается.
 * Месяц без платежей и без списания, который ещё не прошёл, получает новую сумму.
 * @param input Сумма, месяц и кто сохранил
 * @returns Журнал и сколько месяцев остались при прежней сумме
 */
export const setSharedRate = async (input: {
    amountRubles: number;
    effectiveMonth: string;
    setBy: string;
    now: Date;
}): Promise<SetRentRateResult> => {
    assertUpcomingAmount(
        input.amountRubles,
        input.effectiveMonth,
        input.now,
        'Прошлый месяц сохраняет прежнюю сумму',
    );
    const currentMonth = moscowMonthKey(input.now);

    await RentRate.findOneAndUpdate(
        { effectiveMonth: input.effectiveMonth },
        { $set: { amountRubles: input.amountRubles, setBy: input.setBy } },
        { upsert: true, new: true },
    );

    const rates = await loadRates();
    const charges = await RentCharge.find({ month: { $gte: input.effectiveMonth } });
    let updatedCharges = 0;
    let keptCharges = 0;
    for (const charge of charges) {
        if (charge.month < currentMonth) {
            continue;
        }
        const next = applicableRentRate(rates, charge.month);
        if (!next || charge.amountDue === next.amountRubles) {
            continue;
        }
        const locked = charge.waived || (charge.payments?.length ?? 0) > 0;
        if (locked) {
            keptCharges += 1;
            continue;
        }
        charge.amountDue = next.amountRubles;
        await charge.save();
        updatedCharges += 1;
    }

    return {
        ledger: await getAdminLedger(input.now),
        updatedCharges,
        keptCharges,
    };
};

/**
 * Задаёт цель аренды студии целиком с указанного месяца.
 * Доли участников не меняет. Прошлый месяц хранит прежнюю цель.
 * @param input Сумма, месяц и кто сохранил
 * @returns Журнал
 */
export const setStudioTarget = async (input: {
    amountRubles: number;
    effectiveMonth: string;
    setBy: string;
    now: Date;
}): Promise<RentAdminResponse> => {
    assertUpcomingAmount(
        input.amountRubles,
        input.effectiveMonth,
        input.now,
        'Прошлый месяц сохраняет прежнюю цель',
    );
    await RentTarget.findOneAndUpdate(
        { effectiveMonth: input.effectiveMonth },
        { $set: { amountRubles: input.amountRubles, setBy: input.setBy } },
        { upsert: true },
    );
    return getAdminLedger(input.now);
};

/**
 * Добавляет человека в общий взнос и открывает текущий месяц.
 * До декабря 2026 начисления нет. Без ставки список не пополняется.
 * @param input Кого добавить и списывать ли текущий месяц
 * @returns Журнал
 */
export const addContributor = async (input: {
    userId: string;
    actorId: string;
    waiveCurrentMonth: boolean;
    now: Date;
}): Promise<RentAdminResponse> => {
    if (!mongoose.isValidObjectId(input.userId)) {
        throw new RentLedgerError(400, 'Некорректный пользователь');
    }
    const currentMonth = moscowMonthKey(input.now);
    const rateMonth = currentMonth < RENT_LEDGER_START_MONTH
        ? RENT_LEDGER_START_MONTH
        : currentMonth;
    const rate = applicableRentRate(await loadRates(), rateMonth);
    if (!rate) {
        throw new RentLedgerError(409, 'Сначала укажите сумму аренды за месяц');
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

    await ensureCurrentCharges(input.now);
    if (input.waiveCurrentMonth && currentMonth >= RENT_LEDGER_START_MONTH) {
        const charge = await RentCharge.findOne({ userId: input.userId, month: currentMonth });
        if (charge && !charge.waived && sumPayments(charge) < charge.amountDue) {
            charge.waived = true;
            charge.waivedAt = input.now;
            charge.waivedBy = input.actorId;
            await charge.save();
        }
    }
    return getAdminLedger(input.now);
};

/**
 * Убирает человека из будущих месяцев.
 * С `eraseHistory` также стирает его начисления, платежи и списания
 * и снимает запрет на месяцы, чтобы повторное добавление снова шло с чистого листа.
 * Пока человек не в списке, чтение журнала эти месяцы не открывает.
 * @param userId Id пользователя
 * @param now Опорный момент
 * @param eraseHistory Стереть уже открытые месяцы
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
 * Снимает активный взнос при удалении пользователя. Историю месяцев не стирает.
 * Если человека в списке не было, ничего не делает.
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
 * Записывает принятые рубли в начисление. Сумма не больше остатка.
 * Списанный месяц не принимает платёж. Дата по умолчанию — момент отметки.
 * @param input Месяц, сумма и кто отметил
 * @returns Журнал
 */
export const recordPayment = async (input: {
    userId: string;
    month: string;
    amountRubles: number;
    actorId: string;
    now: Date;
    paidOn?: Date;
    note?: string;
}): Promise<RentAdminResponse> => {
    if (!mongoose.isValidObjectId(input.userId) || !isRentMonthKey(input.month)) {
        throw new RentLedgerError(400, 'Проверьте участника и месяц');
    }
    if (!isRentAmount(input.amountRubles)) {
        throw new RentLedgerError(400, 'Укажите сумму в целых рублях');
    }
    const charge = await RentCharge.findOne({ userId: input.userId, month: input.month });
    if (!charge) {
        throw new RentLedgerError(404, 'Начисления за этот месяц нет');
    }
    if (charge.waived) {
        throw new RentLedgerError(409, 'Месяц списан');
    }
    const outstanding = Math.max(0, charge.amountDue - sumPayments(charge));
    if (outstanding <= 0) {
        throw new RentLedgerError(409, 'Месяц уже оплачен');
    }
    if (input.amountRubles > outstanding) {
        throw new RentLedgerError(409, 'Сумма больше остатка');
    }
    charge.payments.push({
        amountRubles: input.amountRubles,
        recordedAt: input.paidOn ?? input.now,
        recordedBy: input.actorId,
        note: (input.note ?? '').trim().slice(0, 500),
    });
    await charge.save();
    return getAdminLedger(input.now);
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
 * Записывает платёж в журнал месяца.
 * Если плательщик есть в базе и у него открыт долг за этот месяц,
 * сумма ложится в начисление, как обычная отметка оплаты.
 * Иначе это отдельный приход: начисление не создаётся.
 * Сумма больше открытого остатка не режется и не делится — как при отметке оплаты.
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

    if (userId) {
        if (!mongoose.isValidObjectId(userId)) {
            throw new RentLedgerError(400, 'Некорректный пользователь');
        }
        const user = await User.findById(userId);
        if (!user) {
            throw new RentLedgerError(404, 'Пользователь не найден');
        }
        const charge = await RentCharge.findOne({ userId, month: input.month });
        const outstanding = charge ? Math.max(0, charge.amountDue - sumPayments(charge)) : 0;
        const open = Boolean(charge && !charge.waived && outstanding > 0);
        if (open) {
            return recordPayment({
                userId,
                month: input.month,
                amountRubles: input.amountRubles,
                actorId: input.actorId,
                now: input.now,
                paidOn,
                note,
            });
        }
        await RentIncome.create({
            month: input.month,
            amountRubles: input.amountRubles,
            paidOn,
            payerName: rentDisplayName(user).slice(0, 200),
            userId,
            note,
            recordedBy: input.actorId,
        });
        return getAdminLedger(input.now);
    }

    await RentIncome.create({
        month: input.month,
        amountRubles: input.amountRubles,
        paidOn,
        payerName: payerName.slice(0, 200),
        userId: '',
        note,
        recordedBy: input.actorId,
    });
    return getAdminLedger(input.now);
};

/**
 * Удаляет отдельный приход. Начисления и платежи долей не трогает.
 * @param input Id прихода и опорный момент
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
 * Списывает остаток месяца. Уже оплаченный месяц не списывается.
 * Повторный вызов ничего не меняет.
 * @param input Месяц и кто списал
 * @returns Журнал
 */
export const waiveMonth = async (input: {
    userId: string;
    month: string;
    actorId: string;
    now: Date;
}): Promise<RentAdminResponse> => {
    if (!mongoose.isValidObjectId(input.userId) || !isRentMonthKey(input.month)) {
        throw new RentLedgerError(400, 'Проверьте участника и месяц');
    }
    const charge = await RentCharge.findOne({ userId: input.userId, month: input.month });
    if (!charge) {
        throw new RentLedgerError(404, 'Начисления за этот месяц нет');
    }
    if (!charge.waived) {
        if (sumPayments(charge) >= charge.amountDue) {
            throw new RentLedgerError(409, 'Месяц уже оплачен');
        }
        charge.waived = true;
        charge.waivedAt = input.now;
        charge.waivedBy = input.actorId;
        await charge.save();
    }
    return getAdminLedger(input.now);
};

/**
 * Удаляет одну принятую сумму. Остаток и статус месяца считаются заново.
 * Списанный месяц остаётся списанным, уже принятые деньги уменьшаются.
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
 * Удаляет месяц вместе с платежами и списанием.
 * Сначала записывает запрет, чтобы параллельное чтение не создало месяц заново.
 * @param input Участник, месяц и опорный момент
 * @returns Журнал
 */
export const deleteChargeMonth = async (input: {
    userId: string;
    month: string;
    now: Date;
}): Promise<RentAdminResponse> => {
    if (!mongoose.isValidObjectId(input.userId) || !isRentMonthKey(input.month)) {
        throw new RentLedgerError(400, 'Проверьте участника и месяц');
    }
    const charge = await RentCharge.findOne({ userId: input.userId, month: input.month }).select({ _id: 1 });
    if (!charge) {
        throw new RentLedgerError(404, 'Начисления за этот месяц нет');
    }
    try {
        await RentSkippedMonth.updateOne(
            { userId: input.userId, month: input.month },
            { $setOnInsert: { userId: input.userId, month: input.month } },
            { upsert: true },
        );
    } catch (err) {
        if (!isDuplicateKey(err)) {
            throw err;
        }
    }
    await RentCharge.deleteOne({ _id: charge._id });
    return getAdminLedger(input.now);
};

/**
 * Стирает начисления, платежи, отдельные приходы и список платящих.
 * Доля каждого и цель студии остаются: после очистки учёт можно начать заново.
 * Сначала уходит список, чтобы чтение не открыло текущий месяц снова.
 * @param now Опорный момент
 * @returns Пустой журнал с прежней долей и целью
 */
export const resetLedger = async (now: Date): Promise<RentAdminResponse> => {
    await RentContributor.deleteMany({});
    await RentCharge.deleteMany({});
    await RentSkippedMonth.deleteMany({});
    await RentIncome.deleteMany({});
    return getAdminLedger(now);
};
