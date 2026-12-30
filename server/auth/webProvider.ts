import crypto from 'crypto';
import User from '../models/User';

/**
 * Нормализует профиль веб-инвайта из тела запроса.
 * Email из payload игнорируется при создании пользователя (нет доказательства владения).
 * @param {object} [web]
 * @returns {{ firstName: string, lastName: string|null, email: string|null }}
 */
const parseWebProfile = (web: any = {}) => {
    const firstName = String(web.firstName || web.first_name || '').trim();
    const lastName = String(web.lastName || web.last_name || '').trim() || null;
    const email = String(web.email || '').trim().toLowerCase() || null;

    if (!firstName) {
        throw new Error('First name is required');
    }

    return { firstName, lastName, email };
};

/**
 * Имя нового web-пользователя.
 * Заявленный email сюда не входит: владение почтой ещё не доказано.
 */
interface WebUserName {
    firstName: string;
    lastName: string | null;
}

/**
 * Создаёт нового web-пользователя с уникальным UUID-identity.
 * Заявленный email не используется как ключ входа и не помечается verified.
 * @param profile Имя и фамилия
 * @param options Начальная роль. По умолчанию guest
 * @returns Сохранённый документ User
 */
const createWebUser = async (profile: WebUserName, options: { role?: string } = {}) => {
    const identity = {
        provider: 'web',
        providerUserId: crypto.randomUUID(),
    };

    const user = new User({
        first_name: profile.firstName,
        last_name: profile.lastName,
        username: null,
        role: options.role || 'guest',
        identities: [identity],
    });
    await user.save();
    return user;
};

export {
    parseWebProfile,
    createWebUser,
};
