/**
 * @file Ящик писем с главной. Только super_admin.
 * Новые сверху. Время — календарь Москвы.
 */
import React, { useEffect, useState } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import {
    APIDeleteContactMessage,
    APIListContactMessages,
    APISetContactRead,
    readContactList,
    readContactMessage,
} from '@/api/contact.api.ts';
import { requestJson } from '@/api/requestJson.ts';
import type { ContactMessageView } from '../../../shared/contactMessage.ts';
import ui from '@/theme/ui.module.css';
import css from './AdminMessagesPage.module.css';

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
 * Список писем, отметка прочитанного и удаление с подтверждением.
 * @returns Страница /admin/messages
 */
export const AdminMessagesPage: React.FC = () => {
    const [messages, setMessages] = useState<ContactMessageView[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [pendingDelete, setPendingDelete] = useState<ContactMessageView | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        /**
         * Первая загрузка. Повтор после размонтирования состояние не трогает.
         */
        const run = async () => {
            setLoading(true);
            setError(null);
            try {
                const result = await requestJson(
                    () => APIListContactMessages(),
                    'Не удалось загрузить сообщения',
                    { retryUnauthorized: true, readSuccess: readContactList },
                );
                if (cancelled) {
                    return;
                }
                if (!result.ok) {
                    if (result.cause !== undefined) {
                        console.error(result.cause);
                    }
                    setError(result.error);
                    return;
                }
                setMessages(result.data.messages);
            } catch (err) {
                console.error(err);
                if (!cancelled) {
                    setError('Не удалось загрузить сообщения');
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };
        void run();
        return () => {
            cancelled = true;
        };
    }, []);

    const markRead = async (item: ContactMessageView, read: boolean) => {
        setBusyId(item.id);
        setError(null);
        try {
            const result = await requestJson(
                () => APISetContactRead(item.id, read),
                'Не удалось обновить сообщение',
                { retryUnauthorized: true, readSuccess: readContactMessage },
            );
            if (!result.ok) {
                if (result.cause !== undefined) {
                    console.error(result.cause);
                }
                setError(result.error);
                return;
            }
            const updated = result.data;
            setMessages((current) => current.map((row) => (row.id === updated.id ? updated : row)));
        } catch (err) {
            console.error(err);
            setError('Не удалось обновить сообщение');
        } finally {
            setBusyId(null);
        }
    };

    const confirmDelete = async () => {
        if (!pendingDelete) {
            return;
        }
        const id = pendingDelete.id;
        setBusyId(id);
        setError(null);
        try {
            const result = await requestJson<void>(
                () => APIDeleteContactMessage(id),
                'Не удалось удалить сообщение',
                { retryUnauthorized: true, emptySuccess: true },
            );
            if (!result.ok) {
                if (result.cause !== undefined) {
                    console.error(result.cause);
                }
                setError(result.error);
                return;
            }
            setMessages((current) => current.filter((row) => row.id !== id));
            setPendingDelete(null);
        } catch (err) {
            console.error(err);
            setError('Не удалось удалить сообщение');
        } finally {
            setBusyId(null);
        }
    };

    return (
        <div className={css.page}>
            <AppHeader title="Сообщения" backTo="/admin" backLabel="К разделам" />
            <div className={css.shell}>
                {loading ? <p className={ui.lead}>Загрузка...</p> : null}
                {error ? <p className={ui.error} role="alert">{error}</p> : null}
                {!loading && !error && messages.length === 0 ? (
                    <p className={ui.lead}>Сообщений пока нет.</p>
                ) : null}
                {messages.length > 0 ? (
                    <ul className={css.list}>
                        {messages.map((item) => (
                            <li key={item.id} className={css.item}>
                                {!item.read ? <span className={css.unread}>Новое</span> : null}
                                <p className={css.text}>{item.message}</p>
                                {item.contact ? <p className={css.contact}>{item.contact}</p> : null}
                                <time className={css.time} dateTime={item.createdAt}>
                                    {formatReceivedAt(item.createdAt)}
                                </time>
                                <div className={ui.actions}>
                                    <button
                                        type="button"
                                        className={ui.secondary}
                                        disabled={busyId === item.id}
                                        onClick={() => markRead(item, !item.read)}
                                    >
                                        {item.read ? 'Отметить непрочитанным' : 'Отметить прочитанным'}
                                    </button>
                                    <button
                                        type="button"
                                        className={ui.danger}
                                        disabled={busyId === item.id}
                                        onClick={() => setPendingDelete(item)}
                                    >
                                        Удалить
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                ) : null}
            </div>
            <ModalPopup
                isOpen={pendingDelete != null}
                onClose={() => {
                    if (busyId) return;
                    setPendingDelete(null);
                }}
                title="Удалить сообщение?"
                titleId="delete-contact-title"
            >
                <div className={ui.stack}>
                    <p className={ui.lead}>Письмо пропадёт из ящика.</p>
                    <div className={ui.actions}>
                        <button
                            type="button"
                            className={ui.secondary}
                            onClick={() => setPendingDelete(null)}
                            disabled={busyId != null}
                        >
                            Отмена
                        </button>
                        <button
                            type="button"
                            className={ui.danger}
                            onClick={confirmDelete}
                            disabled={busyId != null}
                        >
                            Удалить сообщение
                        </button>
                    </div>
                </div>
            </ModalPopup>
        </div>
    );
};
