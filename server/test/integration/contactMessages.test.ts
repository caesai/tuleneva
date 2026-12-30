/**
 * @file POST /api/contact и ящик super_admin.
 * Telegram не решает, сохранится ли письмо и какой статус уйдёт гостю.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
    ContactCreateResponseSchema,
    ContactListResponseSchema,
    ContactReadResponseSchema,
    ContactUnreadCountResponseSchema,
} from '../../../shared/contracts/contact';
import { CONTACT_MESSAGE_MAX_LENGTH, CONTACT_REPLY_CONTACT_MAX_LENGTH } from '../../../shared/contactMessage';
import { RATE_LIMIT_PRESETS } from '../../auth/rateLimit';
import ContactMessage from '../../models/ContactMessage';
import {
    authHeader,
    clearTestDb,
    connectTestDb,
    createTestApp,
    disconnectTestDb,
    seedUser,
} from '../helpers/testApp';

/**
 * Ждёт, пока проверка пройдёт. Пинг ставится в фон после ответа.
 * @param assert Проверка
 */
const waitForPing = async (assert: () => Promise<void>) => {
    const started = Date.now();
    let lastError: unknown;
    while (Date.now() - started < 2000) {
        try {
            await assert();
            return;
        } catch (err) {
            lastError = err;
            await new Promise((resolve) => setTimeout(resolve, 15));
        }
    }
    throw lastError;
};

describe('contact messages', () => {
    beforeAll(async () => {
        await connectTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('saves a trimmed message and still answers 201 when the ping fails', async () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        const notifyOwner = vi.fn(async () => {
            throw new Error('telegram down');
        });
        const app = createTestApp({ notifyOwner });

        const res = await request(app)
            .post('/api/contact')
            .send({ message: '  привет студии  ', contact: '  @guest  ' });

        expect(res.status).toBe(201);
        expect(() => ContactCreateResponseSchema.parse(res.body)).not.toThrow();
        await waitForPing(async () => {
            expect(notifyOwner).toHaveBeenCalled();
            expect(errors).toHaveBeenCalled();
        });
        const saved = await ContactMessage.findOne();
        expect(saved?.message).toBe('привет студии');
        expect(saved?.contact).toBe('@guest');
        expect(saved?.read).toBe(false);
        expect(saved?.telegramNotified).toBe(false);
        expect(saved?.createdAt).toBeInstanceOf(Date);
        expect(saved?.replyToken).toMatch(/^[0-9a-f]{32}$/);
        expect(res.body).toEqual({ ok: true });
        expect(JSON.stringify(res.body)).not.toContain(String(saved?._id));
        expect(JSON.stringify(res.body)).not.toContain(saved?.replyToken);
    });

    it('returns telegramReplyUrl with the start token when the bot username is set', async () => {
        const app = createTestApp({ botUsername: 'tuleneva25_bot', notifyOwner: async () => false });
        const res = await request(app).post('/api/contact').send({ message: 'привет' });
        expect(res.status).toBe(201);
        expect(() => ContactCreateResponseSchema.parse(res.body)).not.toThrow();
        const saved = await ContactMessage.findOne();
        expect(saved?.replyToken).toMatch(/^[0-9a-f]{32}$/);
        expect(res.body.telegramReplyUrl).toBe(
            `https://t.me/tuleneva25_bot?start=msg_${saved?.replyToken}`,
        );
        expect(res.body.telegramReplyUrl).not.toContain(String(saved?._id));
        expect(`msg_${saved?.replyToken}`.length).toBeLessThanOrEqual(64);
    });

    it('omits telegramReplyUrl when the bot username is unset', async () => {
        const app = createTestApp({ botUsername: '', notifyOwner: async () => false });
        const res = await request(app).post('/api/contact').send({ message: 'привет' });
        expect(res.status).toBe(201);
        expect(res.body).toEqual({ ok: true });
        expect(await ContactMessage.findOne()).toBeTruthy();
    });

    it('marks telegramNotified after a successful ping without delaying the response', async () => {
        let pingText = '';
        let finishPing: (ok: boolean) => void = () => {};
        const notifyOwner = (text: string) => {
            pingText = text;
            return new Promise<boolean>((resolve) => {
                finishPing = resolve;
            });
        };
        const app = createTestApp({ notifyOwner });

        const res = await request(app)
            .post('/api/contact')
            .send({ message: 'привет' });

        expect(res.status).toBe(201);
        await waitForPing(async () => {
            expect(pingText).toContain('привет');
        });
        const saved = await ContactMessage.findOne();
        expect(saved?.telegramNotified).toBe(false);
        finishPing(true);
        await waitForPing(async () => {
            const updated = await ContactMessage.findById(saved?._id);
            expect(updated?.telegramNotified).toBe(true);
        });
    });

    it('answers 201 while a ping never settles', async () => {
        const app = createTestApp({
            notifyOwner: () => new Promise<boolean>(() => {}),
        });
        const res = await request(app).post('/api/contact').send({ message: 'привет' });
        expect(res.status).toBe(201);
        const saved = await ContactMessage.findOne();
        expect(saved?.message).toBe('привет');
        expect(saved?.telegramNotified).toBe(false);
    }, 4000);

    it('returns 201 for a honeypot and does not save or ping', async () => {
        const notifyOwner = vi.fn(async () => true);
        const app = createTestApp({ notifyOwner });
        const res = await request(app)
            .post('/api/contact')
            .send({ message: '', website: 'https://spam.example', contact: 'bot' });

        expect(res.status).toBe(201);
        expect(res.body).toEqual({ ok: true });
        await new Promise((resolve) => setImmediate(resolve));
        expect(await ContactMessage.countDocuments()).toBe(0);
        expect(notifyOwner).not.toHaveBeenCalled();
    });

    it('rejects an empty message, a long message and a long contact', async () => {
        const app = createTestApp();
        const empty = await request(app).post('/api/contact').send({ message: '   ' });
        expect(empty.status).toBe(400);
        expect(empty.body.message).toBe('Напишите сообщение');

        const longMessage = await request(app)
            .post('/api/contact')
            .send({ message: 'а'.repeat(CONTACT_MESSAGE_MAX_LENGTH + 1) });
        expect(longMessage.status).toBe(400);
        expect(longMessage.body.message).toBe('Сообщение слишком длинное');

        const longContact = await request(app)
            .post('/api/contact')
            .send({
                message: 'привет',
                contact: 'б'.repeat(CONTACT_REPLY_CONTACT_MAX_LENGTH + 1),
            });
        expect(longContact.status).toBe(400);
        expect(longContact.body.message).toBe('Контакт слишком длинный');
        expect(await ContactMessage.countDocuments()).toBe(0);
    });

    it('rate-limits by IP and does not save the denied request', async () => {
        const app = createTestApp();
        const { max, message } = RATE_LIMIT_PRESETS.contact;
        for (let i = 0; i < max; i += 1) {
            const res = await request(app).post('/api/contact').send({ message: `письмо ${i}` });
            expect(res.status).toBe(201);
        }
        const denied = await request(app).post('/api/contact').send({ message: 'лишнее' });
        expect(denied.status).toBe(429);
        expect(denied.body).toEqual({ message });
        expect(await ContactMessage.countDocuments()).toBe(max);
        expect(await ContactMessage.exists({ message: 'лишнее' })).toBeNull();
    });

    it('hides the inbox from guests, members and admins', async () => {
        const app = createTestApp();
        const guest = await request(app).get('/api/contact');
        expect(guest.status).toBe(401);

        const member = await seedUser({ role: 'user' });
        const memberRes = await request(app).get('/api/contact').set(authHeader(member));
        expect(memberRes.status).toBe(403);
        expect(memberRes.body).toEqual({ message: 'Access denied' });

        const admin = await seedUser({ role: 'admin' });
        const adminRes = await request(app).patch('/api/contact/507f1f77bcf86cd799439011/read')
            .set(authHeader(admin))
            .send({ read: true });
        expect(adminRes.status).toBe(403);

        const removed = await request(app)
            .delete('/api/contact/507f1f77bcf86cd799439011')
            .set(authHeader(admin));
        expect(removed.status).toBe(403);
    });

    it('lists newest first and lets super_admin mark and delete', async () => {
        const app = createTestApp({ notifyOwner: async () => false });
        const owner = await seedUser({ role: 'super_admin', telegram_id: 900 });
        await request(app).post('/api/contact').send({ message: 'первое', contact: '@guest' });
        await request(app).post('/api/contact').send({ message: 'второе' });

        const list = await request(app).get('/api/contact').set(authHeader(owner));
        expect(list.status).toBe(200);
        expect(() => ContactListResponseSchema.parse(list.body)).not.toThrow();
        expect(list.body.unreadCount).toBe(2);
        expect(list.body.messages.map((item: { message: string }) => item.message)).toEqual([
            'второе',
            'первое',
        ]);
        expect(list.body.messages[1].contact).toBe('@guest');
        expect(list.body.messages[0].contact).toBeNull();
        expect(list.body.messages[0].telegramLinked).toBe(false);
        expect(list.body.messages[0].thread).toEqual([]);
        expect(list.body.messages[0].replyToken).toBeUndefined();
        expect(list.body.messages[0].telegramChatId).toBeUndefined();

        const id = list.body.messages[0].id as string;
        const read = await request(app)
            .patch(`/api/contact/${id}/read`)
            .set(authHeader(owner))
            .send({ read: true });
        expect(read.status).toBe(200);
        expect(() => ContactReadResponseSchema.parse(read.body)).not.toThrow();
        expect(read.body.message.read).toBe(true);

        const bad = await request(app)
            .patch(`/api/contact/${id}/read`)
            .set(authHeader(owner))
            .send({ read: 'yes' });
        expect(bad.status).toBe(400);

        const afterRead = await request(app).get('/api/contact').set(authHeader(owner));
        expect(afterRead.body.unreadCount).toBe(1);

        const unread = await request(app)
            .patch(`/api/contact/${id}/read`)
            .set(authHeader(owner))
            .send({ read: false });
        expect(unread.body.message.read).toBe(false);

        const deleted = await request(app).delete(`/api/contact/${id}`).set(authHeader(owner));
        expect(deleted.status).toBe(204);
        expect(await ContactMessage.findById(id)).toBeNull();

        const missing = await request(app)
            .delete('/api/contact/507f1f77bcf86cd799439011')
            .set(authHeader(owner));
        expect(missing.status).toBe(404);

        const invalid = await request(app)
            .patch('/api/contact/not-an-id/read')
            .set(authHeader(owner))
            .send({ read: true });
        expect(invalid.status).toBe(404);
    });

    it('returns only the unread count to super_admin', async () => {
        const app = createTestApp({ notifyOwner: async () => false });
        const owner = await seedUser({ role: 'super_admin' });
        const admin = await seedUser({ role: 'admin' });
        await request(app).post('/api/contact').send({ message: 'первое' });
        await request(app).post('/api/contact').send({ message: 'второе' });

        const guest = await request(app).get('/api/contact/unread-count');
        expect(guest.status).toBe(401);

        const denied = await request(app).get('/api/contact/unread-count').set(authHeader(admin));
        expect(denied.status).toBe(403);
        expect(denied.body).toEqual({ message: 'Access denied' });

        const count = await request(app).get('/api/contact/unread-count').set(authHeader(owner));
        expect(count.status).toBe(200);
        expect(count.headers['cache-control']).toBe('no-store');
        expect(count.body).toEqual({ unreadCount: 2 });
        expect(JSON.stringify(count.body)).not.toContain('первое');
        expect(() => ContactUnreadCountResponseSchema.parse(count.body)).not.toThrow();

        const list = await request(app).get('/api/contact').set(authHeader(owner));
        const id = list.body.messages[0].id as string;
        await request(app)
            .patch(`/api/contact/${id}/read`)
            .set(authHeader(owner))
            .send({ read: true });

        const after = await request(app).get('/api/contact/unread-count').set(authHeader(owner));
        expect(after.body).toEqual({ unreadCount: 1 });

        await request(app)
            .patch(`/api/contact/${list.body.messages[1].id}/read`)
            .set(authHeader(owner))
            .send({ read: true });
        const none = await request(app).get('/api/contact/unread-count').set(authHeader(owner));
        expect(none.body).toEqual({ unreadCount: 0 });
    });

    it('lets super_admin reply in Telegram and stores the thread after delivery', async () => {
        const sendVisitorReply = vi.fn(async () => ({ message_id: 44 }));
        const app = createTestApp({
            notifyOwner: async () => false,
            sendVisitorReply,
        });
        const owner = await seedUser({ role: 'super_admin', telegram_id: 900 });
        const admin = await seedUser({ role: 'admin', telegram_id: 901 });
        await request(app).post('/api/contact').send({ message: 'можно вечером?' });
        const saved = await ContactMessage.findOne();
        saved!.telegramChatId = 555;
        saved!.telegramLinkedAt = new Date();
        await saved!.save();

        const denied = await request(app)
            .post(`/api/contact/${saved!._id}/reply`)
            .set(authHeader(admin))
            .send({ text: 'да' });
        expect(denied.status).toBe(403);

        const guest = await request(app)
            .post(`/api/contact/${saved!._id}/reply`)
            .send({ text: 'да' });
        expect(guest.status).toBe(401);

        const empty = await request(app)
            .post(`/api/contact/${saved!._id}/reply`)
            .set(authHeader(owner))
            .send({ text: '   ' });
        expect(empty.status).toBe(400);
        expect(empty.body.message).toBe('Напишите ответ');

        const reply = await request(app)
            .post(`/api/contact/${saved!._id}/reply`)
            .set(authHeader(owner))
            .send({ text: '  да, можно  ' });
        expect(reply.status).toBe(200);
        expect(() => ContactReadResponseSchema.parse(reply.body)).not.toThrow();
        expect(reply.body.message.read).toBe(true);
        expect(reply.body.message.telegramLinked).toBe(true);
        expect(reply.body.message.thread).toEqual([
            expect.objectContaining({ from: 'admin', text: 'да, можно' }),
        ]);
        expect(sendVisitorReply).toHaveBeenCalledWith(555, 'Ответ студии:\n\nда, можно');

        const stored = await ContactMessage.findById(saved!._id);
        expect(stored?.read).toBe(true);
        expect(stored?.thread).toHaveLength(1);
        expect(stored?.thread[0].text).toBe('да, можно');
    });

    it('does not pretend a Telegram reply was delivered', async () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
        const sendVisitorReply = vi.fn(async () => {
            throw new Error('bot blocked');
        });
        const app = createTestApp({
            notifyOwner: async () => false,
            sendVisitorReply,
        });
        const owner = await seedUser({ role: 'super_admin' });
        await request(app).post('/api/contact').send({ message: 'привет' });
        const saved = await ContactMessage.findOne();

        const unlinked = await request(app)
            .post(`/api/contact/${saved!._id}/reply`)
            .set(authHeader(owner))
            .send({ text: 'ответ' });
        expect(unlinked.status).toBe(409);
        expect(unlinked.body.message).toBe('Telegram ещё не подключён');
        expect(sendVisitorReply).not.toHaveBeenCalled();

        saved!.telegramChatId = 777;
        await saved!.save();
        const failed = await request(app)
            .post(`/api/contact/${saved!._id}/reply`)
            .set(authHeader(owner))
            .send({ text: 'ответ' });
        expect(failed.status).toBe(502);
        expect(failed.body.message).toMatch(/Не удалось доставить ответ/);
        const stored = await ContactMessage.findById(saved!._id);
        expect(stored?.thread).toEqual([]);
        expect(stored?.read).toBe(false);
        expect(errors).toHaveBeenCalled();
    });
});
