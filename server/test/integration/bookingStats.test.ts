/**
 * @file GET /api/bookings/stats: месяц Москвы, отмена и закрытый день,
 * доступ только у admin и super_admin. Аренду маршрут не пишет.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { BookingStatsResponseSchema } from '../../../shared/contracts/bookingStats';
import { bookingMonthKey } from '../../../shared/bookingStats';
import ClosedDay from '../../models/ClosedDay';
import Rehearsal from '../../models/Rehearsal';
import RentCharge from '../../models/RentCharge';
import {
    authHeader,
    clearTestDb,
    connectTestDb,
    createTestApp,
    disconnectTestDb,
    seedUser,
    type TestApp,
} from '../helpers/testApp';

describe('booking stats', () => {
    let app: TestApp;

    beforeAll(async () => {
        await connectTestDb();
        app = createTestApp();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
    });

    /**
     * Слот нового формата.
     * @param hour Час
     * @param userId Id
     * @param username Имя на слоте
     * @param rehearsalType Тип
     * @returns Элемент hours
     */
    const hourSlot = (hour: string, userId: string, username: string, rehearsalType: string) => ({
        hour,
        userId,
        username,
        band_name: 'Состав',
        userPhotoUrl: null,
        rehearsalType,
    });

    it('counts the Moscow studio month, splits types, and skips people without bookings', async () => {
        const admin = await seedUser({
            role: 'admin',
            first_name: 'Василий',
            username: 'vasya',
        });
        const anna = await seedUser({
            role: 'user',
            first_name: 'Анна',
            last_name: 'Смирнова',
            username: 'anna',
        });
        const boris = await seedUser({
            role: 'user',
            first_name: 'Борис',
            username: 'boris',
        });
        await seedUser({ role: 'user', first_name: 'Тихий', username: 'quiet' });
        const annaId = String(anna._id);
        const borisId = String(boris._id);

        await Rehearsal.create({
            date: new Date('2026-11-30T00:00:00.000Z'),
            hours: [hourSlot('23:00', annaId, 'old-anna', 'rehearsal')],
        });
        await Rehearsal.create({
            date: new Date('2026-12-01T00:00:00.000Z'),
            hours: [
                hourSlot('14:00', annaId, 'old-anna', 'rehearsal'),
                hourSlot('15:00', annaId, 'old-anna', 'rehearsal'),
                hourSlot('18:00', annaId, 'old-anna', 'recording'),
            ],
        });
        await Rehearsal.create({
            date: new Date('2026-12-31T00:00:00.000Z'),
            hours: [hourSlot('23:00', borisId, 'old-boris', 'shooting')],
        });
        await Rehearsal.create({
            date: new Date('2027-01-01T00:00:00.000Z'),
            hours: [hourSlot('12:00', annaId, 'old-anna', 'rehearsal')],
        });
        await Rehearsal.collection.insertOne({
            date: new Date('2026-12-02T00:00:00.000Z'),
            hours: {
                '12:00': {
                    status: 'BOOKED',
                    owner: 'old-anna',
                    userId: annaId,
                    rehearsalType: 'recording',
                },
                '13:00': {
                    status: 'CANCELED',
                    owner: 'old-anna',
                    userId: annaId,
                    rehearsalType: 'recording',
                },
                '14:00': { status: 'FREE' },
            },
        });
        await ClosedDay.create({
            date: new Date('2026-12-03T00:00:00.000Z'),
            note: 'выходной',
            closedBy: String(admin._id),
        });
        await ClosedDay.create({
            date: new Date('2026-12-01T00:00:00.000Z'),
            note: '',
            closedBy: String(admin._id),
        });

        const response = await request(app)
            .get('/api/bookings/stats')
            .query({ month: '2026-12' })
            .set(authHeader(admin));

        expect(response.status).toBe(200);
        expect(response.headers['cache-control']).toBe('no-store');
        const body = BookingStatsResponseSchema.parse(response.body);
        expect(body.month).toBe('2026-12');
        expect(body.hours).toBe(5);
        expect(body.sessions).toBe(4);
        expect(body.byType).toEqual([
            { type: 'rehearsal', label: 'Репетиция', hours: 2, sessions: 1 },
            { type: 'recording', label: 'Запись', hours: 2, sessions: 2 },
            { type: 'shooting', label: 'Съемка', hours: 1, sessions: 1 },
        ]);
        expect(body.members.map((member) => ({
            name: member.displayName,
            username: member.username,
            hours: member.hours,
            sessions: member.sessions,
        }))).toEqual([
            { name: 'Анна Смирнова', username: 'anna', hours: 4, sessions: 3 },
            { name: 'Борис', username: 'boris', hours: 1, sessions: 1 },
        ]);
        expect(await RentCharge.countDocuments()).toBe(0);
    });

    it('drops a cancelled slot and does not keep the day document when it was the last one', async () => {
        const admin = await seedUser({ role: 'super_admin', first_name: 'Василий' });
        const member = await seedUser({ role: 'user', first_name: 'Анна', username: 'anna' });
        const date = '15/06/2030';

        const booked = await request(app)
            .post('/api/book')
            .set(authHeader(member))
            .send({ date, hours: ['14:00', '15:00', '18:00'], rehearsalType: 'rehearsal' });
        expect(booked.status).toBe(201);

        const canceled = await request(app)
            .delete('/api/cancel')
            .set(authHeader(member))
            .send({ date, hours: ['14:00'] });
        expect(canceled.status).toBe(200);

        const response = await request(app)
            .get('/api/bookings/stats')
            .query({ month: '2030-06' })
            .set(authHeader(admin));

        expect(response.status).toBe(200);
        const body = BookingStatsResponseSchema.parse(response.body);
        expect(body.hours).toBe(2);
        expect(body.sessions).toBe(2);
        expect(body.members).toHaveLength(1);
        expect(body.members[0].displayName).toBe('Анна');

        const cleared = await request(app)
            .delete('/api/cancel')
            .set(authHeader(member))
            .send({ date, hours: ['15:00', '18:00'] });
        expect(cleared.status).toBe(200);
        expect(await Rehearsal.countDocuments()).toBe(0);

        const empty = await request(app)
            .get('/api/bookings/stats')
            .query({ month: '2030-06' })
            .set(authHeader(admin));
        expect(empty.status).toBe(200);
        expect(empty.body).toMatchObject({ hours: 0, sessions: 0, members: [] });
    });

    it('defaults to the current Moscow month and refuses everyone except admin', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const member = await seedUser({ role: 'user', first_name: 'Анна' });
        const guest = await seedUser({ role: 'guest', first_name: 'Гость' });

        const open = await request(app)
            .get('/api/bookings/stats')
            .set(authHeader(admin));
        expect(open.status).toBe(200);
        expect(open.body.month).toBe(bookingMonthKey(new Date()));

        expect((await request(app).get('/api/bookings/stats')).status).toBe(401);
        expect((await request(app).get('/api/bookings/stats').set(authHeader(member))).status).toBe(403);
        expect((await request(app).get('/api/bookings/stats').set(authHeader(guest))).status).toBe(403);
        const badMonth = await request(app)
            .get('/api/bookings/stats')
            .query({ month: '2026-13' })
            .set(authHeader(admin));
        expect(badMonth.status).toBe(400);
        expect(badMonth.body).toEqual({ message: 'Некорректный месяц' });
    });
});
