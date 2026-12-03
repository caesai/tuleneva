/**
 * @file Календарный день студии.
 * Строка DD/MM/YYYY — дата в Europe/Moscow, не «сегодня» по часам VPS (Etc/UTC).
 * В Mongo лежит полночь UTC того же календарного числа: московская полночь
 * была бы 21:00 предыдущих суток UTC и съезжала бы на соседний день.
 */
import moment from 'moment';

/** Границы календарного дня студии, записанные как UTC-сутки этой даты. */
export interface StudioDayBounds {
    start: Date;
    end: Date;
}

/**
 * Строго разбирает DD/MM/YYYY в интервал UTC-суток.
 * Дата вроде 32/01/2030 не переносится на соседний день.
 * @param date Строка даты
 * @returns Начало и конец дня либо null
 */
export const parseStudioDay = (date: unknown): StudioDayBounds | null => {
    if (typeof date !== 'string' || date.length === 0) {
        return null;
    }
    const parsed = moment.utc(date, 'DD/MM/YYYY', true);
    if (!parsed.isValid()) {
        return null;
    }
    const start = parsed.clone().startOf('day');
    return {
        start: start.toDate(),
        end: start.clone().endOf('day').toDate(),
    };
};

/**
 * Условие поиска документа дня: любая метка внутри UTC-суток этой даты.
 * @param bounds Границы дня
 * @returns Фильтр MongoDB
 */
export const dayFilter = (bounds: StudioDayBounds) => ({
    date: { $gte: bounds.start, $lte: bounds.end },
});

/**
 * Подпись дня DD/MM/YYYY по метке, которую записали как полночь UTC.
 * @param date Метка из Mongo
 * @returns Строка DD/MM/YYYY
 */
export const formatStudioDayLabel = (date: Date): string => (
    moment.utc(date).format('DD/MM/YYYY')
);
