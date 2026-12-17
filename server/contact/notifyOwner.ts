/**
 * @file Best-effort пинг владельцу о новом письме.
 * Получатели: telegram_id пользователей super_admin и, если задан, CONTACT_CHAT_ID.
 * Общий чат студии не используется. Ошибка одного чата не роняет остальные.
 */
import {
    formatNotifyError,
    sendTelegramMessage,
    DEFAULT_TIMEOUT_MS,
} from '../notifications/telegramNotify';

interface NotifyOwnerOptions {
    /** Экземпляр Telegraf. Без telegram отправка пропускается. */
    bot: any;
    /** Модель User. */
    User: { find: (query: object) => PromiseLike<Array<{ telegram_id?: number | null }>> };
    /** Таймаут одного sendMessage, мс. */
    timeoutMs?: number;
    /** Явный chat id из CONTACT_CHAT_ID. */
    chatId?: string | number | null;
}

/**
 * Текст пинга без parse_mode: письмо гостя не ломает разметку.
 * @param message Текст письма
 * @param contact Контакт для ответа, если его оставили
 * @returns Текст sendMessage
 */
export const formatContactPing = (message: string, contact?: string): string => {
    const lines = ['Новое сообщение с сайта', '', message];
    if (contact) {
        lines.push('', `Контакт: ${contact}`);
    }
    return lines.join('\n');
};

/**
 * Кладёт chat id в набор без дублей. Пустое значение пропускает.
 * @param targets Уже собранные id
 * @param id Кандидат
 */
const addChat = (targets: Map<string, string | number>, id: string | number | null | undefined): void => {
    if (id == null || id === '') {
        return;
    }
    targets.set(String(id), id);
};

/**
 * Пинг в личку. true — хотя бы одно сообщение ушло.
 * Сбой сети и пустой список получателей возвращают false и не бросают ошибку наружу.
 * @param options Бот, модель User и необязательный chat id
 * @returns Функция (текст) => дошло ли
 */
export const createNotifyOwner = ({
    bot,
    User,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    chatId = null,
}: NotifyOwnerOptions) => {
    /**
     * Шлёт текст владельцу.
     * @param text Уже собранный пинг
     * @returns true, если Telegram принял хотя бы одну отправку
     */
    return async (text: string): Promise<boolean> => {
        const targets = new Map<string, string | number>();
        addChat(targets, chatId);
        try {
            const owners = await User.find({ role: 'super_admin' });
            for (const owner of owners) {
                addChat(targets, owner.telegram_id);
            }
        } catch (err) {
            console.error('Failed to fetch super_admin for contact ping:', formatNotifyError(err));
        }

        if (!bot?.telegram || targets.size === 0) {
            return false;
        }

        const results = await Promise.allSettled(
            [...targets.values()].map(async (id) => {
                try {
                    const sent = await sendTelegramMessage(bot, id, text, undefined, timeoutMs);
                    return sent != null;
                } catch (err) {
                    console.error(
                        `Failed to send contact ping to ${id}:`,
                        formatNotifyError(err),
                    );
                    return false;
                }
            }),
        );
        return results.some((result) => result.status === 'fulfilled' && result.value === true);
    };
};
