/**
 * @file Тексты тостов закрытия и открытия дня.
 * Без `notify` сообщение в Telegram не обещается.
 */

/** Счётчики из ответа POST /api/closed-days. */
export interface ClosedDayResultCounts {
    notified?: number;
    affectedUsers?: number;
}

/**
 * Тост после закрытия дня.
 * @param notify Админ явно подтвердил отправку
 * @param body Сколько людей записано и скольким ушло сообщение
 * @returns Текст тоста
 */
export const closeSuccessMessage = (notify: boolean, body: ClosedDayResultCounts): string => {
    if (!notify) {
        return 'День закрыт. Сообщения не отправлялись.';
    }
    const notified = body.notified ?? 0;
    if (notified > 0) {
        return `День закрыт. Сообщение отправлено: ${notified}.`;
    }
    if ((body.affectedUsers ?? 0) > 0) {
        return 'День закрыт. Сообщение не ушло: у записавшихся нет Telegram.';
    }
    return 'День закрыт. Записавшихся нет, сообщения не отправлялись.';
};

/**
 * Тост после открытия дня. Открытие само по себе никого не пишет.
 * @returns Текст тоста
 */
export const reopenSuccessMessage = (): string => 'День открыт для брони. Сообщения не отправлялись.';

/**
 * Тост, если закрыть или открыть день не удалось.
 * @param status HTTP-статус
 * @returns Текст тоста
 */
export const closedDayFailureMessage = (status: number): string => {
    if (status === 403) {
        return 'Закрывать и открывать дни может только администратор.';
    }
    if (status === 400) {
        return 'Проверьте дату и комментарий.';
    }
    return 'Не удалось изменить день.';
};
