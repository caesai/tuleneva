/**
 * Фабрика Telegraf-бота: команды расписания и регистрация webhook/polling.
 */

import { Telegraf, Markup as TelegrafMarkup, type Context } from 'telegraf';
const Markup = TelegrafMarkup as any;
import moment from 'moment';
import type { Types } from 'mongoose';
import User from '../models/User';
import Rehearsal from '../models/Rehearsal';
import { isAdminLike } from '../auth/roleHelpers';
import { loadNormalizedDayHours, normalizeHoursData } from '../booking/createBooking';
import { loadClosedDay } from '../booking/closedDays';
import {
    formatDayBookings,
    formatFreeSlots,
    formatMyBookings,
    moscowTodayTomorrow,
} from './scheduleMessages';
import { caughtLog } from '../caughtError';
import {
    attachContactTextHandler,
    handleContactStart,
    type ContactBotDeps,
} from '../contact/contactBot';

/**
 * Слоты дня для команд бота.
 * В общий чат formatDayBookings отдаёт только интервалы, без имени и коллектива.
 * @param {string} dateDdMmYyyy - DD/MM/YYYY
 * @returns {Promise<Array<object>>}
 */
const loadHoursForDate = async (dateDdMmYyyy: string) => {
    const day = await loadNormalizedDayHours(dateDdMmYyyy);
    return day.valid ? day.hours : [];
};

/**
 * Текст занятости дня для /today и /tomorrow.
 * Закрытие читается отдельно от броней: пустой закрытый день не «свободен».
 * @param dateDdMmYyyy Дата DD/MM/YYYY
 * @param title Заголовок («Сегодня», «Завтра»)
 * @returns Текст для чата
 */
const buildDayMessage = async (dateDdMmYyyy: string, title: string): Promise<string> => {
    const hours = await loadHoursForDate(dateDdMmYyyy);
    const closure = await loadClosedDay(dateDdMmYyyy);
    return formatDayBookings(dateDdMmYyyy, hours, title, closure);
};

/**
 * Текст /free. В закрытый день часы не перечисляются как свободные.
 * @param dateDdMmYyyy Дата DD/MM/YYYY
 * @returns Текст для чата
 */
const buildFreeMessage = async (dateDdMmYyyy: string): Promise<string> => {
    const hours = await loadHoursForDate(dateDdMmYyyy);
    const closure = await loadClosedDay(dateDdMmYyyy);
    return formatFreeSlots(dateDdMmYyyy, hours, closure);
};

/** Сколько ближайших дней пользователя отдаёт /my. */
const MY_BOOKINGS_DAY_LIMIT = 40;

/**
 * Дни с бронями пользователя начиная с `from`.
 * Слоты нормализуются так же, как day-read `/today`, без повторного запроса дня.
 * Лимит считается по дням этого пользователя, а не по любым дням студии.
 * @param {string} userId
 * @param {Date} from - Начало «сегодня» (UTC)
 * @param {number} [limit]
 * @returns {Promise<Array<{ date: string, hours: Array<object> }>>}
 */
const loadMyRehearsals = async (
    userId: Types.ObjectId | string,
    from: Date,
    limit = MY_BOOKINGS_DAY_LIMIT,
) => {
    const docs = await Rehearsal.find({
        date: { $gte: from },
    }).sort({ date: 1 });
    const uid = String(userId);
    const rehearsals: Array<{ date: string; hours: ReturnType<typeof normalizeHoursData> }> = [];
    for (const doc of docs) {
        const hours = normalizeHoursData(doc.hours);
        const mine = hours.some((slot) => slot && String(slot.userId) === uid);
        if (!mine) continue;
        rehearsals.push({
            date: moment.utc(doc.date).format('DD/MM/YYYY'),
            hours,
        });
        if (rehearsals.length >= limit) break;
    }
    return rehearsals;
};

/**
 * Дата начала «сегодня» по Москве → Date для запросов будущих броней.
 * @param {string} dateDdMmYyyy
 * @returns {Date}
 */
const startOfDayUtc = (dateDdMmYyyy: string) =>
    moment.utc(dateDdMmYyyy, 'DD/MM/YYYY').startOf('day').toDate();

/**
 * Нормализует chat id из env или из Telegram (trim, кавычки, список через запятую).
 * Топики форума не меняют chat.id — у всех топиков одной группы один и тот же id.
 * @param {string|number|null|undefined} value
 * @returns {string[]}
 */
const parseStudioChatIds = (value: string | number | null | undefined) => {
    if (value == null || value === '') {
        return [];
    }
    return String(value)
        .split(/[,;\s]+/)
        .map((part) => part.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
};

/**
 * Чат, которого достаточно для проверки STUDIO_CHAT_ID.
 * Подходит и контекст Telegraf, и плоский объект из тестов.
 */
interface StudioChatContext {
    chat?: {
        id: number | string;
        type?: string;
    } | null;
}

/**
 * Разрешён ли чат для команд расписания.
 * Личка — всегда; группа/супергруппа — только если chat.id в STUDIO_CHAT_ID
 * (один id или несколько через запятую). Топик (message_thread_id) на проверку не влияет.
 * @param ctx Чат обновления
 * @param studioChatId STUDIO_CHAT_ID или null, если переменная не задана
 * @returns true, если команде можно отвечать
 */
const isAllowedChat = (ctx: StudioChatContext, studioChatId: string | null) => {
    const chat = ctx.chat;
    if (!chat) {
        return false;
    }
    if (chat.type === 'private') {
        return true;
    }
    const allowed = parseStudioChatIds(studioChatId);
    if (allowed.length === 0) {
        return false;
    }
    const current = String(chat.id);
    return allowed.includes(current);
};

/**
 * message_thread_id с сообщения или callback.
 * У части callback message поля нет (InaccessibleMessage) — тогда undefined.
 * @param value Объект сообщения или что угодно ещё
 * @returns Id топика либо undefined
 */
const messageThreadId = (value: unknown): number | undefined => {
    if (value == null || typeof value !== 'object' || !('message_thread_id' in value)) {
        return undefined;
    }
    const threadId = value.message_thread_id;
    if (threadId == null) {
        return undefined;
    }
    return threadId as number;
};

/**
 * Сообщение внутри callback_query, если оно там есть.
 * @param callbackQuery callback_query обновления
 * @returns message либо undefined
 */
const callbackMessage = (callbackQuery: unknown): unknown => {
    if (callbackQuery == null || typeof callbackQuery !== 'object' || !('message' in callbackQuery)) {
        return undefined;
    }
    return callbackQuery.message;
};

/**
 * Опции reply с привязкой к топику форума (иначе ответ уходит в General).
 * @param ctx Контекст с message или callbackQuery
 * @returns Extra для reply. Пустой объект, если топика нет
 */
const threadReplyExtra = (ctx: { message?: unknown; callbackQuery?: unknown }) => {
    const threadId = messageThreadId(ctx.message) ?? messageThreadId(callbackMessage(ctx.callbackQuery));
    if (threadId == null) {
        return {};
    }
    return { message_thread_id: threadId };
};

/**
 * Создаёт и настраивает бота (без launch / setWebhook).
 * @param {object} options
 * @param {string} options.botToken
 * @param {string} [options.apiRoot]
 * @param {string} options.webAppBaseUrl - URL мини-приложения (кнопка Web App)
 * @param {string|null} [options.studioChatId]
 * @param {ContactBotDeps} [options.contactBot] - Привязка писем с главной и переписка
 * @returns {import('telegraf').Telegraf}
 */
const createBot = ({
    botToken,
    apiRoot = 'https://api.telegram.org',
    webAppBaseUrl = 'https://tuleneva25.ru',
    studioChatId = null,
    contactBot = {},
}: {
    botToken: string;
    apiRoot?: string;
    webAppBaseUrl?: string;
    studioChatId?: string | null;
    contactBot?: ContactBotDeps;
}) => {
    // apiRoot обязан заканчиваться на `/` (см. server/index.ts) — иначе PREFIX воркера
    // выпадает из URL и sendMessage получает 404 Not Found от Worker.
    const normalizedRoot = apiRoot.endsWith('/') ? apiRoot : `${apiRoot}/`;
    const bot = new Telegraf(botToken, {
        telegram: {
            apiRoot: normalizedRoot,
            apiMode: 'bot',
        },
    });

    const appUrl = `${String(webAppBaseUrl).replace(/\/$/, '')}/app`;
    const studioIdRaw = studioChatId != null ? String(studioChatId) : '';
    const studioIds = parseStudioChatIds(studioIdRaw);

    /**
     * @param {object} ctx
     * @param {string} text
     * @param {object} [extra]
     */
    const replyHere = (ctx: Context, text: string, extra: any = {}) =>
        ctx.reply(text, { ...threadReplyExtra(ctx), ...extra });

    const denyIfNeeded = async (ctx: Context) => {
        if (isAllowedChat(ctx, studioIdRaw)) {
            return false;
        }
        if (ctx.chat?.type === 'private') {
            return false;
        }
        const configured = studioIds.length > 0 ? studioIds.join(', ') : '(не задан)';
        console.warn(
            'Bot command denied: chat.id=',
            ctx.chat?.id,
            'type=',
            ctx.chat?.type,
            'thread=',
            ctx.message?.message_thread_id,
            'STUDIO_CHAT_ID=',
            configured,
        );
        await replyHere(
            ctx,
            studioIds.length === 0
                ? 'STUDIO_CHAT_ID не задан на сервере. Админ: /chatid в этом чате → вписать id в api.env → restart.'
                : `Этот чат не в списке студии.\nchat.id сейчас: ${ctx.chat!.id}\nв env: ${configured}\nАдмин: /chatid и поправьте STUDIO_CHAT_ID.`,
        );
        return true;
    };

    bot.start(async (ctx) => {
        const payload = typeof ctx.startPayload === 'string' ? ctx.startPayload : '';
        if (await handleContactStart(ctx, payload, contactBot)) {
            return;
        }
        await replyHere(
            ctx,
            'Расписание репетиционной студии «Тюленева 25».',
            Markup.inlineKeyboard([
                [Markup.button.webApp('Расписание студии', appUrl)],
            ]),
        );
    });

    bot.help(async (ctx) => {
        if (await denyIfNeeded(ctx)) {
            return;
        }
        const lines = [
            'Команды:',
            '/today — занятость сегодня',
            '/tomorrow — занятость завтра',
            '/free — свободные слоты сегодня',
            '/help — эта справка',
        ];
        if (ctx.chat?.type === 'private') {
            lines.push('/my — ваши брони');
            lines.push('/start — открыть мини-приложение');
        }
        await replyHere(ctx, lines.join('\n'));
    });

    bot.command('today', async (ctx) => {
        if (await denyIfNeeded(ctx)) {
            return;
        }
        try {
            const { today } = moscowTodayTomorrow();
            await replyHere(ctx, await buildDayMessage(today, 'Сегодня'));
        } catch (err) {
            console.error('Bot /today failed:', caughtLog(err));
            await replyHere(ctx, 'Не удалось загрузить расписание.');
        }
    });

    bot.command('tomorrow', async (ctx) => {
        if (await denyIfNeeded(ctx)) {
            return;
        }
        try {
            const { tomorrow } = moscowTodayTomorrow();
            await replyHere(ctx, await buildDayMessage(tomorrow, 'Завтра'));
        } catch (err) {
            console.error('Bot /tomorrow failed:', caughtLog(err));
            await replyHere(ctx, 'Не удалось загрузить расписание.');
        }
    });

    bot.command('free', async (ctx) => {
        if (await denyIfNeeded(ctx)) {
            return;
        }
        try {
            const { today } = moscowTodayTomorrow();
            await replyHere(ctx, await buildFreeMessage(today));
        } catch (err) {
            console.error('Bot /free failed:', caughtLog(err));
            await replyHere(ctx, 'Не удалось загрузить расписание.');
        }
    });

    bot.command('my', async (ctx) => {
        if (ctx.chat?.type !== 'private') {
            await replyHere(ctx, 'Команда /my доступна только в личных сообщениях боту.');
            return;
        }
        const tgId = ctx.from?.id;
        if (!tgId) {
            return;
        }
        try {
            const user = await User.findOne({ telegram_id: tgId });
            if (!user) {
                await replyHere(
                    ctx,
                    'Вы ещё не зарегистрированы. Откройте мини-приложение или пройдите по инвайту.',
                );
                return;
            }
            const { today } = moscowTodayTomorrow();
            const rehearsals = await loadMyRehearsals(user._id, startOfDayUtc(today));
            await replyHere(ctx, formatMyBookings(rehearsals, String(user._id)));
        } catch (err) {
            console.error('Bot /my failed:', caughtLog(err));
            await replyHere(ctx, 'Не удалось загрузить ваши брони.');
        }
    });

    bot.command('chatid', async (ctx) => {
        const tgId = ctx.from?.id;
        if (!tgId) {
            return;
        }
        try {
            const user = await User.findOne({ telegram_id: tgId });
            if (!user || !isAdminLike(user.role)) {
                await replyHere(ctx, 'Команда только для администраторов.');
                return;
            }
            const thread = ctx.message?.message_thread_id;
            const match = isAllowedChat(ctx, studioIdRaw);
            const lines = [
                `chat.id = ${ctx.chat.id}`,
                `type = ${ctx.chat.type}${(ctx.chat as any).is_forum ? ' (форум/топики)' : ''}`,
                thread != null ? `message_thread_id = ${thread} (топик; в STUDIO_CHAT_ID его НЕ пишите)` : 'топик: нет (General или обычный чат)',
                `STUDIO_CHAT_ID на сервере: ${studioIds.length ? studioIds.join(', ') : '(не задан)'}`,
                `совпадение: ${match ? 'да' : 'нет'}`,
                '',
                'В /etc/tuleneva/api.env одна строка (id группы один для всех топиков):',
                `STUDIO_CHAT_ID=${ctx.chat.id}`,
                'затем: sudo systemctl restart tuleneva-api',
            ];
            await replyHere(ctx, lines.join('\n'));
        } catch (err) {
            console.error('Bot /chatid failed:', caughtLog(err));
            await replyHere(ctx, 'Ошибка.');
        }
    });

    attachContactTextHandler(bot, contactBot);

    return bot;
};

/**
 * Регистрирует меню команд бота (ошибки только в лог).
 * @param {import('telegraf').Telegraf} bot
 * @returns {Promise<void>}
 */
const registerBotCommands = async (bot: Telegraf) => {
    try {
        await bot.telegram.setMyCommands(
            [
                { command: 'today', description: 'Кто сегодня' },
                { command: 'tomorrow', description: 'Кто завтра' },
                { command: 'free', description: 'Свободные слоты' },
                { command: 'help', description: 'Справка' },
            ],
            { scope: { type: 'all_group_chats' } },
        );
        await bot.telegram.setMyCommands(
            [
                { command: 'start', description: 'Открыть расписание' },
                { command: 'my', description: 'Мои брони' },
                { command: 'today', description: 'Кто сегодня' },
                { command: 'tomorrow', description: 'Кто завтра' },
                { command: 'free', description: 'Свободные слоты' },
                { command: 'help', description: 'Справка' },
            ],
            { scope: { type: 'all_private_chats' } },
        );
    } catch (err) {
        console.error(
            'Telegram setMyCommands failed:',
            caughtLog(err),
        );
    }
};

/**
 * Ставит webhook или запускает long polling.
 * @param {object} options
 * @param {import('telegraf').Telegraf} options.bot
 * @param {string|null} options.webhookSecret - Если задан — webhook, иначе polling
 * @param {string} options.webAppBaseUrl
 * @param {string|null} [options.webhookUrl] - Публичный URL для Telegram (например Worker …/hook)
 * @returns {Promise<'webhook'|'polling'>}
 */
const startBotTransport = async ({
    bot,
    webhookSecret,
    webAppBaseUrl,
    webhookUrl = null,
}: {
    bot: import('telegraf').Telegraf;
    webhookSecret: string | null;
    webAppBaseUrl: string;
    webhookUrl?: string | null;
}) => {
    await registerBotCommands(bot);

    if (webhookSecret) {
        const hookUrl = (webhookUrl && String(webhookUrl).trim())
            || `${String(webAppBaseUrl).replace(/\/$/, '')}/api/telegram/webhook`;
        try {
            // drop_pending_updates: false — не теряем очередь; secret обязателен.
            await bot.telegram.callApi('setWebhook', {
                url: hookUrl,
                secret_token: webhookSecret,
                allowed_updates: ['message', 'callback_query'],
            });
            console.log(`Telegram webhook set: ${hookUrl}`);
        } catch (err) {
            console.error(
                'Telegram setWebhook failed; API stays up. Check TELEGRAM_API_ROOT / TELEGRAM_WEBHOOK_URL:',
                caughtLog(err),
            );
        }
        return 'webhook';
    }

    bot.launch().catch((err) => {
        console.error(
            'Telegram bot.launch failed; API stays up. Check TELEGRAM_API_ROOT / network to Telegram:',
            caughtLog(err),
        );
    });
    console.log('Telegram bot long polling started');
    return 'polling';
};

/**
 * Останавливает polling-бота без падения процесса.
 * @param {import('telegraf').Telegraf} bot
 * @param {string} signal
 */
const stopBotSafely = (bot: Telegraf, signal: string) => {
    try {
        bot.stop(signal);
    } catch (err) {
        console.warn(
            'Telegram bot.stop skipped:',
            caughtLog(err),
        );
    }
};

export {
    createBot,
    startBotTransport,
    stopBotSafely,
    loadHoursForDate,
    buildDayMessage,
    buildFreeMessage,
    loadMyRehearsals,
    isAllowedChat,
    parseStudioChatIds,
    threadReplyExtra,
};
