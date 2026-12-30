import React from 'react';
import { Tab } from '@mui/material';
import { TabList, TabContext, TabPanel } from '@mui/lab';
import { TimeSlots } from '@/components/TimeSlots/TimeSlots.tsx';
import { Schedule } from '@/components/Schedule/Schedule';
import type { IHour } from '@/types/timetable.types.ts';
import type { Moment } from '@/lib/moment';
import css from '@/components/TimeTableDayTabs/TimeTableDayTabs.module.css';

/**
 * Свойства панели вкладок «расписание дня / бронирование» (MUI Lab).
 */
export interface ITimeTableDayTabsProps {
    activeTab: string;
    hasBookedHours: boolean;
    /** Сетка часов доступна: бронь на сегодня/будущее или отмена админом на прошедшем дне с бронями. */
    canManageSelectedDate: boolean;
    selectedDate: Moment | null;
    bookedHours: IHour[];
    selectedHours: string[];
    hoursToCancel: string[];
    readonlyMessage: string | null;
    canViewUserDetails: boolean;
    currentUserId: string;
    isAdmin: boolean;
    /** Подтверждённый участник: сетка часов открывается только таким людям. */
    canManageBookings: boolean;
    /** День закрыт: свободные слоты не бронируются. */
    isDayClosed: boolean;
    /** Дата выбранного дня DD/MM/YYYY */
    selectedDateDdMmYyyy: string;
    onScheduleModeChange: (_event: React.SyntheticEvent, value: string) => void;
    onHourClick: (hour: string) => void;
}

/**
 * Вкладки дня и слоты бронирования (MUI Lab + TimeSlots) — отдельный async-чанк.
 */
export const TimeTableDayTabs: React.FC<ITimeTableDayTabsProps> = ({
    activeTab,
    hasBookedHours,
    canManageSelectedDate,
    selectedDate,
    bookedHours,
    selectedHours,
    hoursToCancel,
    readonlyMessage,
    canViewUserDetails,
    currentUserId,
    isAdmin,
    canManageBookings,
    isDayClosed,
    selectedDateDdMmYyyy,
    onScheduleModeChange,
    onHourClick,
}) => (
    <TabContext value={activeTab}>
        {hasBookedHours && canManageSelectedDate && (
            <TabList onChange={onScheduleModeChange} variant="fullWidth">
                <Tab label={selectedDate?.format('DD.MM.YYYY')} value="schedule" />
                <Tab label="Бронирование" value="booking" />
            </TabList>
        )}

        <div className={css.tabWrapper}>
            <TabPanel value="schedule" className={css.panel}>
                {hasBookedHours ? (
                    <Schedule
                        bookedHours={bookedHours}
                        canViewUserDetails={canViewUserDetails}
                    />
                ) : (
                    <div className={css.noRehearsals}>{readonlyMessage}</div>
                )}
            </TabPanel>
            {canManageSelectedDate && (
                <TabPanel value="booking" className={css.panel}>
                    <TimeSlots
                        bookedHours={bookedHours}
                        selectedHours={selectedHours}
                        hoursToCancel={hoursToCancel}
                        onHourClick={onHourClick}
                        currentUserId={currentUserId}
                        isAdmin={isAdmin}
                        canManageBookings={canManageBookings}
                        isDayClosed={isDayClosed}
                        selectedDateDdMmYyyy={selectedDateDdMmYyyy}
                    />
                </TabPanel>
            )}
        </div>
    </TabContext>
);
