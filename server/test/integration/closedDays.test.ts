/**
 * @file Закрытый день: отдельная запись, блок новых броней, старые брони живы,
 * Telegram только после явного notify: true.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createBooking } from '../../booking/createBooking';
import ClosedDay from '../../models/ClosedDay';
import Rehearsal from '../../models/Rehearsal';
import { buildDayMessage, buildFreeMessage } from '../../telegram/createBot';
import {
    authHeader,
    clearTestDb,
    connectTestDb,
    createTestApp,
    disconnectTestDb,
    seedUser,
    type AuthUser,
    type TestApp,
} from '../helpers/testApp';

const date = '15/06/2030';

describe('closed studio days', () => {
    let app: TestApp;
    const notifyUser = vi.fn(async (_telegramId: number, _message: string) => {});
    const notifyAdmins = vi.fn(async (_message: string) => {});
    const broadcastUpdate = vi.fn();

    beforeAll(async () => {
        await connectTestDb();
        app = createTestApp({ notifyUser, notifyAdmins, broadcastUpdate });
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
        notifyUser.mockClear();
        notifyAdmins.mockClear();
        broadcastUpdate.mockClear();
    });

    /**
     * Бронь одного часа.
     * @param user Пользователь
     * @param day Дата
     * @param hour Час
     * @returns Ответ POST /api/book
     */
    const bookHour = (user: AuthUser, day: string, hour: string) => request(app)
        .post('/api/book')
        .set(authHeader(user))
        .send({ date: day, hours: [hour], rehearsalType: 'rehearsal' });

    it('lets an admin close and reopen a day without touching bookings', async () => {
        const admin = await seedUser({ role: 'admin', username: 'closer' });
        const member = await seedUser({ role: 'user', username: 'member' });
        expect((await bookHour(member, date, '14:00')).status).toBe(201);
        notifyAdmins.mockClear();

        const closed = await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date, note: '  ремонт   крыши  ' });
        expect(closed.status).toBe(200);
        expect(closed.body).toMatchObject({
            closed: true,
            date,
            note: 'ремонт крыши',
            affectedUsers: 1,
            notified: 0,
        });
        expect(closed.body.closedBy).toBeUndefined();
        expect(notifyUser).not.toHaveBeenCalled();
        expect(notifyAdmins).not.toHaveBeenCalled();
        expect(broadcastUpdate).toHaveBeenCalledWith('studio_day', {
            date,
            closed: true,
            note: 'ремонт крыши',
        });

        const stored = await ClosedDay.findOne();
        expect(stored?.date.toISOString()).toBe('2030-06-15T00:00:00.000Z');
        const rehearsal = await Rehearsal.findOne();
        expect(rehearsal?.hours.map((slot) => slot.hour)).toEqual(['14:00']);

        const month = await request(app).get('/api/timetable').query({ date });
        expect(month.body.result).toContain(date);
        expect(month.body.closed).toContain(date);
        expect(month.body.closed).not.toContain('31/05/2030');

        const hours = await request(app).get('/api/hours').query({ date });
        expect(hours.body.closed).toBe(true);
        expect(hours.body.note).toBe('ремонт крыши');
        expect(hours.body.hours).toHaveLength(1);

        const reopened = await request(app)
            .delete('/api/closed-days')
            .set(authHeader(admin))
            .send({ date });
        expect(reopened.body).toEqual({ closed: false, date });
        expect(await ClosedDay.countDocuments()).toBe(0);
        expect(notifyUser).not.toHaveBeenCalled();
        expect((await bookHour(member, date, '15:00')).status).toBe(201);
    });

    it('rejects a member and a guest, and a date that is not a real day', async () => {
        const member = await seedUser({ role: 'user' });
        const guest = await seedUser({ role: 'guest' });
        const denied = await request(app)
            .post('/api/closed-days')
            .set(authHeader(member))
            .send({ date });
        expect(denied.status).toBe(403);
        expect((await request(app)
            .post('/api/closed-days')
            .set(authHeader(guest))
            .send({ date })).status).toBe(403);
        expect((await request(app).post('/api/closed-days').send({ date })).status).toBe(401);

        const admin = await seedUser({ role: 'super_admin' });
        const bad = await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date: '32/01/2030' });
        expect(bad.status).toBe(400);
        const longNote = await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date, note: 'я'.repeat(201) });
        expect(longNote.status).toBe(400);
        expect(await ClosedDay.countDocuments()).toBe(0);
    });

    it('blocks new bookings and keeps the ones already on the day', async () => {
        const admin = await seedUser({ role: 'admin' });
        const member = await seedUser({ role: 'user', username: 'kept' });
        expect((await bookHour(member, date, '16:00')).status).toBe(201);
        expect((await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date, notify: false })).status).toBe(200);

        const again = await bookHour(member, date, '17:00');
        const asAdmin = await bookHour(admin, date, '18:00');
        expect(again.status).toBe(409);
        expect(again.body.closed).toBe(true);
        expect(again.body.closedHours).toEqual(['17:00']);
        expect(asAdmin.status).toBe(409);
        expect(notifyUser).not.toHaveBeenCalled();

        const rehearsal = await Rehearsal.findOne();
        expect(rehearsal?.hours.map((slot) => slot.hour)).toEqual(['16:00']);
    });

    it('keeps the closure after the last booking on that day is cancelled', async () => {
        const admin = await seedUser({ role: 'admin' });
        const member = await seedUser({ role: 'user' });
        expect((await bookHour(member, date, '19:00')).status).toBe(201);
        expect((await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date })).status).toBe(200);

        const canceled = await request(app)
            .delete('/api/cancel')
            .set(authHeader(member))
            .send({ date, hours: ['19:00'] });
        expect(canceled.status).toBe(200);
        expect(await Rehearsal.countDocuments()).toBe(0);
        expect(await ClosedDay.countDocuments()).toBe(1);

        const hours = await request(app).get('/api/hours').query({ date });
        expect(hours.body.hours).toEqual([]);
        expect(hours.body.closed).toBe(true);

        const month = await request(app).get('/api/timetable').query({ date });
        expect(month.body.result).not.toContain(date);
        expect(month.body.closed).toEqual([date]);

        const openDay = '16/06/2030';
        const openHours = await request(app).get('/api/hours').query({ date: openDay });
        expect(openHours.body.closed).toBe(false);
        expect(openHours.body.note).toBe('');
    });

    it('sends Telegram only to people booked that day and only when notify is true', async () => {
        const admin = await seedUser({ role: 'admin', username: 'admin_closer' });
        const booked = await seedUser({
            role: 'user',
            username: 'booked_member',
            telegram_id: 501,
        });
        const alsoBooked = await seedUser({
            role: 'user',
            username: 'second_member',
            telegram_id: 505,
        });
        const noTelegram = await seedUser({
            role: 'user',
            username: 'offline_member',
        });
        const otherDay = await seedUser({
            role: 'user',
            username: 'other_day',
            telegram_id: 502,
        });
        await seedUser({
            role: 'user',
            username: 'not_booked',
            telegram_id: 504,
        });

        expect((await bookHour(booked, date, '14:00')).status).toBe(201);
        expect((await bookHour(booked, date, '15:00')).status).toBe(201);
        expect((await bookHour(alsoBooked, date, '19:00')).status).toBe(201);
        expect((await bookHour(noTelegram, date, '18:00')).status).toBe(201);
        expect((await bookHour(otherDay, '16/06/2030', '12:00')).status).toBe(201);
        notifyUser.mockClear();

        const silent = await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date, note: 'ремонт', notify: false });
        expect(silent.status).toBe(200);
        expect(silent.body.notified).toBe(0);
        expect(silent.body.affectedUsers).toBe(3);
        expect(notifyUser).not.toHaveBeenCalled();

        const stringNotify = await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date, notify: 'true' });
        expect(stringNotify.status).toBe(400);
        expect(notifyUser).not.toHaveBeenCalled();

        const loud = await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date, note: 'ремонт', notify: true });
        expect(loud.status).toBe(200);
        expect(loud.body.notified).toBe(2);
        expect(loud.body.affectedUsers).toBe(3);
        expect(notifyUser).toHaveBeenCalledTimes(2);
        const recipients = notifyUser.mock.calls.map((call) => call[0]).sort();
        expect(recipients).toEqual([501, 505]);
        for (const call of notifyUser.mock.calls) {
            const text = String(call[1]);
            expect(text).toContain('15.06.2030');
            expect(text).toContain('сохраняется');
            expect(text).toContain('ремонт');
            expect(text.toLowerCase()).not.toContain('отмен');
            expect(text).not.toContain('booked_member');
            expect(text).not.toContain('other_day');
        }

        const callsBeforeReopen = notifyUser.mock.calls.length;
        expect((await request(app)
            .delete('/api/closed-days')
            .set(authHeader(admin))
            .send({ date })).status).toBe(200);
        expect(notifyUser).toHaveBeenCalledTimes(callsBeforeReopen);

        const rehearsal = await Rehearsal.findOne({ date: new Date('2030-06-15T00:00:00.000Z') });
        expect(rehearsal?.hours).toHaveLength(4);
    });

    it('does not describe a closed day as free in the bot', async () => {
        const admin = await seedUser({ role: 'admin' });
        const member = await seedUser({ role: 'user', username: 'hidden' });
        expect((await bookHour(member, date, '14:00')).status).toBe(201);
        expect((await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date, note: 'ремонт' })).status).toBe(200);

        const today = await buildDayMessage(date, 'Сегодня');
        expect(today).toContain('Студия закрыта');
        expect(today).toContain('14:00 - 15:00 — занято');
        expect(today).toContain('ремонт');
        expect(today).not.toContain('Свободно');
        expect(today).not.toContain('hidden');

        const free = await buildFreeMessage(date);
        expect(free).toContain('Студия закрыта');
        expect(free).not.toContain('13:00');

        const emptyDate = '20/06/2030';
        expect((await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date: emptyDate })).status).toBe(200);
        const empty = await buildDayMessage(emptyDate, 'Завтра');
        expect(empty).toContain('Студия закрыта');
        expect(empty).not.toContain('Свободно');
    });

    it('rolls back a booking that lands after the day is closed', async () => {
        const user = await seedUser({ role: 'user', username: 'racer' });
        const booking = createBooking({
            notifyAdmins: vi.fn(async () => {}),
            notifyUser: vi.fn(async () => {}),
        });
        let calls = 0;
        const spy = vi.spyOn(ClosedDay, 'exists').mockImplementation(() => {
            calls += 1;
            if (calls === 1) {
                return Promise.resolve(null) as never;
            }
            return Promise.resolve({ _id: 'closed' }) as never;
        });
        try {
            const result = await booking.book({
                dbUser: user,
                date: '21/06/2030',
                hours: ['14:00'],
                rehearsalType: 'rehearsal',
            });
            expect(result.status).toBe(409);
            expect(result.body.closed).toBe(true);
            expect(result.afterResponse).toBeUndefined();
            expect(await Rehearsal.countDocuments()).toBe(0);
        } finally {
            spy.mockRestore();
        }
    });

    it('hides a closed day from anonymous calendar reads while stealth is on', async () => {
        const stealth = createTestApp({ stealthMode: true });
        const admin = await seedUser({ role: 'admin' });
        expect((await request(stealth)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date })).status).toBe(200);

        const hours = await request(stealth).get('/api/hours').query({ date });
        const timetable = await request(stealth).get('/api/timetable').query({ date });
        expect(hours.status).toBe(401);
        expect(timetable.status).toBe(401);

        const listed = await request(stealth)
            .get('/api/hours')
            .query({ date })
            .set(authHeader(admin));
        expect(listed.status).toBe(200);
        expect(listed.body.closed).toBe(true);
        expect(listed.body.closedBy).toBeUndefined();
    });
});
