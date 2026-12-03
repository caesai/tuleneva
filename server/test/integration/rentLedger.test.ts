/**
 * @file Журнал аренды: платят только выбранные, ставка общая,
 * прошлый месяц не переписывается, участник видит только себя,
 * правки закрыты от остальных. Напоминаний в Telegram нет.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import RentCharge from '../../models/RentCharge';
import RentContributor from '../../models/RentContributor';
import {
    RentAdminResponseSchema,
    RentMeResponseSchema,
    SetRentRateResponseSchema,
} from '../../../shared/contracts/rent';
import { moscowMonthKey } from '../../../shared/rentLedger';
import {
    addContributor,
    ensureCurrentCharges,
    getAdminLedger,
    getMyLedger,
    recordPayment,
    removeContributor,
    setSharedRate,
    waiveMonth,
} from '../../rent/ledger';
import {
    authHeader,
    clearTestDb,
    connectTestDb,
    createTestApp,
    disconnectTestDb,
    seedUser,
} from '../helpers/testApp';

const dec3 = new Date('2026-12-03T09:00:00.000Z');
const dec5 = new Date('2026-12-05T20:59:00.000Z');
const dec6 = new Date('2026-12-05T21:00:00.000Z');
const nov15 = new Date('2026-11-15T09:00:00.000Z');
const jan4 = new Date('2027-01-04T09:00:00.000Z');
const feb2 = new Date('2027-02-02T09:00:00.000Z');
const feb6 = new Date('2027-02-06T09:00:00.000Z');
const mar10 = new Date('2027-03-10T09:00:00.000Z');

describe('studio rent ledger', () => {
    beforeAll(async () => {
        await connectTestDb();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
    });

    /**
     * Месяц человека в админском журнале.
     * @param ledger Журнал
     * @param userId Id
     * @param month YYYY-MM
     * @returns Месяц или undefined
     */
    const monthOf = (ledger, userId: string, month: string) => (
        ledger.contributors
            .find((person) => person.userId === userId)
            ?.months.find((entry) => entry.month === month)
    );

    it('charges only contributors, keeps historical rates, and applies the 5th', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна', username: 'anna' });
        const boris = await seedUser({ role: 'user', first_name: 'Борис', username: 'boris' });
        const guest = await seedUser({ role: 'guest', first_name: 'Гость', username: 'guest' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);
        const borisId = String(boris._id);

        await expect(addContributor({
            userId: annaId,
            actorId,
            waiveCurrentMonth: false,
            now: dec3,
        })).rejects.toMatchObject({ status: 409 });
        expect(await RentCharge.countDocuments()).toBe(0);

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: dec3 });
        await addContributor({ userId: borisId, actorId, waiveCurrentMonth: false, now: dec3 });

        const opened = await getAdminLedger(dec3);
        expect(monthOf(opened, annaId, '2026-12')).toMatchObject({
            amountDue: 10000,
            paid: 0,
            outstanding: 10000,
            status: 'unpaid',
            overdue: false,
            dueOn: '2026-12-05',
        });
        expect(monthOf(opened, borisId, '2026-12')?.amountDue).toBe(10000);
        expect(opened.contributors.map((person) => person.userId)).not.toContain(String(guest._id));
        expect(await RentCharge.countDocuments({ userId: String(guest._id) })).toBe(0);
        expect(await RentCharge.distinct('month')).toEqual(['2026-12']);

        const onTheFifth = await getAdminLedger(dec5);
        expect(monthOf(onTheFifth, annaId, '2026-12')).toMatchObject({
            status: 'unpaid',
            overdue: false,
        });
        const afterTheFifth = await getAdminLedger(dec6);
        expect(monthOf(afterTheFifth, annaId, '2026-12')).toMatchObject({
            status: 'unpaid',
            overdue: true,
        });

        await recordPayment({
            userId: annaId,
            month: '2026-12',
            amountRubles: 4000,
            actorId,
            now: dec3,
        });
        const partial = await getAdminLedger(dec3);
        expect(monthOf(partial, annaId, '2026-12')).toMatchObject({
            status: 'partial',
            overdue: false,
            paid: 4000,
            outstanding: 6000,
            amountDue: 10000,
        });
        expect(monthOf(await getAdminLedger(dec6), annaId, '2026-12')).toMatchObject({
            status: 'partial',
            overdue: true,
            outstanding: 6000,
        });
        await expect(recordPayment({
            userId: annaId,
            month: '2026-12',
            amountRubles: 6001,
            actorId,
            now: dec3,
        })).rejects.toMatchObject({ status: 409 });
        expect(monthOf(await getAdminLedger(dec3), annaId, '2026-12')?.paid).toBe(4000);

        await recordPayment({
            userId: annaId,
            month: '2026-12',
            amountRubles: 6000,
            actorId,
            now: dec6,
        });
        expect(monthOf(await getAdminLedger(dec6), annaId, '2026-12')).toMatchObject({
            status: 'paid',
            overdue: false,
            outstanding: 0,
            paid: 10000,
        });

        await waiveMonth({ userId: borisId, month: '2026-12', actorId, now: dec6 });
        const waived = monthOf(await getAdminLedger(dec6), borisId, '2026-12');
        expect(waived).toMatchObject({
            status: 'waived',
            overdue: false,
            outstanding: 0,
            amountDue: 10000,
            paid: 0,
        });
        await expect(recordPayment({
            userId: borisId,
            month: '2026-12',
            amountRubles: 1000,
            actorId,
            now: dec6,
        })).rejects.toMatchObject({ status: 409 });

        const january = await getAdminLedger(jan4);
        expect(monthOf(january, annaId, '2027-01')).toMatchObject({
            amountDue: 10000,
            status: 'unpaid',
            overdue: false,
        });
        expect(monthOf(january, annaId, '2026-12')).toMatchObject({
            amountDue: 10000,
            status: 'paid',
            overdue: false,
        });
        expect(monthOf(january, borisId, '2026-12')?.amountDue).toBe(10000);
        expect(monthOf(january, borisId, '2027-01')?.amountDue).toBe(10000);

        const nextRate = await setSharedRate({
            amountRubles: 15000,
            effectiveMonth: '2027-02',
            setBy: actorId,
            now: jan4,
        });
        expect(nextRate.updatedCharges).toBe(0);
        expect(monthOf(nextRate.ledger, annaId, '2027-01')?.amountDue).toBe(10000);
        expect(monthOf(nextRate.ledger, annaId, '2026-12')?.amountDue).toBe(10000);

        const february = await getAdminLedger(feb2);
        expect(monthOf(february, annaId, '2027-02')).toMatchObject({
            amountDue: 15000,
            status: 'unpaid',
            overdue: false,
        });
        expect(monthOf(february, borisId, '2027-02')?.amountDue).toBe(15000);
        expect(monthOf(february, annaId, '2027-01')?.amountDue).toBe(10000);

        const raised = await setSharedRate({
            amountRubles: 20000,
            effectiveMonth: '2027-02',
            setBy: actorId,
            now: feb2,
        });
        expect(raised.updatedCharges).toBe(2);
        expect(monthOf(raised.ledger, annaId, '2027-02')?.amountDue).toBe(20000);
        expect(monthOf(raised.ledger, annaId, '2026-12')?.amountDue).toBe(10000);

        await recordPayment({
            userId: annaId,
            month: '2027-02',
            amountRubles: 5000,
            actorId,
            now: feb2,
        });
        const kept = await setSharedRate({
            amountRubles: 22000,
            effectiveMonth: '2027-02',
            setBy: actorId,
            now: feb2,
        });
        expect(kept.keptCharges).toBe(1);
        expect(kept.updatedCharges).toBe(1);
        expect(monthOf(kept.ledger, annaId, '2027-02')?.amountDue).toBe(20000);
        expect(monthOf(kept.ledger, borisId, '2027-02')?.amountDue).toBe(22000);

        expect(monthOf(await getAdminLedger(feb6), borisId, '2027-02')).toMatchObject({
            status: 'unpaid',
            overdue: true,
            amountDue: 22000,
        });

        await removeContributor(annaId, feb6);
        expect(await ensureCurrentCharges(mar10)).toBe(1);
        const march = await getAdminLedger(mar10);
        expect(monthOf(march, annaId, '2027-03')).toBeUndefined();
        expect(monthOf(march, borisId, '2027-03')?.amountDue).toBe(22000);
        expect(monthOf(march, annaId, '2026-12')?.amountDue).toBe(10000);

        await addContributor({
            userId: annaId,
            actorId,
            waiveCurrentMonth: true,
            now: mar10,
        });
        const returned = await getAdminLedger(mar10);
        expect(monthOf(returned, annaId, '2027-03')).toMatchObject({
            status: 'waived',
            outstanding: 0,
            amountDue: 22000,
        });
        expect(monthOf(returned, annaId, '2027-01')?.month).toBe('2027-01');
        expect(returned.contributors.find((person) => person.userId === annaId)?.months.map((entry) => entry.month))
            .toEqual(['2027-03', '2027-02', '2027-01', '2026-12']);

        const own = await getMyLedger(annaId, mar10);
        expect(own.contributor).toBe(true);
        expect(JSON.stringify(own)).not.toContain('Борис');
        expect(JSON.stringify(own)).not.toContain(borisId);
        expect(JSON.stringify(own)).not.toContain(actorId);
        expect(own.months.every((entry) => entry.payments.every((payment) => !('recordedBy' in payment)))).toBe(true);

        const stranger = await getMyLedger(String(guest._id), mar10);
        expect(stranger).toMatchObject({ contributor: false, rate: null, months: [] });
        expect(JSON.stringify(stranger)).not.toContain('10000');
        expect(JSON.stringify(stranger)).not.toContain('Анна');

        await expect(setSharedRate({
            amountRubles: 9000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: mar10,
        })).rejects.toMatchObject({ status: 400 });
        expect(monthOf(await getAdminLedger(mar10), annaId, '2026-12')?.amountDue).toBe(10000);
    });

    it('does not open a month before December 2026', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        await expect(setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-11',
            setBy: String(admin._id),
            now: nov15,
        })).rejects.toMatchObject({ status: 400 });

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: String(admin._id),
            now: nov15,
        });
        await addContributor({
            userId: String(anna._id),
            actorId: String(admin._id),
            waiveCurrentMonth: false,
            now: nov15,
        });
        expect(await RentCharge.countDocuments()).toBe(0);
        expect(await RentContributor.countDocuments({ active: true })).toBe(1);

        expect(await ensureCurrentCharges(dec3)).toBe(1);
        const charges = await RentCharge.find().lean();
        expect(charges.map((charge) => charge.month)).toEqual(['2026-12']);
        expect(charges[0].amountDue).toBe(10000);
    });

    it('serves a private member view and rejects everyone except admin', async () => {
        const notifyUser = vi.fn(async () => {});
        const notifyAdmins = vi.fn(async () => {});
        const app = createTestApp({ notifyUser, notifyAdmins });
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const superAdmin = await seedUser({ role: 'super_admin', first_name: 'Супер' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна', username: 'anna' });
        const boris = await seedUser({ role: 'user', first_name: 'Борис', username: 'boris' });
        const guest = await seedUser({ role: 'guest', first_name: 'Гость' });
        const month = moscowMonthKey(new Date());
        const effective = month < '2026-12' ? '2026-12' : month;

        const deniedRate = await request(app)
            .put('/api/rent/admin/rate')
            .set(authHeader(anna))
            .send({ amountRubles: 12345, effectiveMonth: effective });
        expect(deniedRate.status).toBe(403);
        expect((await request(app)
            .put('/api/rent/admin/rate')
            .set(authHeader(guest))
            .send({ amountRubles: 12345, effectiveMonth: effective })).status).toBe(403);
        expect((await request(app)
            .put('/api/rent/admin/rate')
            .send({ amountRubles: 12345, effectiveMonth: effective })).status).toBe(401);
        expect((await request(app).get('/api/rent/admin').set(authHeader(anna))).status).toBe(403);

        const saved = await request(app)
            .put('/api/rent/admin/rate')
            .set(authHeader(admin))
            .send({ amountRubles: 12345, effectiveMonth: effective });
        expect(saved.status).toBe(200);
        expect(() => SetRentRateResponseSchema.parse(saved.body)).not.toThrow();

        const added = await request(app)
            .post('/api/rent/admin/contributors')
            .set(authHeader(superAdmin))
            .send({ userId: String(anna._id) });
        expect(added.status).toBe(201);
        expect(() => RentAdminResponseSchema.parse(added.body)).not.toThrow();
        await request(app)
            .post('/api/rent/admin/contributors')
            .set(authHeader(admin))
            .send({ userId: String(boris._id) });

        const duplicate = await request(app)
            .post('/api/rent/admin/contributors')
            .set(authHeader(admin))
            .send({ userId: String(anna._id) });
        expect(duplicate.status).toBe(409);

        const mine = await request(app).get('/api/rent/me').set(authHeader(anna));
        expect(mine.status).toBe(200);
        expect(() => RentMeResponseSchema.parse(mine.body)).not.toThrow();
        expect(mine.body.contributor).toBe(true);
        expect(mine.body.months.map((entry) => entry.month)).toEqual(
            month < '2026-12' ? [] : [month],
        );
        if (month >= '2026-12') {
            expect(mine.body.months[0].amountDue).toBe(12345);
            expect(mine.body.months[0].dueOn).toBe(`${month}-05`);
        }
        const mineJson = JSON.stringify(mine.body);
        expect(mineJson).not.toContain('Борис');
        expect(mineJson).not.toContain(String(boris._id));
        expect(mineJson).not.toContain(String(admin._id));
        expect(mineJson).not.toContain('recordedBy');

        const otherQuery = await request(app)
            .get('/api/rent/me')
            .query({ userId: String(boris._id) })
            .set(authHeader(anna));
        expect(otherQuery.body.months.every((entry) => entry.amountDue === mine.body.months[0]?.amountDue || mine.body.months.length === 0)).toBe(true);
        expect(JSON.stringify(otherQuery.body)).not.toContain('Борис');

        const stranger = await request(app).get('/api/rent/me').set(authHeader(guest));
        expect(stranger.body).toMatchObject({ contributor: false, active: false, rate: null, months: [] });
        expect(JSON.stringify(stranger.body)).not.toContain('12345');
        expect(JSON.stringify(stranger.body)).not.toContain('Анна');

        const payPath = `/api/rent/admin/charges/${anna._id}/${month}/payments`;
        expect((await request(app).post(payPath).set(authHeader(anna)).send({ amountRubles: 1 })).status).toBe(403);
        expect((await request(app).post(payPath).send({ amountRubles: 1 })).status).toBe(401);

        if (month >= '2026-12') {
            const partial = await request(app)
                .post(payPath)
                .set(authHeader(admin))
                .send({ amountRubles: 1000 });
            expect(partial.status).toBe(200);
            const annaRow = partial.body.contributors.find((person) => person.userId === String(anna._id));
            expect(annaRow.months[0]).toMatchObject({ paid: 1000, outstanding: 11345, status: 'partial' });
            expect(JSON.stringify(annaRow.months[0])).not.toContain('recordedBy');

            const tooMuch = await request(app)
                .post(payPath)
                .set(authHeader(admin))
                .send({ amountRubles: 20000 });
            expect(tooMuch.status).toBe(409);

            const coins = await request(app)
                .post(payPath)
                .set(authHeader(admin))
                .send({ amountRubles: 10.5, note: 'cash' });
            expect(coins.status).toBe(400);

            const waive = await request(app)
                .post(`/api/rent/admin/charges/${boris._id}/${month}/waive`)
                .set(authHeader(admin))
                .send({});
            expect(waive.status).toBe(200);
            const borisRow = waive.body.contributors.find((person) => person.userId === String(boris._id));
            expect(borisRow.months[0]).toMatchObject({ status: 'waived', outstanding: 0, amountDue: 12345 });

            const removed = await request(app)
                .delete(`/api/rent/admin/contributors/${anna._id}`)
                .set(authHeader(anna));
            expect(removed.status).toBe(403);
        }

        expect(notifyUser).not.toHaveBeenCalled();
        expect(notifyAdmins).not.toHaveBeenCalled();

        await RentCharge.init();
        const indexes = await RentCharge.collection.indexes();
        expect(indexes.some((index) => index.unique === true && index.key?.userId === 1 && index.key?.month === 1)).toBe(true);
    });

    it('stops future charges when the user is deleted and keeps the open month', async () => {
        const app = createTestApp();
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const month = moscowMonthKey(new Date());
        const effective = month < '2026-12' ? '2026-12' : month;
        await request(app)
            .put('/api/rent/admin/rate')
            .set(authHeader(admin))
            .send({ amountRubles: 8000, effectiveMonth: effective });
        await request(app)
            .post('/api/rent/admin/contributors')
            .set(authHeader(admin))
            .send({ userId: String(anna._id) });

        const deleted = await request(app)
            .delete(`/api/users/${anna._id}`)
            .set(authHeader(admin));
        expect(deleted.status).toBe(200);

        const ledger = await getAdminLedger(new Date());
        const row = ledger.contributors.find((person) => person.userId === String(anna._id));
        expect(row).toMatchObject({ active: false, deleted: true, displayName: 'Анна' });
        const before = await RentCharge.countDocuments({ userId: String(anna._id) });
        await ensureCurrentCharges(shiftMonthAfter(month));
        expect(await RentCharge.countDocuments({ userId: String(anna._id) })).toBe(before);
    });
});

/**
 * Месяц строго после ключа, 10-е число в UTC, чтобы Москва была в том же месяце.
 * @param month YYYY-MM
 * @returns Дата в следующем месяце
 */
const shiftMonthAfter = (month: string): Date => {
    const [year, mon] = month.split('-').map(Number);
    return new Date(Date.UTC(year, mon, 10, 9, 0, 0));
};
