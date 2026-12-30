import { describe, it, beforeAll, afterAll, beforeEach, expect } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import {
    JWT_SECRET,
    connectTestDb,
    disconnectTestDb,
    clearTestDb,
    createTestApp,
    seedUser,
    authHeader,
    type TestApp,
} from '../helpers/testApp';

describe('session integration', () => {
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

    it('guest JWT returns session 200', async () => {
        const guest = await seedUser({ role: 'guest' });
        const res = await request(app)
            .get('/api/auth/session')
            .set(authHeader(guest));

        expect(res.status).toBe(200);
        expect(res.body.valid).toBe(true);
    });

    it('missing token is a quiet miss, not 401', async () => {
        const res = await request(app).get('/api/auth/session');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ valid: false });
    });

    it('garbage token is a quiet miss, not 403', async () => {
        const res = await request(app)
            .get('/api/auth/session')
            .set('Authorization', 'Bearer not-a-jwt');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ valid: false });
    });

    it('rejects JWT signed with wrong secret', async () => {
        const user = await seedUser({ role: 'user' });
        const forged = jwt.sign(
            { userId: user._id, role: 'super_admin' },
            'wrong-secret',
            { expiresIn: '1d' },
        );

        const res = await request(app)
            .get('/api/auth/session')
            .set({ Authorization: `Bearer ${forged}` });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ valid: false });
    });

    it('rejects unsigned JWT (alg none)', async () => {
        const user = await seedUser({ role: 'user' });
        const unsigned = jwt.sign({ userId: user._id, role: 'super_admin' }, '', { algorithm: 'none' });

        const res = await request(app)
            .get('/api/auth/session')
            .set({ Authorization: `Bearer ${unsigned}` });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ valid: false });
    });

    it('takes the role from the database, not from the token', async () => {
        const user = await seedUser({ role: 'user' });
        const token = jwt.sign(
            { userId: user._id, role: 'super_admin' },
            JWT_SECRET,
            { expiresIn: '1d' },
        );

        const res = await request(app)
            .get('/api/users')
            .set({ Authorization: `Bearer ${token}` });
        expect(res.status).toBe(403);
    });

    it('rejects expired JWT', async () => {
        const user = await seedUser({ role: 'user' });
        const expired = jwt.sign(
            { userId: user._id, role: user.role },
            JWT_SECRET,
            { expiresIn: -10 },
        );

        const res = await request(app)
            .get('/api/auth/session')
            .set({ Authorization: `Bearer ${expired}` });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ valid: false });
    });
});
