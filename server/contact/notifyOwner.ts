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

/** Куда ушло уведомление: по этим id super_admin отвечает свайпом. */
export interface OwnerNotifyReceipt {
    chatId: number;
    messageId: number;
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
 * Пинг, что гость открыл бота по ссылке из формы.
 * @param message Исходный текст письма
 * @param visitorLabel Имя или username гостя, если Telegram их отдал
 * @returns Текст sendMessage
 */
export const formatContactLinkedPing = (message: string, visitorLabel?: string | null): string => {
    const lines = ['Telegram подключён к сообщению с сайта'];
    if (visitorLabel) {
        lines.push('', `Гость: ${visitorLabel}`);
    }
    lines.push('', message, '', 'Ответьте на это сообщение, чтобы написать гостю.');
    return lines.join('\n');
};

/**
 * Пинг о продолжении переписки.
 * @param text Текст гостя
 * @returns Текст sendMessage
 */
export const formatContactFollowUpPing = (text: string): string => (
    ['Новое сообщение в переписке с сайта', '', text, '', 'Ответьте на это сообщение, чтобы написать гостю.'].join('\n')
);

/**
 * Подпись гостя для админки и пинга.
 * @param username username без обязательного @
 * @param firstName Имя из Telegram
 * @returns Строка или null
 */
export const formatVisitorTelegramLabel = (
    username?: string | null,
    firstName?: string | null,
): string | null => {
    const name = firstName?.trim() || '';
    const handle = username?.trim().replace(/^@/, '') || '';
    if (name && handle) {
        return `${name} (@${handle})`;
    }
    if (handle) {
        return `@${handle}`;
    }
    if (name) {
        return name;
    }
    return null;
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
 * Читает message_id из ответа Telegram.
 * @param sent Результат sendMessage
 * @returns Число или null
 */
const readMessageId = (sent: unknown): number | null => {
    if (!sent || typeof sent !== 'object' || !('message_id' in sent)) {
        return null;
    }
    const messageId = (sent as { message_id?: unknown }).message_id;
    return typeof messageId === 'number' && Number.isFinite(messageId) ? messageId : null;
};

/**
 * Числовой chat id для записи уведомления.
 * @param id Id получателя
 * @returns Число или null
 */
const asChatId = (id: string | number): number | null => {
    const value = typeof id === 'number' ? id : Number(id);
    return Number.isFinite(value) ? value : null;
};

/** Итог рассылки владельцу: факт доставки и id сообщений для ответа свайпом. */
export interface OwnerNotifyResult {
    delivered: boolean;
    receipts: OwnerNotifyReceipt[];
}

/**
 * Собирает получателей и шлёт текст. Квитанция пишется только если есть message_id.
 * @param options Бот, модель User и необязательный chat id
 * @returns Функция (текст) => доставка и квитанции
 */
export const createNotifyOwnerReceipts = ({
    bot,
    User,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    chatId = null,
}: NotifyOwnerOptions) => {
    /**
     * Шлёт текст владельцу.
     * @param text Уже собранный пинг
     * @returns Доставлено ли хотя бы в один чат и id сообщений
     */
    return async (text: string): Promise<OwnerNotifyResult> => {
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
            return { delivered: false, receipts: [] };
        }

        const receipts: OwnerNotifyReceipt[] = [];
        let delivered = false;
        await Promise.allSettled(
            [...targets.values()].map(async (id) => {
                try {
                    const sent = await sendTelegramMessage(bot, id, text, undefined, timeoutMs);
                    if (sent == null) {
                        return;
                    }
                    delivered = true;
                    const messageId = readMessageId(sent);
                    const numericChatId = asChatId(id);
                    if (messageId != null && numericChatId != null) {
                        receipts.push({ chatId: numericChatId, messageId });
                    }
                } catch (err) {
                    console.error(
                        `Failed to send contact ping to ${id}:`,
                        formatNotifyError(err),
                    );
                }
            }),
        );
        return { delivered, receipts };
    };
};

/**
 * Пинг в личку. true — хотя бы одно сообщение ушло.
 * Сбой сети и пустой список получателей возвращают false и не бросают ошибку наружу.
 * @param options Бот, модель User и необязательный chat id
 * @returns Функция (текст) => дошло ли
 */
export const createNotifyOwner = (options: NotifyOwnerOptions) => {
    const sendReceipts = createNotifyOwnerReceipts(options);
    /**
     * Шлёт текст владельцу.
     * @param text Уже собранный пинг
     * @returns true, если Telegram принял хотя бы одну отправку
     */
    return async (text: string): Promise<boolean> => {
        const result = await sendReceipts(text);
        return result.delivered;
    };
};
