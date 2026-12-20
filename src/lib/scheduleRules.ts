/**
 * @file Правила дня и слота расписания.
 * Один источник для страницы и сетки часов: бронь, отмена, вкладка и клик по слоту.
 */
import type { IHour, TRehearsalType } from '@/types/timetable.types.ts';
import { isSlotInPast, isStudioDayBeforeToday } from '../../shared/studioHours.ts';

/** Режим нижней панели: бронь, отмена или скрыта. */
export type TScheduleBookingMode = 'book' | 'cancel' | null;

/** Вкладка колонки дня. */
export type TScheduleDayTab = 'booking' | 'schedule';

/** Что делает клик по слоту, если он разрешён. */
export type TScheduleSlotAction = 'book' | 'cancel' | 'none';

/**
 * Вход правил выбранного дня.
 */
export interface IScheduleDayRulesInput {
    /** Подтверждённый участник (не гость и не аноним) */
    canManageBookings: boolean;
    /** admin или super_admin */
    isAdmin: boolean;
    /** Дата дня DD/MM/YYYY */
    selectedDateDdMmYyyy: string;
    /** На дне есть хотя бы одна бронь */
    hasBookedHours: boolean;
    /** День закрыт для новых броней */
    dayClosed: boolean;
    /** Часы, выбранные для новой брони */
    selectedHours: readonly string[];
    /** Часы, выбранные для отмены */
    hoursToCancel: readonly string[];
    /** Пользователь открыл вкладку расписания, а не сетку */
    isScheduleMode: boolean;
    /** Опорный момент; по умолчанию текущее время */
    now?: Date;
}

/**
 * Права и режим выбранного дня.
 */
export interface IScheduleDayRules {
    /** Календарный день уже прошёл в Москве */
    isSelectedDayBeforeToday: boolean;
    /** Можно создавать бронь на этот день */
    canBookSelectedDate: boolean;
    /** Можно отмечать слоты к отмене */
    canCancelSelectedDate: boolean;
    /** Сетка часов доступна: бронь сегодня/позже или отмена админом на прошедшем дне с бронями */
    canManageSelectedDate: boolean;
    /** Есть выбранные часы и бронь на этот день разрешена */
    isBookingEnabled: boolean;
    /** Есть часы к отмене и отмена на этот день разрешена */
    isBookingCancelling: boolean;
    /** Режим нижней панели */
    bookingMode: TScheduleBookingMode;
    /** Активная вкладка колонки дня */
    activeTab: TScheduleDayTab;
}

/**
 * Вход правил одного часа.
 */
export interface IScheduleSlotRulesInput {
    /** Час слота, например "14:00" */
    hour: string;
    /** Брони выбранного дня */
    bookedHours: readonly IHour[];
    /** ID текущего пользователя; пустая строка, если сессии нет */
    currentUserId: string;
    /** admin или super_admin */
    isAdmin: boolean;
    /**
     * Подтверждённый участник.
     * Сетка часов открывается только таким людям, поэтому по умолчанию true.
     */
    canManageBookings?: boolean;
    /** Дата дня DD/MM/YYYY */
    selectedDateDdMmYyyy: string;
    /** День закрыт: свободный слот нельзя занять */
    isDayClosed: boolean;
    /** Опорный момент; по умолчанию текущее время */
    now?: Date;
}

/**
 * Состояние одного часа для сетки и обработчика клика.
 */
export interface IScheduleSlotRules {
    /** Бронь этого часа, если слот занят */
    booking: IHour | undefined;
    /** Слот занят */
    isBooked: boolean;
    /** Бронь принадлежит текущему пользователю */
    isBookedByCurrentUser: boolean;
    /** Слот уже начался или день в прошлом */
    isPast: boolean;
    /** Пользователь может отметить слот к отмене по владельцу брони */
    canCancel: boolean;
    /** Свободный слот можно выбрать для новой брони */
    canBook: boolean;
    /** Кнопка слота недоступна */
    isDisabled: boolean;
    /** Клик должен менять выбор брони или отмены */
    isClickable: boolean;
    /** Действие клика: бронь, отмена или ничего */
    action: TScheduleSlotAction;
    /** Тип занятого слота; для свободного — rehearsal */
    rehearsalType: TRehearsalType;
}

/**
 * Считает права дня, режим панели и активную вкладку.
 * Бронь только сегодня и позже. Админ на прошедшем дне с бронями открывает сетку, чтобы снять слот.
 *
 * @param input Права пользователя, дата, закрытие дня и текущий выбор часов
 * @returns Флаги дня, режим брони/отмены и вкладка
 */
export const resolveScheduleDayRules = (input: IScheduleDayRulesInput): IScheduleDayRules => {
    const now = input.now ?? new Date();
    const isSelectedDayBeforeToday = isStudioDayBeforeToday(input.selectedDateDdMmYyyy, now);
    const canBookSelectedDate = input.canManageBookings && !isSelectedDayBeforeToday;
    const canCancelSelectedDate = input.canManageBookings
        && (!isSelectedDayBeforeToday || input.isAdmin);
    const canManageSelectedDate = canBookSelectedDate
        || (canCancelSelectedDate && isSelectedDayBeforeToday && input.hasBookedHours);
    const isBookingEnabled = input.selectedHours.length > 0 && canBookSelectedDate && !input.dayClosed;
    const isBookingCancelling = input.hoursToCancel.length > 0 && canCancelSelectedDate;
    const bookingMode: TScheduleBookingMode = isBookingEnabled
        ? 'book'
        : isBookingCancelling
            ? 'cancel'
            : null;
    const activeTab: TScheduleDayTab = canManageSelectedDate && !input.isScheduleMode
        ? 'booking'
        : 'schedule';

    return {
        isSelectedDayBeforeToday,
        canBookSelectedDate,
        canCancelSelectedDate,
        canManageSelectedDate,
        isBookingEnabled,
        isBookingCancelling,
        bookingMode,
        activeTab,
    };
};

/**
 * Бронь принадлежит текущему пользователю.
 * Пустой currentUserId не считается владельцем: иначе слот без userId выглядел бы своим.
 *
 * @param booking Бронь часа
 * @param currentUserId ID текущего пользователя
 * @returns true, если это своя бронь
 */
const isOwnBooking = (booking: IHour | undefined, currentUserId: string): boolean => (
    currentUserId !== '' && String(booking?.userId) === String(currentUserId)
);

/**
 * Считает, занят ли слот, можно ли его выбрать и что сделает клик.
 * Свободный прошедший час закрыт всем. Прошедшую бронь снимает только админ.
 *
 * @param input Час, брони дня, роль и дата
 * @returns Состояние слота для кнопки и обработчика клика
 */
export const resolveScheduleSlotRules = (input: IScheduleSlotRulesInput): IScheduleSlotRules => {
    const now = input.now ?? new Date();
    const canManageBookings = input.canManageBookings ?? true;
    const booking = input.bookedHours.find((item) => item.hour === input.hour);
    const isBooked = Boolean(booking);
    const isBookedByCurrentUser = isOwnBooking(booking, input.currentUserId);
    const isPast = isSlotInPast(input.selectedDateDdMmYyyy, input.hour, now);
    const canCancel = isBooked && (input.isAdmin || isBookedByCurrentUser);
    // Админ снимает уже стоящую бронь и после начала слота. Пустой прошедший час закрыт всем.
    const canAdminCancelPastSlot = input.isAdmin && canCancel;
    const canBook = canManageBookings && !isBooked && !input.isDayClosed && !isPast;
    const isDisabled = (input.isDayClosed && !isBooked)
        || (isBooked && !canCancel)
        || (isPast && !canAdminCancelPastSlot);
    const isClickable = canManageBookings && (
        canBook
        || (canCancel && (!isPast || canAdminCancelPastSlot))
    );
    const action: TScheduleSlotAction = !isClickable
        ? 'none'
        : isBooked
            ? 'cancel'
            : 'book';

    return {
        booking,
        isBooked,
        isBookedByCurrentUser,
        isPast,
        canCancel,
        canBook,
        isDisabled,
        isClickable,
        action,
        rehearsalType: booking?.rehearsalType ?? 'rehearsal',
    };
};
