/**
 * @file Журнал общей аренды. Онлайн-оплаты и сообщений в Telegram здесь нет.
 * Начисление текущего месяца появляется при чтении и при правке списка,
 * отдельный cron и ручная миграция не нужны. Месяцы до декабря 2026
 * и пропущенные прошлые месяцы сами не дописываются.
 */
import mongoose from 'mongoose';
import User from '../models/User';
import RentContributor from '../models/RentContributor';
import RentRate from '../models/RentRate';
import RentCharge, { type RentChargeDoc } from '../models/RentCharge';
import {
    RENT_LEDGER_START_MONTH,
    applicableRentRate,
    assessRentMonth,
    isRentAmount,
    isRentMonthKey,
    moscowMonthKey,
    rentDisplayName,
    shiftRentMonth,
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
const toMonthView = (charge: RentChargeDoc, now: Date): RentMonthView => {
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
 * Открывает текущий месяц тем, кто сейчас в списке, если ставка уже есть
 * и месяц не раньше декабря 2026. Повторный вызов второй документ не создаёт.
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
    let created = 0;
    for (const person of contributors) {
        if (!mongoose.isValidObjectId(person.userId)) {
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
    const currentMonth = moscowMonthKey(now);
    const nextMonth = shiftRentMonth(currentMonth, 1) ?? currentMonth;
    const rates = await loadRates();
    const rate = applicableRentRate(rates, currentMonth);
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

    return {
        currentMonth,
        nextMonth,
        ledgerStart: RENT_LEDGER_START_MONTH,
        rate: rate ? { amountRubles: rate.amountRubles, effectiveMonth: rate.effectiveMonth } : null,
        rates,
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
    if (!isRentAmount(input.amountRubles)) {
        throw new RentLedgerError(400, 'Укажите сумму в целых рублях');
    }
    if (!isRentMonthKey(input.effectiveMonth)) {
        throw new RentLedgerError(400, 'Проверьте месяц');
    }
    if (input.effectiveMonth < RENT_LEDGER_START_MONTH) {
        throw new RentLedgerError(400, 'Начисления начинаются с декабря 2026');
    }
    const currentMonth = moscowMonthKey(input.now);
    if (input.effectiveMonth < currentMonth) {
        throw new RentLedgerError(400, 'Прошлый месяц сохраняет прежнюю сумму');
    }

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
 * Убирает человека из будущих месяцев. Уже открытый месяц остаётся.
 * @param userId Id пользователя
 * @param now Опорный момент
 * @returns Журнал
 */
export const removeContributor = async (
    userId: string,
    now: Date,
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
 * Записывает принятые рубли. Сумма не больше остатка. Списанный месяц не принимает платёж.
 * @param input Месяц, сумма и кто отметил
 * @returns Журнал
 */
export const recordPayment = async (input: {
    userId: string;
    month: string;
    amountRubles: number;
    actorId: string;
    now: Date;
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
        recordedAt: input.now,
        recordedBy: input.actorId,
    });
    await charge.save();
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
