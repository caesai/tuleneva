import crypto from 'crypto';

/**
 * Собирает init data Telegram Mini App с валидным HMAC.
 * Пустой объект нужен тесту, где в payload нет id.
 * @param user Поля пользователя, которые кладутся в параметр `user`
 * @param botToken Токен бота для подписи
 * @param authDate Метка auth_date. По умолчанию сейчас
 * @returns Query-строка init data
 */
const buildInitData = (
    user: object,
    botToken: string,
    authDate = Math.floor(Date.now() / 1000),
) => {
    const params = new URLSearchParams();
    params.set('user', JSON.stringify(user));
    params.set('auth_date', String(authDate));
    params.sort();

    const dataCheckString = Array.from(params.entries())
        .map(([key, value]) => `${key}=${value}`)
        .join('\n');

    const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const hash = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');
    params.set('hash', hash);

    return params.toString();
};

export {
    buildInitData,
};
