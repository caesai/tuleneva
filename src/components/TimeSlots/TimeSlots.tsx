// src/components/TimeSlots/TimeSlots.tsx
import React from 'react';
import classNames from 'classnames';
import css from '@/components/TimeSlots/TimeSlots.module.css';
import type { IHour } from '@/types/timetable.types.ts';
import { SafeAvatar } from '@/components/SafeAvatar/SafeAvatar.tsx';
import { AVAILABLE_HOURS, isSlotInPast } from '../../../shared/studioHours.ts';

/**
 * Свойства компонента TimeSlots.
 */
interface TimeSlotsProps {
    /** Список всех забронированных часов на выбранную дату */
    bookedHours: IHour[];
    /** Список часов, выбранных пользователем для нового бронирования */
    selectedHours: string[];
    /** Список часов, выбранных пользователем для отмены существующего бронирования */
    hoursToCancel: string[];
    /** Функция обратного вызова при клике на временной слот */
    onHourClick: (hour: string) => void;
    /** ID текущего авторизованного пользователя */
    currentUserId: string;
    /** admin или super_admin: может снимать чужие и прошедшие брони */
    isAdmin: boolean;
    /** Флаг, указывающий, является ли выбранная дата прошедшей (участник не взаимодействует) */
    isSelectedDayBeforeToday: boolean;
    /** Выбранная дата DD/MM/YYYY (для проверки прошедших слотов по Москве) */
    selectedDateDdMmYyyy: string;
    /** День закрыт: свободный слот нельзя занять, уже стоящая бронь остаётся. */
    isDayClosed: boolean;
}

const getAvatarFallback = (username?: string): string => {
    return username?.trim().charAt(0).toUpperCase() || '?';
};

/**
 * Компонент TimeSlots
 *
 * Отображает сетку временных слотов для выбранного дня.
 * Позволяет пользователям выбирать свободные слоты для бронирования
 * или выбирать свои существующие бронирования для отмены.
 *
 * Особенности:
 * - Отображает занятые слоты специальным стилем.
 * - Подсвечивает собственные бронирования пользователя.
 * - Блокирует взаимодействие с чужими бронированиями (если не админ) и прошедшими датами.
 * - Админ может выбрать уже занятый прошедший слот, чтобы его отменить.
 *   Свободный прошедший слот по-прежнему нельзя забронировать.
 *
 * @param props - Свойства компонента.
 */
export const TimeSlots: React.FC<TimeSlotsProps> = (
    {
        bookedHours,
        selectedHours,
        hoursToCancel,
        onHourClick,
        currentUserId,
        isAdmin,
        isSelectedDayBeforeToday,
        selectedDateDdMmYyyy,
        isDayClosed,
    },
) => {
    /**
     * Проверяет, прошло ли уже время слота по Москве.
     * @param slotHour - Время слота в формате "HH:00"
     * @returns true, если слот уже начался или прошёл
     */
    const isSlotTimePassed = (slotHour: string): boolean =>
        isSlotInPast(selectedDateDdMmYyyy, slotHour);

    return (
        <div className={css.timeSlotContainer}>
            {AVAILABLE_HOURS.map(hour => {
                // Поиск бронирования для текущего часа
                const booking = bookedHours.find(b => b.hour === hour);
                const isBooked = !!booking;
                const isMyBooking = String(booking?.userId) === String(currentUserId);

                // Определение, может ли пользователь отменить этот слот (свой или если админ)
                // Приводим ID к строке для корректного сравнения (так как с бэка может прийти в разном формате)
                const canCancel = isBooked && (isAdmin || String(booking?.userId) === String(currentUserId));

                // Состояния выбора
                const isSelectedForBooking = selectedHours.includes(hour);
                const isSelectedForCancellation = hoursToCancel.includes(hour);
                const rehearsalType = booking?.rehearsalType ?? 'rehearsal';

                const slotIsPast = isSlotTimePassed(hour);
                // Админ снимает уже стоящую бронь и после начала слота. Пустой прошедший час закрыт всем.
                const canAdminCancelPastSlot = isAdmin && canCancel;
                // Слот недоступен, если:
                // 1. Занят кем-то другим и пользователь не админ, ИЛИ
                // 2. Время слота уже прошло, и это не отмена админом занятого часа
                const isDisabledForBooking = (isDayClosed && !isBooked)
                    || (isBooked && !canCancel)
                    || (slotIsPast && !canAdminCancelPastSlot);
                const slotState = isBooked ? 'занят' : (isDayClosed ? 'день закрыт' : 'свободен');

                return (
                    <button
                        key={hour}
                        className={classNames(
                            css.timeSlot,
                            {
                                [css.booked]: isBooked,
                                [css.dayClosed]: isDayClosed && !isBooked,
                                [css.selected]: isSelectedForBooking && !isBooked,
                                [css.cancelRehearsal]: isSelectedForCancellation && rehearsalType === 'rehearsal',
                                [css.cancelRecording]: isSelectedForCancellation && rehearsalType === 'recording',
                                [css.cancelShooting]: isSelectedForCancellation && rehearsalType === 'shooting',
                                [css.myBooking]: isMyBooking && !isSelectedForCancellation,
                            },
                        )}
                        onClick={() => {
                            // Свободный час закрытого дня не выбирается. Свою бронь снять можно.
                            if (isDayClosed && !isBooked) {
                                return;
                            }
                            const canSelectPastBooked = canAdminCancelPastSlot;
                            if (
                                (canCancel || !isBooked)
                                && (!slotIsPast || canSelectPastBooked)
                                && (!isSelectedDayBeforeToday || canSelectPastBooked)
                            ) {
                                onHourClick(hour);
                            }
                        }}
                        disabled={isDisabledForBooking}
                        aria-pressed={isSelectedForBooking || isSelectedForCancellation}
                        aria-label={`Слот ${hour}, ${slotState}`}
                    >
                        {isBooked ? (
                            <SafeAvatar
                                src={booking?.userPhotoUrl}
                                fallback={getAvatarFallback(booking?.username)}
                                timeoutMs={1200}
                                sx={{ width: 24, height: 24, fontSize: 12 }}
                            />
                        ) : hour}
                    </button>
                );
            })}
        </div>
    );
};
