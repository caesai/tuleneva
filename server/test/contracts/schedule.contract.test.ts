/**
 * @file Ответы закрытого дня совпадают с Zod-контрактом.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
    ClosedDayBookRejectionSchema,
    CloseStudioDayResponseSchema,
    DayHoursResponseSchema,
    ReopenStudioDayResponseSchema,
    TimetableResponseSchema,
} from '../../../shared/contracts/schedule';
import {
    authHeader,
    clearTestDb,
    connectTestDb,
    createTestApp,
    disconnectTestDb,
    seedUser,
    type TestApp,
} from '../helpers/testApp';

describe('schedule API contracts', () => {
    let app: TestApp;
    const date = '15/06/2030';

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

    it('close, hours, timetable, rejected book and reopen match the schemas', async () => {
        const admin = await seedUser({ role: 'admin' });
        const member = await seedUser({ role: 'user' });
        const book = await request(app)
            .post('/api/book')
            .set(authHeader(member))
            .send({ date, hours: ['14:00'], rehearsalType: 'rehearsal' });
        expect(book.status).toBe(201);

        const closed = await request(app)
            .post('/api/closed-days')
            .set(authHeader(admin))
            .send({ date, note: 'ремонт', notify: false });
        expect(closed.status).toBe(200);
        expect(() => CloseStudioDayResponseSchema.parse(closed.body)).not.toThrow();

        const hours = await request(app).get('/api/hours').query({ date });
        expect(hours.status).toBe(200);
        expect(() => DayHoursResponseSchema.parse(hours.body)).not.toThrow();

        const month = await request(app).get('/api/timetable').query({ date });
        expect(month.status).toBe(200);
        expect(() => TimetableResponseSchema.parse(month.body)).not.toThrow();

        const rejected = await request(app)
            .post('/api/book')
            .set(authHeader(member))
            .send({ date, hours: ['15:00'], rehearsalType: 'rehearsal' });
        expect(rejected.status).toBe(409);
        expect(() => ClosedDayBookRejectionSchema.parse(rejected.body)).not.toThrow();

        const reopened = await request(app)
            .delete('/api/closed-days')
            .set(authHeader(admin))
            .send({ date });
        expect(reopened.status).toBe(200);
        expect(() => ReopenStudioDayResponseSchema.parse(reopened.body)).not.toThrow();
    });
});
