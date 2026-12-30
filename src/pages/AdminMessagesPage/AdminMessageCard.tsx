/**
 * @file Карточка одного письма в ящике /admin/messages.
 * Черновик ответа и ошибка доставки живут здесь: набор текста
 * не поднимает состояние страницы и не перерисовывает остальные письма.
 */
import React, { useState } from 'react';
import {
    APIReplyContactMessage,
    readContactMessage,
} from '@/api/contact.api.ts';
import { requestJson } from '@/api/requestJson.ts';
import {
    CONTACT_THREAD_TEXT_MAX_LENGTH,
    type ContactMessageView,
} from '../../../shared/contactMessage.ts';
import ui from '@/theme/ui.module.css';
import css from './AdminMessagesPage.module.css';

interface AdminMessageCardProps {
    /** Письмо из текущего списка. */
    item: ContactMessageView;
    /** На этой карточке идёт запрос: ответ, отметка или удаление. */
    busy: boolean;
    /**
     * Занять или освободить единственный слот занятости ящика.
     * @param id Id письма либо null, когда запрос закончен
     */
    onBusyChange: (id: string | null) => void;
    /** Подменить письмо после успешного ответа. */
    onUpdated: (updated: ContactMessageView) => void;
    /** Сбросить общую ошибку ящика перед отправкой ответа. */
    onClearPageError: () => void;
    /** Переключить прочитанность этого письма. */
    onToggleRead: () => void;
    /** Открыть подтверждение удаления. */
    onAskDelete: () => void;
}

/**
 * Дата и время письма по календарю Москвы.
 * @param iso Метка createdAt
 * @returns Короткая строка
 */
const formatReceivedAt = (iso: string): string => (
    new Date(iso).toLocaleString('ru-RU', {
        timeZone: 'Europe/Moscow',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    })
);

/**
 * Подпись гостя в Telegram, если бот её сохранил.
 * @param item Письмо
 * @returns Строка или null
 */
const telegramGuestLabel = (item: ContactMessageView): string | null => {
    const name = item.telegramFirstName?.trim() || '';
    const handle = item.telegramUsername?.trim() || '';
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
 * Одно письмо: текст, переписка, ответ в Telegram, отметка и удаление.
 * @param props Письмо, занятость и обработчики ящика
 * @returns Карточка в списке
 */
export const AdminMessageCard: React.FC<AdminMessageCardProps> = ({
    item,
    busy,
    onBusyChange,
    onUpdated,
    onClearPageError,
    onToggleRead,
    onAskDelete,
}) => {
    const [draft, setDraft] = useState('');
    const [replyError, setReplyError] = useState<string | null>(null);
    const guest = telegramGuestLabel(item);

    /**
     * Ответ в Telegram. Пустой текст на сервер не уходит.
     * Черновик очищается только после успешной доставки.
     */
    const sendReply = async () => {
        const text = draft.trim();
        if (!text) {
            setReplyError('Напишите ответ');
            return;
        }
        onBusyChange(item.id);
        setReplyError(null);
        onClearPageError();
        try {
            const result = await requestJson(
                () => APIReplyContactMessage(item.id, text),
                'Не удалось отправить ответ',
                { retryUnauthorized: true, readSuccess: readContactMessage },
            );
            if (!result.ok) {
                if (result.cause !== undefined) {
                    console.error(result.cause);
                }
                setReplyError(result.error);
                return;
            }
            onUpdated(result.data);
            setDraft('');
        } catch (err) {
            console.error(err);
            setReplyError('Не удалось отправить ответ');
        } finally {
            onBusyChange(null);
        }
    };

    return (
        <li className={css.item}>
            <div className={css.marks}>
                {!item.read ? <span className={css.unread}>Новое</span> : null}
                {item.telegramLinked ? (
                    <span className={css.linked}>Telegram подключён</span>
                ) : null}
            </div>
            <p className={css.text}>{item.message}</p>
            {item.contact ? <p className={css.contact}>{item.contact}</p> : null}
            {guest ? <p className={css.contact}>{guest}</p> : null}
            {item.thread.length > 0 ? (
                <ol className={css.thread}>
                    {item.thread.map((entry, index) => (
                        <li
                            key={`${item.id}-${entry.createdAt}-${index}`}
                            className={entry.from === 'admin' ? css.threadAdmin : css.threadGuest}
                        >
                            <span className={css.threadWho}>
                                {entry.from === 'admin' ? 'Студия' : 'Гость'}
                            </span>
                            <p className={css.threadText}>{entry.text}</p>
                        </li>
                    ))}
                </ol>
            ) : null}
            <time className={css.time} dateTime={item.createdAt}>
                {formatReceivedAt(item.createdAt)}
            </time>
            {item.telegramLinked ? (
                <form
                    className={css.reply}
                    onSubmit={(event) => {
                        event.preventDefault();
                        void sendReply();
                    }}
                >
                    <label className={ui.label}>
                        Ответ в Telegram
                        <textarea
                            className={`${ui.field} ${css.replyField}`}
                            value={draft}
                            maxLength={CONTACT_THREAD_TEXT_MAX_LENGTH}
                            rows={3}
                            disabled={busy}
                            onChange={(event) => {
                                setDraft(event.target.value);
                            }}
                        />
                    </label>
                    {replyError ? (
                        <p className={ui.error} role="alert">{replyError}</p>
                    ) : null}
                    <button
                        type="submit"
                        className={ui.primary}
                        disabled={busy}
                    >
                        {busy ? 'Отправка...' : 'Ответить в Telegram'}
                    </button>
                </form>
            ) : null}
            <div className={ui.actions}>
                <button
                    type="button"
                    className={ui.secondary}
                    disabled={busy}
                    onClick={onToggleRead}
                >
                    {item.read ? 'Отметить непрочитанным' : 'Отметить прочитанным'}
                </button>
                <button
                    type="button"
                    className={ui.danger}
                    disabled={busy}
                    onClick={onAskDelete}
                >
                    Удалить
                </button>
            </div>
        </li>
    );
};
