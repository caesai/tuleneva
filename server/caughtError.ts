/**
 * @file Текст пойманного значения. `catch` держит `unknown`, ответы и логи не меняются.
 */

/**
 * Строковое поле `message`, если оно есть.
 * Число и прочие типы не подставляются в JSON: у `Error` текст всегда строка.
 * @param err Значение из catch
 * @returns Текст или undefined, если поля нет
 */
export const caughtMessage = (err: unknown): string | undefined => {
    if (typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string') {
        return err.message;
    }
    return undefined;
};

/**
 * Значение для лога: непустой message, иначе сама ошибка.
 * Совпадает с прежним `err?.message || err`.
 * @param err Значение из catch
 * @returns Строка message или исходное значение
 */
export const caughtLog = (err: unknown): unknown => caughtMessage(err) || err;
