/**
 * @file Когда в шапке расписания есть замок закрытия дня.
 */

/**
 * Замок виден только admin и super_admin, и только если выбранный день
 * можно закрыть или снова открыть.
 * Прошлый открытый день закрывать нельзя. Прошлый закрытый день открыть можно.
 * Пока ответ по дню не пришёл, замок скрыт: иначе на закрытый день
 * на мгновение предлагается закрытие.
 * @param isAdmin admin или super_admin с живой сессией
 * @param isClosed День уже закрыт
 * @param isPast День раньше сегодняшнего по календарю Москвы
 * @param isDayKnown Слоты выбранного дня уже загружены
 * @returns true, если кнопку замка нужно показать
 */
export const canShowScheduleDayLock = (
    isAdmin: boolean,
    isClosed: boolean,
    isPast: boolean,
    isDayKnown: boolean,
): boolean => isAdmin && isDayKnown && (isClosed || !isPast);
