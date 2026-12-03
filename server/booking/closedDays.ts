/**
 * @file Закрытие и открытие календарного дня студии.
 * Запись живёт отдельно от Rehearsal. Telegram уходит только при notify: true
 * и только людям с бронью на этот день.
 */
import User, { type UserDocument } from '../models/User';
import Rehearsal from '../models/Rehearsal';
import ClosedDay from '../models/ClosedDay';
import {
    CloseStudioDayRequestSchema,
    ReopenStudioDayRequestSchema,
} from '../../shared/contracts/schedule';
import { formatClosureNotice } from '../telegram/scheduleMessages';
import {
    dayFilter,
    formatStudioDayLabel,
    parseStudioDay,
    type StudioDayBounds,
} from './studioDay';

/** Ответ HTTP-адаптера закрытия и открытия дня. */
export interface ClosedDayHttpResult {
    status: number;
    body: {
        error?: string;
        closed?: boolean;
        date?: string;
        note?: string;
        affectedUsers?: number;
        notified?: number;
    };
}

/** Состояние дня для расписания и бота. */
export interface ClosedDayState {
    closed: boolean;
    note: string;
}

/**
 * Ошибка уникального индекса MongoDB.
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
 * Уникальные id людей, у которых на этот день есть бронь.
 * Массив — текущий формат hours, объект с ключами HH:MM — старый.
 * @param hours Поле Rehearsal.hours
 * @returns Id без повторов
 */
const collectBookedUserIds = (hours: unknown): string[] => {
    const ids: string[] = [];
    if (Array.isArray(hours)) {
        for (const slot of hours) {
            if (!slot || typeof slot !== 'object' || !('userId' in slot)) {
                continue;
            }
            const userId = (slot as { userId?: unknown }).userId;
            if (userId) {
                ids.push(String(userId));
            }
        }
    } else if (hours && typeof hours === 'object') {
        for (const [key, slot] of Object.entries(hours as Record<string, { status?: string; userId?: unknown }>)) {
            if (!/^\d{1,2}:\d{2}$/.test(key) || !slot || slot.status !== 'BOOKED' || !slot.userId) {
                continue;
            }
            ids.push(String(slot.userId));
        }
    }
    return [...new Set(ids)];
};

/**
 * Закрыт ли уже этот календарный день.
 * @param bounds Границы дня
 * @returns true, если запись закрытия есть
 */
export const isDayClosed = async (bounds: StudioDayBounds): Promise<boolean> => {
    const doc = await ClosedDay.exists(dayFilter(bounds));
    return doc != null;
};

/**
 * Закрытие дня по подписи DD/MM/YYYY.
 * Неразборная дата — открытый день без комментария.
 * @param date Дата из запроса или команды бота
 * @returns closed и короткий комментарий
 */
export const loadClosedDay = async (date: unknown): Promise<ClosedDayState> => {
    const bounds = parseStudioDay(date);
    if (!bounds) {
        return { closed: false, note: '' };
    }
    const doc = await ClosedDay.findOne(dayFilter(bounds)).lean();
    if (!doc) {
        return { closed: false, note: '' };
    }
    return {
        closed: true,
        note: typeof doc.note === 'string' ? doc.note : '',
    };
};

/**
 * Подписи закрытых дней внутри месяца.
 * @param monthStart Начало месяца, UTC
 * @param monthEnd Конец месяца, UTC
 * @returns DD/MM/YYYY по возрастанию даты
 */
export const listClosedDayLabels = async (monthStart: Date, monthEnd: Date): Promise<string[]> => {
    const docs = await ClosedDay.find({
        date: { $gte: monthStart, $lte: monthEnd },
    }).select('date').sort({ date: 1 }).lean();
    return docs.map((doc) => formatStudioDayLabel(doc.date));
};

/**
 * Складывает whitespace и обрезает комментарий до одного короткого предложения.
 * @param note Текст из запроса, уже не длиннее 200 символов
 * @returns Строка для записи и для Telegram
 */
const normalizeNote = (note: string): string => note.replace(/\s+/g, ' ').trim();

/**
 * Пишет или обновляет закрытие дня.
 * Повторный запрос не плодит вторую запись.
 * @param bounds Границы дня
 * @param note Комментарий
 * @param closedBy Id администратора
 */
const saveClosure = async (bounds: StudioDayBounds, note: string, closedBy: string): Promise<void> => {
    const existing = await ClosedDay.findOne(dayFilter(bounds));
    if (existing) {
        existing.note = note;
        existing.closedBy = closedBy;
        existing.date = bounds.start;
        await existing.save();
        return;
    }
    try {
        await ClosedDay.create({
            date: bounds.start,
            note,
            closedBy,
        });
    } catch (err) {
        if (!isDuplicateKey(err)) {
            throw err;
        }
        await ClosedDay.updateOne(
            { date: bounds.start },
            { $set: { note, closedBy } },
        );
    }
};

/**
 * Шлёт одно сообщение каждому записавшемуся, у кого есть telegram_id.
 * Человек без брони на этот день и человек без Telegram не получают сообщение.
 * Сбой одного чата не отменяет закрытие дня.
 * @param userIds Id с брони на день
 * @param text Текст сообщения
 * @param notifyUser Отправка по telegram_id
 * @returns Сколько отправок прошло
 */
const notifyBookedMembers = async (
    userIds: string[],
    text: string,
    notifyUser: (telegramId: number, message: string) => Promise<unknown> | unknown,
): Promise<number> => {
    if (userIds.length === 0) {
        return 0;
    }
    const users = await User.find({ _id: { $in: userIds } }).select('telegram_id');
    const results = await Promise.all(users.map(async (user) => {
        if (!user.telegram_id) {
            return false;
        }
        try {
            await notifyUser(user.telegram_id, text);
            return true;
        } catch (err) {
            const detail = err instanceof Error ? err.message : err;
            console.error(`Failed to notify ${user.telegram_id} about a closed day:`, detail);
            return false;
        }
    }));
    return results.filter(Boolean).length;
};

/**
 * Закрывает день целиком. Уже стоящие брони не трогает и не отменяет.
 * Telegram уходит только если `notify` строго true.
 * @param input Тело запроса, админ и отправка в Telegram
 * @returns HTTP-статус и тело
 */
export const closeStudioDay = async (input: {
    dbUser: UserDocument;
    body: unknown;
    notifyUser?: (telegramId: number, message: string) => Promise<unknown> | unknown;
    broadcastUpdate?: (event: string, payload: object) => void;
}): Promise<ClosedDayHttpResult> => {
    const parsed = CloseStudioDayRequestSchema.safeParse(input.body);
    if (!parsed.success) {
        return { status: 400, body: { error: 'Invalid closed day payload.' } };
    }
    const bounds = parseStudioDay(parsed.data.date);
    if (!bounds) {
        return { status: 400, body: { error: 'Invalid date format. Please use DD/MM/YYYY.' } };
    }

    const note = normalizeNote(parsed.data.note ?? '');
    const notify = parsed.data.notify === true;
    await saveClosure(bounds, note, String(input.dbUser._id));

    const rehearsal = await Rehearsal.findOne(dayFilter(bounds)).lean();
    const userIds = collectBookedUserIds(rehearsal?.hours);
    const notified = notify
        ? await notifyBookedMembers(
            userIds,
            formatClosureNotice(parsed.data.date, note),
            input.notifyUser ?? (async () => {}),
        )
        : 0;

    input.broadcastUpdate?.('studio_day', {
        date: parsed.data.date,
        closed: true,
        note,
    });

    return {
        status: 200,
        body: {
            closed: true,
            date: parsed.data.date,
            note,
            affectedUsers: userIds.length,
            notified,
        },
    };
};

/**
 * Снова открывает день. Сообщения в Telegram не отправляет.
 * Повторный вызов для уже открытого дня тоже успешен.
 * @param input Дата и публикация в WebSocket
 * @returns HTTP-статус и тело
 */
export const reopenStudioDay = async (input: {
    body: unknown;
    broadcastUpdate?: (event: string, payload: object) => void;
}): Promise<ClosedDayHttpResult> => {
    const parsed = ReopenStudioDayRequestSchema.safeParse(input.body);
    if (!parsed.success) {
        return { status: 400, body: { error: 'Invalid closed day payload.' } };
    }
    const bounds = parseStudioDay(parsed.data.date);
    if (!bounds) {
        return { status: 400, body: { error: 'Invalid date format. Please use DD/MM/YYYY.' } };
    }

    await ClosedDay.deleteMany(dayFilter(bounds));
    input.broadcastUpdate?.('studio_day', {
        date: parsed.data.date,
        closed: false,
        note: '',
    });

    return {
        status: 200,
        body: {
            closed: false,
            date: parsed.data.date,
        },
    };
};
