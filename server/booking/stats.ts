/**
 * @file Сводка броней из уже сохранённых слотов.
 * Новой коллекции нет. Журнал аренды этот модуль не читает и не пишет.
 */
import mongoose from 'mongoose';
import {
    summarizeBookingMonth,
    bookingMonthUtcBounds,
    type BookingMemberName,
    type BookingMonthStats,
    type BookingStatSlot,
} from '../../shared/bookingStats';
import User from '../models/User';
import Rehearsal from '../models/Rehearsal';
import { normalizeHoursData } from './createBooking';
import { formatStudioDayLabel } from './studioDay';

/**
 * Имя для админки: имя и фамилия, иначе username.
 * @param user Поля пользователя
 * @returns Отображаемое имя
 */
const memberDisplayName = (user: {
    first_name?: string | null;
    last_name?: string | null;
    username?: string | null;
}): string => {
    const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
    return full || user.username || 'Без имени';
};

/**
 * Превращает часы документа дня в слоты сводки.
 * Старый объектный формат проходит через normalizeHoursData:
 * статус не BOOKED — это уже отмена, такой час не считается.
 * @param day Студийный день DD/MM/YYYY
 * @param hours Поле hours как в Mongo, массив или старый объект
 * @returns Слоты, которые ещё занимают день
 */
export const storedHoursToSlots = (day: string, hours: unknown): BookingStatSlot[] => {
    const normalized = normalizeHoursData(hours);
    if (!Array.isArray(normalized)) {
        return [];
    }
    const slots: BookingStatSlot[] = [];
    for (const slot of normalized) {
        if (!slot || typeof slot !== 'object') {
            continue;
        }
        const hour = 'hour' in slot && slot.hour != null ? String(slot.hour) : '';
        const userId = 'userId' in slot && slot.userId != null ? String(slot.userId) : '';
        const username = 'username' in slot && typeof slot.username === 'string' ? slot.username : '';
        const rehearsalType = 'rehearsalType' in slot && typeof slot.rehearsalType === 'string'
            ? slot.rehearsalType
            : '';
        slots.push({
            day,
            hour,
            userId,
            username,
            rehearsalType,
        });
    }
    return slots;
};

/**
 * Считает месяц по документам Rehearsal.
 * Дата документа — полночь UTC календарного числа, поэтому границы тоже UTC,
 * а не московская полночь и не локальные сутки процесса.
 * @param month YYYY-MM
 * @returns Итог. Пустой месяц — нули и пустой список
 */
export const loadBookingMonthStats = async (month: string): Promise<BookingMonthStats> => {
    const bounds = bookingMonthUtcBounds(month);
    if (!bounds) {
        throw new Error('Invalid booking month');
    }

    const docs = await Rehearsal.collection.find(
        { date: { $gte: bounds.start, $lte: bounds.end } },
        { projection: { date: 1, hours: 1 } },
    ).toArray();

    const slots: BookingStatSlot[] = [];
    for (const doc of docs) {
        const rawDate = doc.date instanceof Date ? doc.date : new Date(String(doc.date ?? ''));
        if (Number.isNaN(rawDate.getTime())) {
            continue;
        }
        slots.push(...storedHoursToSlots(formatStudioDayLabel(rawDate), doc.hours));
    }

    const objectIds = [...new Set(slots.map((slot) => slot.userId.trim()))]
        .filter((id) => mongoose.isValidObjectId(id));
    const people = objectIds.length === 0
        ? []
        : await User.find({ _id: { $in: objectIds } })
            .select({ first_name: 1, last_name: 1, username: 1 })
            .lean();

    const names = new Map<string, BookingMemberName>();
    for (const person of people) {
        names.set(String(person._id), {
            displayName: memberDisplayName(person),
            username: person.username ?? null,
        });
    }

    return summarizeBookingMonth(month, slots, names);
};
