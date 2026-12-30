// src/components/TimeSlots/TimeSlots.tsx
import React from 'react';
import classNames from 'classnames';
import css from '@/components/TimeSlots/TimeSlots.module.css';
import type { IHour } from '@/types/timetable.types.ts';
import { SafeAvatar } from '@/components/SafeAvatar/SafeAvatar.tsx';
import { AVAILABLE_HOURS } from '../../../shared/studioHours.ts';
import { resolveScheduleSlotRules } from '@/lib/scheduleRules.ts';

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
    /** Подтверждённый участник. Сетка открывается только таким людям. */
    canManageBookings?: boolean;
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
        canManageBookings = true,
        selectedDateDdMmYyyy,
        isDayClosed,
    },
) => {
    return (
        <div className={css.timeSlotContainer}>
            {AVAILABLE_HOURS.map(hour => {
                const slot = resolveScheduleSlotRules({
                    hour,
                    bookedHours,
                    currentUserId,
                    isAdmin,
                    canManageBookings,
                    selectedDateDdMmYyyy,
                    isDayClosed,
                });
                const isSelectedForBooking = selectedHours.includes(hour);
                const isSelectedForCancellation = hoursToCancel.includes(hour);
                const slotState = slot.isBooked ? 'занят' : (isDayClosed ? 'день закрыт' : 'свободен');

                return (
                    <button
                        key={hour}
                        className={classNames(
                            css.timeSlot,
                            {
                                [css.booked]: slot.isBooked,
                                [css.dayClosed]: isDayClosed && !slot.isBooked,
                                [css.selected]: isSelectedForBooking && !slot.isBooked,
                                [css.cancelRehearsal]: isSelectedForCancellation && slot.rehearsalType === 'rehearsal',
                                [css.cancelRecording]: isSelectedForCancellation && slot.rehearsalType === 'recording',
                                [css.cancelShooting]: isSelectedForCancellation && slot.rehearsalType === 'shooting',
                                [css.myBooking]: slot.isBookedByCurrentUser && !isSelectedForCancellation,
                            },
                        )}
                        onClick={() => {
                            if (slot.isClickable) {
                                onHourClick(hour);
                            }
                        }}
                        disabled={slot.isDisabled}
                        aria-pressed={isSelectedForBooking || isSelectedForCancellation}
                        aria-label={`Слот ${hour}, ${slotState}`}
                    >
                        {slot.isBooked ? (
                            <SafeAvatar
                                src={slot.booking?.userPhotoUrl}
                                fallback={getAvatarFallback(slot.booking?.username)}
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
