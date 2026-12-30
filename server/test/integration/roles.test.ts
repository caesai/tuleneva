import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import request from 'supertest';
import moment from 'moment';
import Rehearsal from '../../models/Rehearsal';
import User from '../../models/User';
import {
    connectTestDb,
    disconnectTestDb,
    clearTestDb,
    createTestApp,
    seedUser,
    authHeader,
    type TestApp,
} from '../helpers/testApp';

describe('role integration', () => {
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

    it('GET /api/users returns 403 for regular user', async () => {
        const user = await seedUser({ role: 'user' });

        const res = await request(app)
            .get('/api/users')
            .set(authHeader(user));

        expect(res.status).toBe(403);
        expect(res.body.message).toBe('Access denied');
    });

    it('GET /api/users returns 401 without token', async () => {
        const res = await request(app).get('/api/users');
        expect(res.status).toBe(401);
    });

    it('GET /api/users returns list for admin', async () => {
        const admin = await seedUser({ role: 'admin' });
        await seedUser({ role: 'guest', first_name: 'Listed' });

        const res = await request(app)
            .get('/api/users')
            .set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(Array.isArray(res.body)).toBe(true);
        expect(res.body.length).toBeGreaterThanOrEqual(2);
    });

    it('admin cannot assign super_admin', async () => {
        const admin = await seedUser({ role: 'admin' });
        const guest = await seedUser({ role: 'guest', first_name: 'Target' });

        const res = await request(app)
            .put(`/api/users/${guest._id}/role`)
            .set(authHeader(admin))
            .send({ role: 'super_admin' });

        expect(res.status).toBe(403);
    });

    it('admin cannot change own role', async () => {
        const admin = await seedUser({ role: 'admin' });

        const res = await request(app)
            .put(`/api/users/${admin._id}/role`)
            .set(authHeader(admin))
            .send({ role: 'user' });

        expect(res.status).toBe(403);
    });

    it('super_admin can promote guest to admin', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const guest = await seedUser({ role: 'guest', first_name: 'Promote' });

        const res = await request(app)
            .put(`/api/users/${guest._id}/role`)
            .set(authHeader(superAdmin))
            .send({ role: 'admin' });

        expect(res.status).toBe(200);
        expect(res.body.role).toBe('admin');
    });

    it('role change writes journal entry and GET returns it', async () => {
        const admin = await seedUser({ role: 'admin' });
        const guest = await seedUser({ role: 'guest', first_name: 'Logged' });

        const put = await request(app)
            .put(`/api/users/${guest._id}/role`)
            .set(authHeader(admin))
            .send({ role: 'user' });
        expect(put.status).toBe(200);

        const log = await request(app)
            .get(`/api/users/${guest._id}/role-log`)
            .set(authHeader(admin));
        expect(log.status).toBe(200);
        expect(log.body.entries).toHaveLength(1);
        expect(log.body.entries[0].fromRole).toBe('guest');
        expect(log.body.entries[0].toRole).toBe('user');
        expect(log.body.entries[0].actorId).toBe(String(admin._id));
    });

    it('admin cannot delete super_admin', async () => {
        const admin = await seedUser({ role: 'admin' });
        const superAdmin = await seedUser({ role: 'super_admin', first_name: 'SA' });

        const res = await request(app)
            .delete(`/api/users/${superAdmin._id}`)
            .set(authHeader(admin));

        expect(res.status).toBe(403);
    });

    it('super_admin can delete guest', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const guest = await seedUser({ role: 'guest', first_name: 'Del' });

        const res = await request(app)
            .delete(`/api/users/${guest._id}`)
            .set(authHeader(superAdmin));

        expect(res.status).toBe(200);
        expect(await User.findById(guest._id)).toBeNull();
    });

    it('GET /api/users/:id/role-log returns 403 for regular user', async () => {
        const user = await seedUser({ role: 'user' });
        const target = await seedUser({ role: 'guest', first_name: 'Target' });

        const res = await request(app)
            .get(`/api/users/${target._id}/role-log`)
            .set(authHeader(user));

        expect(res.status).toBe(403);
    });

    it('regular user gets 403 Access denied on admin user routes', async () => {
        const user = await seedUser({ role: 'user' });
        const guest = await seedUser({ role: 'guest', first_name: 'Target' });

        const role = await request(app)
            .put(`/api/users/${guest._id}/role`)
            .set(authHeader(user))
            .send({ role: 'user' });
        expect(role.status).toBe(403);
        expect(role.body.message).toBe('Access denied');

        const log = await request(app)
            .get(`/api/users/${guest._id}/role-log`)
            .set(authHeader(user));
        expect(log.status).toBe(403);
        expect(log.body.message).toBe('Access denied');

        const emailLogin = await request(app)
            .put(`/api/users/${guest._id}/email-login`)
            .set(authHeader(user))
            .send({ email: 'target@example.com', password: 'password12' });
        expect(emailLogin.status).toBe(403);
        expect(emailLogin.body.message).toBe('Access denied');

        const deleted = await request(app)
            .delete(`/api/users/${guest._id}`)
            .set(authHeader(user));
        expect(deleted.status).toBe(403);
        expect(deleted.body.message).toBe('Access denied');
    });

    it('admin role change rejects an unknown role', async () => {
        const admin = await seedUser({ role: 'admin' });
        const guest = await seedUser({ role: 'guest', first_name: 'BadRole' });

        const res = await request(app)
            .put(`/api/users/${guest._id}/role`)
            .set(authHeader(admin))
            .send({ role: 'owner' });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Invalid role provided.');
    });

    it('role-log rejects an invalid user id', async () => {
        const admin = await seedUser({ role: 'admin' });

        const res = await request(app)
            .get('/api/users/not-an-id/role-log')
            .set(authHeader(admin));

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Invalid user id.');
    });

    it('super_admin can cancel another user booking', async () => {
        const superAdmin = await seedUser({ role: 'super_admin' });
        const guest = await seedUser({ role: 'user', first_name: 'Booker' });
        const date = moment.utc().add(1, 'day').format('DD/MM/YYYY');
        const bookingDate = moment.utc(date, 'DD/MM/YYYY').startOf('day').toDate();

        await Rehearsal.create({
            date: bookingDate,
            hours: [{
                hour: '14:00',
                userId: String(guest._id),
                username: 'booker',
                band_name: 'Band',
                rehearsalType: 'rehearsal',
            }],
        });

        const res = await request(app)
            .delete('/api/cancel')
            .set(authHeader(superAdmin))
            .send({ date, hours: ['14:00'] });

        expect(res.status).toBe(200);
    });
});
