/**
 * @file Окно «написать студии» с главной.
 * Контакты владельца здесь не показываются: гость оставляет только свой, если хочет.
 * После отправки можно открыть бота и получить ответ в Telegram.
 */
import React, { useRef, useState } from 'react';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import { APIPostContact, readContactCreate, readContactError } from '@/api/contact.api.ts';
import {
    CONTACT_MESSAGE_MAX_LENGTH,
    CONTACT_REPLY_CONTACT_MAX_LENGTH,
} from '../../../shared/contactMessage.ts';
import ui from '@/theme/ui.module.css';
import css from './ContactMessageDialog.module.css';

interface ContactMessageDialogProps {
    /** Окно открыто */
    isOpen: boolean;
    /** Закрытие по фону, Esc и крестику */
    onClose: () => void;
}

/**
 * Форма письма. Ловушка `website` уходит в теле, если её заполнил бот.
 * @param props Видимость и закрытие
 * @returns Диалог или null, пока он закрыт
 */
export const ContactMessageDialog: React.FC<ContactMessageDialogProps> = ({ isOpen, onClose }) => {
    const [sending, setSending] = useState(false);
    const sendingRef = useRef(false);
    const [sent, setSent] = useState(false);
    const [telegramReplyUrl, setTelegramReplyUrl] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const handleClose = () => {
        if (sending) {
            return;
        }
        setSent(false);
        setTelegramReplyUrl(null);
        setError(null);
        onClose();
    };

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (sendingRef.current) {
            return;
        }
        const form = event.currentTarget;
        const data = new FormData(form);
        const message = String(data.get('message') ?? '').trim();
        const contact = String(data.get('contact') ?? '').trim();
        const website = String(data.get('website') ?? '');
        if (!message) {
            setError('Напишите сообщение');
            return;
        }
        if (message.length > CONTACT_MESSAGE_MAX_LENGTH) {
            setError('Сообщение слишком длинное');
            return;
        }
        if (contact.length > CONTACT_REPLY_CONTACT_MAX_LENGTH) {
            setError('Контакт слишком длинный');
            return;
        }
        sendingRef.current = true;
        setSending(true);
        setError(null);
        try {
            const response = await APIPostContact({
                message,
                ...(contact ? { contact } : {}),
                ...(website ? { website } : {}),
            });
            if (!response.ok) {
                setError(await readContactError(response, 'Не удалось отправить сообщение'));
                return;
            }
            let replyUrl: string | null = null;
            try {
                const created = await readContactCreate(response);
                replyUrl = created.telegramReplyUrl ?? null;
            } catch (err) {
                console.error(err);
            }
            form.reset();
            setTelegramReplyUrl(replyUrl);
            setSent(true);
        } catch (err) {
            console.error(err);
            setError('Не удалось отправить сообщение');
        } finally {
            sendingRef.current = false;
            setSending(false);
        }
    };

    return (
        <ModalPopup isOpen={isOpen} onClose={handleClose} title="Написать" titleId="contact-message-title">
            {sent ? (
                <div className={ui.stack}>
                    <p className={ui.lead} role="status">Сообщение отправлено</p>
                    {telegramReplyUrl ? (
                        <>
                            <p className={css.hint}>
                                Откройте бота и нажмите Start — ответ студии придёт в Telegram.
                            </p>
                            <a
                                className={`${ui.primary} ${css.telegramLink}`}
                                href={telegramReplyUrl}
                                target="_blank"
                                rel="noreferrer"
                            >
                                Получить ответ в Telegram
                            </a>
                        </>
                    ) : null}
                </div>
            ) : (
                <form className={ui.stack} onSubmit={handleSubmit} noValidate>
                    <p className={ui.lead}>Напишите студии. Ответим, если оставите контакт.</p>
                    <label className={ui.label}>
                        Сообщение
                        <textarea
                            className={`${ui.field} ${css.message}`}
                            name="message"
                            required
                            maxLength={CONTACT_MESSAGE_MAX_LENGTH}
                            rows={5}
                            disabled={sending}
                        />
                    </label>
                    <label className={ui.label}>
                        Контакт для ответа (по желанию)
                        <input
                            className={ui.field}
                            type="text"
                            name="contact"
                            maxLength={CONTACT_REPLY_CONTACT_MAX_LENGTH}
                            placeholder="Telegram, почта или телефон"
                            autoComplete="off"
                            disabled={sending}
                        />
                    </label>
                    <label className={css.honeypot} aria-hidden="true">
                        Website
                        <input
                            type="text"
                            name="website"
                            tabIndex={-1}
                            autoComplete="off"
                            defaultValue=""
                        />
                    </label>
                    {error ? <p className={ui.error} role="alert">{error}</p> : null}
                    <div className={ui.actions}>
                        <button type="button" className={ui.secondary} onClick={handleClose} disabled={sending}>
                            Закрыть
                        </button>
                        <button type="submit" className={ui.primary} disabled={sending}>
                            {sending ? 'Отправка...' : 'Отправить'}
                        </button>
                    </div>
                </form>
            )}
        </ModalPopup>
    );
};
