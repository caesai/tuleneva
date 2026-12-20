/**
 * @file Память Mongo и Express-приложение для тестов сервера.
 */
import mongoose from 'mongoose';
import type { Express } from 'express';
import { MongoMemoryServer } from 'mongodb-memory-server';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app';
import User, { type UserDocument } from '../../models/User';
import { createMongoMemoryServerWithRetry } from './mongoMemoryServer';

const JWT_SECRET = 'test-secret';
const BOT_TOKEN = 'test-bot-token';

/** Приложение, которое поднимает {@link createTestApp}. */
type TestApp = Express;

/**
 * Пользователь, для которого тесты выпускают JWT.
 * Достаточно `_id` и `role` документа User.
 */
type AuthUser = Pick<UserDocument, '_id' | 'role'>;

let mongoServer: MongoMemoryServer | undefined;

/**
 * Поднимает MongoMemoryServer и подключает mongoose.
 * При гонке портов параллельных воркеров Vitest повторяет create.
 * @returns Promise завершения connect
 */
const connectTestDb = async () => {
    mongoServer = await createMongoMemoryServerWithRetry();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
};

/**
 * Отключает mongoose и останавливает память Mongo.
 * @returns Promise остановки
 */
const disconnectTestDb = async () => {
    await mongoose.disconnect();
    if (mongoServer) {
        await mongoServer.stop();
    }
};

/**
 * Очищает все коллекции текущей тестовой базы.
 * @returns Promise удаления документов
 */
const clearTestDb = async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
        await collections[key].deleteMany({});
    }
};

/**
 * Собирает приложение с тестовыми секретами.
 * Переданные поля заменяют дефолтные notify/broadcast.
 * @param overrides Поля опций createApp
 * @returns Express-приложение без listen
 */
const createTestApp = (overrides: any = {}): TestApp => {
    const notifyAdmins = overrides.notifyAdmins ?? (async () => {});
    const notifyUser = overrides.notifyUser ?? (async () => {});
    return createApp({
        jwtSecret: JWT_SECRET,
        botToken: BOT_TOKEN,
        miniAppUrl: 'https://t.me/test_bot',
        webAppBaseUrl: 'https://test.example',
        notifyAdmins,
        notifyUser,
        broadcastUpdate: () => {},
        stealthMode: false,
        ...overrides,
    });
};

/**
 * Сохраняет пользователя с тестовыми полями по умолчанию.
 * @param fields Поля документа User поверх дефолтов
 * @returns Сохранённый документ
 */
const seedUser = async (fields: any = {}): Promise<UserDocument> => {
    const user = new User({
        first_name: 'Test',
        last_name: null,
        username: 'testuser',
        role: 'guest',
        ...fields,
    });
    await user.save();
    return user;
};

/**
 * Подписывает JWT как боевой auth-токен: userId и role.
 * @param user Документ или его срез с _id и role
 * @returns Подписанный токен
 */
const signJwt = (user: AuthUser) => {
    return jwt.sign(
        { userId: user._id, role: user.role },
        JWT_SECRET,
        { expiresIn: '1d' },
    );
};

/**
 * Заголовок Authorization для supertest.
 * @param user Документ или его срез с _id и role
 * @returns Заголовок Bearer
 */
const authHeader = (user: AuthUser) => ({
    Authorization: `Bearer ${signJwt(user)}`,
});

export {
    JWT_SECRET,
    BOT_TOKEN,
    connectTestDb,
    disconnectTestDb,
    clearTestDb,
    createTestApp,
    seedUser,
    signJwt,
    authHeader,
};

export type {
    AuthUser,
    TestApp,
};
