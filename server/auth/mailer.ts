import nodemailer from 'nodemailer';

/**
 * Письмо, которое SMTP-транспорт умеет отправить.
 */
interface OutgoingMail {
    /** Адрес получателя. */
    to: string;
    /** Тема. */
    subject: string;
    /** Текст без разметки. */
    text: string;
    /** HTML-версия. Если её нет, уходит text. */
    html?: string;
}

/**
 * Создаёт функцию отправки писем через SMTP из env.
 * Без SMTP_HOST возвращает null (отправка недоступна).
 * @returns Транспорт или null, если SMTP не настроен
 */
const createSmtpSendMail = () => {
    const host = process.env.SMTP_HOST;
    if (!host) {
        return null;
    }

    const port = Number(process.env.SMTP_PORT) || 587;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const from = process.env.MAIL_FROM || user || 'noreply@localhost';

    const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: user && pass ? { user, pass } : undefined,
    });

    /**
     * Отправляет письмо.
     * @param options Получатель, тема и тело
     * @returns Promise завершения SMTP-отправки
     */
    return async ({ to, subject, text, html }: OutgoingMail) => {
        await transporter.sendMail({
            from,
            to,
            subject,
            text,
            html: html || text,
        });
    };
};

export {
    createSmtpSendMail,
};
