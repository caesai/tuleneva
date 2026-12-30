/**
 * @file Календарь месяца. Дни с бронью отмечены гитарой.
 * Закрытый день — замок, даже если броней нет: пустая клетка значит свободный день.
 */
import React from "react";
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { DateCalendar } from '@mui/x-date-pickers/DateCalendar';
import { AdapterMoment } from '@mui/x-date-pickers/AdapterMoment';
import { PickersDay, type PickersDayProps } from '@mui/x-date-pickers/PickersDay';
import { Badge, Card } from "@mui/material";
import { ruRU } from "@mui/x-date-pickers/locales";
import moment, { type Moment } from '@/lib/moment';
import css from '@/components/Calendar/Calendar.module.css';

/**
 * Свойства компонента Calendar.
 */
interface CalendarProps {
    /** Текущая выбранная дата. */
    date: Moment | null;
    /** Обработчик изменения выбранной даты. */
    onDateChange: (date: Moment | null) => void;
    /** Обработчик изменения месяца. */
    onMonthChange: (date: Moment) => void;
    /** Числа месяца, где есть брони. */
    highlightedDates: number[];
    /** Числа месяца, закрытые для новых броней. Это не те же дни, что с гитарой. */
    closedDates?: number[];
}

/**
 * Компонент календаря для выбора даты.
 * Использует MUI X Date Pickers.
 * На днях с бронированиями — гитара. Закрытый день отмечен замком и не выглядит пустым.
 *
 * @component
 */
export const Calendar: React.FC<CalendarProps> = ({
    onDateChange,
    date,
    highlightedDates,
    closedDates = [],
    onMonthChange,
}) => {
    return (
        <LocalizationProvider
            dateAdapter={AdapterMoment}
            dateLibInstance={moment}
            adapterLocale="ru"
            localeText={
                ruRU.components.MuiLocalizationProvider.defaultProps.localeText
            }
        >
            <Card>
                <DateCalendar
                    // sx={{ height: 300 }}
                    onChange={onDateChange}
                    value={date}
                    slots={{ day: CalendarDay } as unknown as PickersDayProps['day']}
                    onMonthChange={onMonthChange}
                    slotProps={{
                        day: {
                            highlightedDays: highlightedDates,
                            closedDays: closedDates,
                        } as unknown as PickersDayProps,
                    }}
                />
            </Card>
        </LocalizationProvider>
    );
}

interface CalendarDayProps extends PickersDayProps {
    highlightedDays: number[];
    closedDays: number[];
}

const CalendarDay: React.FC<CalendarDayProps> = (props) => {
    const {
        highlightedDays = [],
        closedDays = [],
        day,
        outsideCurrentMonth,
        className,
        ...other
    } = props;
    const isBooked = !outsideCurrentMonth && highlightedDays.indexOf(day.date()) >= 0;
    const isClosed = !outsideCurrentMonth && closedDays.indexOf(day.date()) >= 0;
    const dayClassName = [className, isClosed ? css.closedDay : undefined].filter(Boolean).join(' ');
    return (
        <Badge
            key={day.toString()}
            className={css.day}
            overlap="circular"
            anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
            invisible={!isBooked}
            badgeContent={isBooked ? <span className={css.guitar} aria-hidden="true">🎸</span> : undefined}
            slotProps={{ badge: { className: css.marker } }}
            data-studio-booked={isBooked ? 'true' : 'false'}
            data-studio-closed={isClosed ? 'true' : 'false'}
        >
            {isClosed ? <span className={css.lock} aria-hidden="true">🔒</span> : null}
            <PickersDay
                {...other}
                outsideCurrentMonth={outsideCurrentMonth}
                day={day}
                className={dayClassName || undefined}
            />
        </Badge>
    );
}
