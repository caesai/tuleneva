/**
 * @file Журнал аренды: платят только выбранные, ставка общая,
 * прошлый месяц не переписывается, участник видит только себя,
 * правки закрыты от остальных. Напоминаний в Telegram нет.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import RentCharge from '../../models/RentCharge';
import RentContributor from '../../models/RentContributor';
import RentRate from '../../models/RentRate';
import RentSkippedMonth from '../../models/RentSkippedMonth';
import RentTarget from '../../models/RentTarget';
import RentIncome from '../../models/RentIncome';
import {
    RentAdminResponseSchema,
    RentMeResponseSchema,
    SetRentRateResponseSchema,
} from '../../../shared/contracts/rent';
import { moscowMonthKey } from '../../../shared/rentLedger';
import {
    addContributor,
    deleteChargeMonth,
    deletePayment,
    ensureCurrentCharges,
    getAdminLedger,
    getMyLedger,
    deleteIncome,
    parseRentPaidOn,
    recordMovement,
    recordPayment,
    removeContributor,
    resetLedger,
    setSharedRate,
    setStudioTarget,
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

    it('totals the current month and keeps the studio target that was in force', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const boris = await seedUser({ role: 'user', first_name: 'Борис' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);
        const borisId = String(boris._id);

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: dec3 });
        await addContributor({ userId: borisId, actorId, waiveCurrentMonth: false, now: dec3 });
        const beforeTarget = await getAdminLedger(dec3);
        expect(beforeTarget.target).toBeNull();
        expect(beforeTarget.targets).toEqual([]);
        expect(beforeTarget.summary).toMatchObject({
            month: '2026-12',
            billed: 20000,
            paid: 0,
            outstanding: 20000,
            overdue: 0,
            targetRubles: null,
            billedGap: null,
            paidGap: null,
        });

        await setStudioTarget({
            amountRubles: 50000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await recordPayment({
            userId: annaId,
            month: '2026-12',
            amountRubles: 4000,
            actorId,
            now: dec3,
        });
        expect((await getAdminLedger(dec3)).summary).toEqual({
            month: '2026-12',
            billed: 20000,
            paid: 4000,
            outstanding: 16000,
            overdue: 0,
            targetRubles: 50000,
            billedGap: 30000,
            paidGap: 46000,
            income: 4000,
            stillNeeded: 46000,
        });
        expect(monthOf(await getAdminLedger(dec3), annaId, '2026-12')?.amountDue).toBe(10000);
        expect((await getAdminLedger(dec6)).summary).toMatchObject({
            outstanding: 16000,
            overdue: 16000,
            targetRubles: 50000,
        });

        await waiveMonth({ userId: borisId, month: '2026-12', actorId, now: dec6 });
        expect((await getAdminLedger(dec6)).summary).toMatchObject({
            billed: 20000,
            paid: 4000,
            outstanding: 6000,
            overdue: 6000,
        });

        await setStudioTarget({
            amountRubles: 70000,
            effectiveMonth: '2027-02',
            setBy: actorId,
            now: jan4,
        });
        const january = await getAdminLedger(jan4);
        expect(january.summary).toMatchObject({ month: '2027-01', targetRubles: 50000 });
        expect(january.targets.map((target) => target.effectiveMonth)).toEqual(['2026-12', '2027-02']);
        expect(monthOf(january, annaId, '2027-01')?.amountDue).toBe(10000);

        const february = await getAdminLedger(feb2);
        expect(february.summary).toMatchObject({ month: '2027-02', targetRubles: 70000, billed: 20000 });
        await expect(setStudioTarget({
            amountRubles: 9000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: feb2,
        })).rejects.toMatchObject({ status: 400 });
        expect((await getAdminLedger(feb2)).targets
            .find((target) => target.effectiveMonth === '2026-12')?.amountRubles).toBe(50000);

        const own = await getMyLedger(annaId, feb2);
        expect(own).not.toHaveProperty('summary');
        expect(own).not.toHaveProperty('target');
        expect(own).not.toHaveProperty('targets');
        expect(own.months.every((entry) => entry.amountDue !== 50000 && entry.amountDue !== 70000)).toBe(true);
        expect(own.rate?.amountRubles).toBe(10000);

        await RentTarget.init();
        const indexes = await RentTarget.collection.indexes();
        expect(indexes.some((index) => index.unique === true && index.key?.effectiveMonth === 1)).toBe(true);
    });

    it('removes one payment and recomputes a partial, paid, or waived month', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const boris = await seedUser({ role: 'user', first_name: 'Борис' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);
        const borisId = String(boris._id);

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: dec3 });
        await addContributor({ userId: borisId, actorId, waiveCurrentMonth: false, now: dec3 });
        await recordPayment({
            userId: annaId,
            month: '2026-12',
            amountRubles: 4000,
            actorId,
            now: dec3,
        });
        const paid = await recordPayment({
            userId: annaId,
            month: '2026-12',
            amountRubles: 6000,
            actorId,
            now: dec6,
        });
        const full = monthOf(paid, annaId, '2026-12');
        const first = full?.payments.find((payment) => payment.amountRubles === 4000);
        const second = full?.payments.find((payment) => payment.amountRubles === 6000);
        expect(first?.id).toMatch(/^[a-f\d]{24}$/i);
        expect(second?.id).toMatch(/^[a-f\d]{24}$/i);

        const afterFirst = await deletePayment({
            userId: annaId,
            month: '2026-12',
            paymentId: first?.id ?? '',
            now: dec6,
        });
        expect(monthOf(afterFirst, annaId, '2026-12')).toMatchObject({
            paid: 6000,
            outstanding: 4000,
            status: 'partial',
            overdue: true,
            amountDue: 10000,
        });
        expect(monthOf(afterFirst, annaId, '2026-12')?.payments.map((payment) => payment.amountRubles)).toEqual([6000]);

        const afterSecond = await deletePayment({
            userId: annaId,
            month: '2026-12',
            paymentId: second?.id ?? '',
            now: dec6,
        });
        expect(monthOf(afterSecond, annaId, '2026-12')).toMatchObject({
            paid: 0,
            outstanding: 10000,
            status: 'unpaid',
            overdue: true,
        });
        await expect(deletePayment({
            userId: annaId,
            month: '2026-12',
            paymentId: first?.id ?? '',
            now: dec6,
        })).rejects.toMatchObject({ status: 404 });

        await recordPayment({
            userId: borisId,
            month: '2026-12',
            amountRubles: 3000,
            actorId,
            now: dec6,
        });
        await waiveMonth({ userId: borisId, month: '2026-12', actorId, now: dec6 });
        const waived = monthOf(await getAdminLedger(dec6), borisId, '2026-12');
        const waivedPayment = waived?.payments[0];
        const afterWaived = await deletePayment({
            userId: borisId,
            month: '2026-12',
            paymentId: waivedPayment?.id ?? '',
            now: dec6,
        });
        expect(monthOf(afterWaived, borisId, '2026-12')).toMatchObject({
            status: 'waived',
            paid: 0,
            outstanding: 0,
            amountDue: 10000,
            overdue: false,
        });
    });

    it('does not recreate a deleted current month and still opens the next one', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const boris = await seedUser({ role: 'user', first_name: 'Борис' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);
        const borisId = String(boris._id);

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: dec3 });
        await addContributor({ userId: borisId, actorId, waiveCurrentMonth: false, now: dec3 });

        const removed = await deleteChargeMonth({ userId: annaId, month: '2026-12', now: dec3 });
        expect(monthOf(removed, annaId, '2026-12')).toBeUndefined();
        expect(monthOf(removed, borisId, '2026-12')?.amountDue).toBe(10000);
        expect(removed.contributors.find((person) => person.userId === annaId)?.active).toBe(true);
        expect(removed.summary).toMatchObject({ billed: 10000, paid: 0, outstanding: 10000 });

        const again = await getAdminLedger(dec6);
        expect(monthOf(again, annaId, '2026-12')).toBeUndefined();
        expect(await RentCharge.countDocuments({ userId: annaId })).toBe(0);
        const own = await getMyLedger(annaId, dec6);
        expect(own.active).toBe(true);
        expect(own.months.map((entry) => entry.month)).not.toContain('2026-12');

        const january = await getAdminLedger(jan4);
        expect(monthOf(january, annaId, '2026-12')).toBeUndefined();
        expect(monthOf(january, annaId, '2027-01')).toMatchObject({ amountDue: 10000, status: 'unpaid' });
        expect(monthOf(january, borisId, '2026-12')?.amountDue).toBe(10000);

        await RentSkippedMonth.init();
        const indexes = await RentSkippedMonth.collection.indexes();
        expect(indexes.some((index) => index.unique === true && index.key?.userId === 1 && index.key?.month === 1)).toBe(true);
    });

    it('keeps history or erases it without reopening months', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const boris = await seedUser({ role: 'user', first_name: 'Борис' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);
        const borisId = String(boris._id);

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: dec3 });
        await addContributor({ userId: borisId, actorId, waiveCurrentMonth: false, now: dec3 });
        await recordPayment({
            userId: annaId,
            month: '2026-12',
            amountRubles: 4000,
            actorId,
            now: dec3,
        });

        const kept = await removeContributor(annaId, dec6, false);
        expect(kept.contributors.find((person) => person.userId === annaId)?.active).toBe(false);
        expect(monthOf(kept, annaId, '2026-12')?.paid).toBe(4000);
        expect(monthOf(await getAdminLedger(jan4), annaId, '2027-01')).toBeUndefined();
        expect(monthOf(await getAdminLedger(jan4), annaId, '2026-12')?.paid).toBe(4000);

        await deleteChargeMonth({ userId: borisId, month: '2026-12', now: dec6 });
        const erased = await removeContributor(borisId, dec6, true);
        expect(erased.contributors.find((person) => person.userId === borisId)).toMatchObject({
            active: false,
            months: [],
        });
        expect(await RentCharge.countDocuments({ userId: borisId })).toBe(0);
        expect(await RentSkippedMonth.countDocuments({ userId: borisId })).toBe(0);
        expect(await getMyLedger(borisId, jan4)).toMatchObject({
            contributor: false,
            active: false,
            months: [],
        });
        await ensureCurrentCharges(jan4);
        expect(await RentCharge.countDocuments({ userId: borisId })).toBe(0);
        expect(await RentCharge.countDocuments({ userId: annaId, month: '2027-01' })).toBe(0);

        await addContributor({ userId: borisId, actorId, waiveCurrentMonth: false, now: jan4 });
        const back = await getAdminLedger(jan4);
        expect(monthOf(back, borisId, '2027-01')).toMatchObject({ amountDue: 10000, status: 'unpaid' });
        expect(monthOf(back, borisId, '2026-12')).toBeUndefined();
    });

    it('resets charges and the contributor list and keeps the rate and target', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await setStudioTarget({
            amountRubles: 50000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: dec3 });
        await recordPayment({
            userId: annaId,
            month: '2026-12',
            amountRubles: 1000,
            actorId,
            now: dec3,
        });
        await deleteChargeMonth({ userId: annaId, month: '2026-12', now: dec3 });

        const cleared = await resetLedger(dec6);
        expect(cleared.contributors).toEqual([]);
        expect(cleared.summary).toMatchObject({
            billed: 0,
            paid: 0,
            outstanding: 0,
            overdue: 0,
            targetRubles: 50000,
            billedGap: 50000,
            paidGap: 50000,
        });
        expect(cleared.rate?.amountRubles).toBe(10000);
        expect(cleared.target?.amountRubles).toBe(50000);
        expect(await RentCharge.countDocuments()).toBe(0);
        expect(await RentContributor.countDocuments()).toBe(0);
        expect(await RentSkippedMonth.countDocuments()).toBe(0);
        expect(await RentRate.countDocuments()).toBe(1);
        expect(await RentTarget.countDocuments()).toBe(1);

        const again = await getAdminLedger(jan4);
        expect(await RentCharge.countDocuments()).toBe(0);
        expect(again.summary.billed).toBe(0);
        expect(again.target?.amountRubles).toBe(50000);
        expect(await getMyLedger(annaId, dec6)).toMatchObject({
            contributor: false,
            active: false,
            months: [],
        });

        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: jan4 });
        expect(monthOf(await getAdminLedger(jan4), annaId, '2027-01')).toMatchObject({
            amountDue: 10000,
            status: 'unpaid',
        });
        expect(await RentCharge.countDocuments({ userId: annaId, month: '2026-12' })).toBe(0);
    });

    it('lets only an admin set the target, delete, and reset', async () => {
        const app = createTestApp();
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const superAdmin = await seedUser({ role: 'super_admin', first_name: 'Супер' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const month = moscowMonthKey(new Date());
        const effective = month < '2026-12' ? '2026-12' : month;
        const targetBody = { amountRubles: 50000, effectiveMonth: effective };
        const annaId = String(anna._id);

        expect((await request(app)
            .put('/api/rent/admin/target')
            .set(authHeader(anna))
            .send(targetBody)).status).toBe(403);
        expect((await request(app)
            .put('/api/rent/admin/target')
            .send(targetBody)).status).toBe(401);
        expect((await request(app)
            .post('/api/rent/admin/reset')
            .set(authHeader(anna))
            .send({ confirm: true })).status).toBe(403);
        expect((await request(app)
            .post('/api/rent/admin/reset')
            .set(authHeader(admin))
            .send({})).status).toBe(400);

        expect((await request(app)
            .put('/api/rent/admin/rate')
            .set(authHeader(admin))
            .send({ amountRubles: 10000, effectiveMonth: effective })).status).toBe(200);

        const savedTarget = await request(app)
            .put('/api/rent/admin/target')
            .set(authHeader(admin))
            .send(targetBody);
        expect(savedTarget.status).toBe(200);
        expect(() => RentAdminResponseSchema.parse(savedTarget.body)).not.toThrow();
        expect(savedTarget.body.target.amountRubles).toBe(50000);
        expect(savedTarget.body.summary.targetRubles).toBe(month < '2026-12' ? null : 50000);

        await request(app)
            .post('/api/rent/admin/contributors')
            .set(authHeader(admin))
            .send({ userId: annaId });

        if (month >= '2026-12') {
            const pay = await request(app)
                .post(`/api/rent/admin/charges/${annaId}/${month}/payments`)
                .set(authHeader(admin))
                .send({ amountRubles: 2500 });
            expect(pay.status).toBe(200);
            const paymentId = pay.body.contributors
                .find((person) => person.userId === annaId)
                .months[0].payments[0].id as string;

            expect((await request(app)
                .delete(`/api/rent/admin/charges/${annaId}/${month}/payments/${paymentId}`)
                .set(authHeader(anna))).status).toBe(403);
            const deletedPay = await request(app)
                .delete(`/api/rent/admin/charges/${annaId}/${month}/payments/${paymentId}`)
                .set(authHeader(admin));
            expect(deletedPay.status).toBe(200);
            expect(deletedPay.body.contributors.find((person) => person.userId === annaId).months[0]).toMatchObject({
                paid: 0,
                outstanding: 10000,
                status: 'unpaid',
            });

            expect((await request(app)
                .delete(`/api/rent/admin/charges/${annaId}/${month}`)
                .set(authHeader(anna))).status).toBe(403);
            const deletedMonth = await request(app)
                .delete(`/api/rent/admin/charges/${annaId}/${month}`)
                .set(authHeader(admin));
            expect(deletedMonth.status).toBe(200);
            expect(deletedMonth.body.contributors.find((person) => person.userId === annaId).months).toEqual([]);

            const reread = await request(app).get('/api/rent/admin').set(authHeader(admin));
            expect(reread.body.contributors.find((person) => person.userId === annaId).months).toEqual([]);
            expect(reread.body.summary.billed).toBe(0);

            const mine = await request(app).get('/api/rent/me').set(authHeader(anna));
            expect(mine.body.months).toEqual([]);
            expect(mine.body.summary).toBeUndefined();
            expect(mine.body.target).toBeUndefined();
            expect(mine.body.rate?.amountRubles).toBe(10000);
        }

        const erased = await request(app)
            .delete(`/api/rent/admin/contributors/${annaId}`)
            .set(authHeader(admin))
            .send({ eraseHistory: true });
        expect(erased.status).toBe(200);
        expect(erased.body.contributors.find((person) => person.userId === annaId)).toMatchObject({ active: false });

        const reset = await request(app)
            .post('/api/rent/admin/reset')
            .set(authHeader(superAdmin))
            .send({ confirm: true });
        expect(reset.status).toBe(200);
        expect(reset.body.contributors).toEqual([]);
        expect(reset.body.rate.amountRubles).toBe(10000);
        expect(reset.body.target.amountRubles).toBe(50000);

        const after = await request(app).get('/api/rent/admin').set(authHeader(admin));
        expect(after.body.contributors).toEqual([]);
        expect(await RentCharge.countDocuments()).toBe(0);
        expect(await RentContributor.countDocuments()).toBe(0);
    });

    it('counts off-list money toward the target and credits an open charge', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const guest = await seedUser({ role: 'guest', first_name: 'Гость' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);
        const guestId = String(guest._id);

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await setStudioTarget({
            amountRubles: 50000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: dec3 });

        const offList = await recordMovement({
            month: '2026-12',
            amountRubles: 20000,
            actorId,
            now: dec3,
            payerName: 'Пётр',
            note: 'перевод',
            paidOn: new Date('2026-12-02T15:00:00.000Z'),
        });
        expect(offList.summary).toMatchObject({
            paid: 0,
            billed: 10000,
            income: 20000,
            stillNeeded: 30000,
            targetRubles: 50000,
        });
        expect(offList.payments).toEqual([
            expect.objectContaining({
                source: 'income',
                payerName: 'Пётр',
                amountRubles: 20000,
                userId: null,
                note: 'перевод',
                month: '2026-12',
                paidOn: '2026-12-02T15:00:00.000Z',
            }),
        ]);
        expect(monthOf(offList, annaId, '2026-12')).toMatchObject({ paid: 0, outstanding: 10000 });
        expect(await RentCharge.countDocuments()).toBe(1);
        expect(await RentIncome.countDocuments()).toBe(1);

        const guestPay = await recordMovement({
            month: '2026-12',
            amountRubles: 3000,
            actorId,
            now: dec3,
            userId: guestId,
        });
        expect(await RentCharge.countDocuments({ userId: guestId })).toBe(0);
        expect(await RentContributor.countDocuments({ userId: guestId })).toBe(0);
        expect(guestPay.summary.income).toBe(23000);
        expect(guestPay.payments.find((row) => row.userId === guestId)).toMatchObject({
            source: 'income',
            payerName: 'Гость',
            amountRubles: 3000,
        });
        const guestOwn = await getMyLedger(guestId, dec3);
        expect(guestOwn).toMatchObject({ contributor: false, months: [] });
        expect(guestOwn).not.toHaveProperty('payments');
        expect(() => RentMeResponseSchema.parse(guestOwn)).not.toThrow();

        await expect(recordMovement({
            month: '2026-12',
            amountRubles: 10001,
            actorId,
            now: dec3,
            userId: annaId,
        })).rejects.toMatchObject({ status: 409 });
        expect(await RentIncome.countDocuments({ userId: annaId })).toBe(0);
        expect(monthOf(await getAdminLedger(dec3), annaId, '2026-12')).toMatchObject({ paid: 0, status: 'unpaid' });

        const credited = await recordMovement({
            month: '2026-12',
            amountRubles: 4000,
            actorId,
            now: dec6,
            userId: annaId,
            note: 'часть',
        });
        expect(monthOf(credited, annaId, '2026-12')).toMatchObject({
            paid: 4000,
            outstanding: 6000,
            status: 'partial',
        });
        expect(credited.summary).toMatchObject({ paid: 4000, income: 27000, stillNeeded: 23000 });
        expect(credited.payments.find((row) => row.userId === annaId)).toMatchObject({
            source: 'charge',
            note: 'часть',
            amountRubles: 4000,
            month: '2026-12',
        });
        expect(await RentIncome.countDocuments({ userId: annaId })).toBe(0);

        const own = await getMyLedger(annaId, dec6);
        expect(() => RentMeResponseSchema.parse(own)).not.toThrow();
        expect(own).not.toHaveProperty('payments');
        expect(own).not.toHaveProperty('summary');
        expect(own.months[0]?.payments[0]).toMatchObject({ amountRubles: 4000 });
        expect(own.months[0]?.payments[0]).not.toHaveProperty('note');
        expect(JSON.stringify(own)).not.toContain('Пётр');
        expect(JSON.stringify(own)).not.toContain('Гость');

        const january = await recordMovement({
            month: '2027-01',
            amountRubles: 500,
            actorId,
            now: dec6,
            userId: annaId,
        });
        expect(monthOf(january, annaId, '2027-01')).toBeUndefined();
        expect(await RentCharge.countDocuments({ month: '2027-01' })).toBe(0);
        expect(january.payments.some((row) => row.month === '2027-01' && row.source === 'income')).toBe(true);
        expect(january.summary.income).toBe(27000);

        await deleteChargeMonth({ userId: annaId, month: '2026-12', now: dec6 });
        const skipped = await recordMovement({
            month: '2026-12',
            amountRubles: 700,
            actorId,
            now: dec6,
            userId: annaId,
        });
        expect(monthOf(skipped, annaId, '2026-12')).toBeUndefined();
        expect(await RentCharge.countDocuments({ userId: annaId, month: '2026-12' })).toBe(0);
        expect(skipped.payments.some((row) => row.amountRubles === 700 && row.source === 'income')).toBe(true);

        const petr = skipped.payments.find((row) => row.payerName === 'Пётр');
        const removed = await deleteIncome({ paymentId: petr?.id ?? '', now: dec6 });
        expect(removed.payments.some((row) => row.payerName === 'Пётр')).toBe(false);
        expect(removed.summary).toMatchObject({ income: 3700, paid: 0, stillNeeded: 46300 });
        await expect(deleteIncome({ paymentId: petr?.id ?? '', now: dec6 })).rejects.toMatchObject({ status: 404 });
    });

    it('records extra money beside a paid or waived charge and keeps that charge', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const boris = await seedUser({ role: 'user', first_name: 'Борис' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);
        const borisId = String(boris._id);

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await setStudioTarget({
            amountRubles: 50000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: dec3 });
        await addContributor({ userId: borisId, actorId, waiveCurrentMonth: false, now: dec3 });
        await recordMovement({
            month: '2026-12',
            amountRubles: 10000,
            actorId,
            now: dec3,
            userId: annaId,
        });
        const extra = await recordMovement({
            month: '2026-12',
            amountRubles: 500,
            actorId,
            now: dec6,
            userId: annaId,
            payerName: undefined,
        });
        expect(monthOf(extra, annaId, '2026-12')).toMatchObject({
            paid: 10000,
            outstanding: 0,
            status: 'paid',
        });
        expect(extra.payments.filter((row) => row.userId === annaId).map((row) => row.source)).toEqual(['income', 'charge']);
        expect(await RentIncome.countDocuments({ userId: annaId })).toBe(1);

        await waiveMonth({ userId: borisId, month: '2026-12', actorId, now: dec6 });
        const waived = await recordMovement({
            month: '2026-12',
            amountRubles: 800,
            actorId,
            now: dec6,
            userId: borisId,
        });
        expect(monthOf(waived, borisId, '2026-12')).toMatchObject({
            status: 'waived',
            paid: 0,
            outstanding: 0,
        });
        expect(waived.payments.find((row) => row.userId === borisId)).toMatchObject({
            source: 'income',
            amountRubles: 800,
        });
        expect(waived.summary).toMatchObject({ income: 11300, stillNeeded: 38700 });

        const extraId = waived.payments.find((row) => row.amountRubles === 500)?.id ?? '';
        const after = await deleteIncome({ paymentId: extraId, now: dec6 });
        expect(monthOf(after, annaId, '2026-12')).toMatchObject({ status: 'paid', paid: 10000 });
        expect(after.summary.income).toBe(10800);
        expect(await RentIncome.countDocuments({ userId: annaId })).toBe(0);
    });

    it('reset removes standalone income and keeps the rate and target', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);

        await setSharedRate({
            amountRubles: 10000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await setStudioTarget({
            amountRubles: 50000,
            effectiveMonth: '2026-12',
            setBy: actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, waiveCurrentMonth: false, now: dec3 });
        await recordPayment({
            userId: annaId,
            month: '2026-12',
            amountRubles: 1000,
            actorId,
            now: dec3,
        });
        await recordMovement({
            month: '2026-12',
            amountRubles: 1500,
            actorId,
            now: dec3,
            payerName: 'Пётр',
        });
        expect(await RentIncome.countDocuments()).toBe(1);

        const cleared = await resetLedger(dec6);
        expect(cleared.contributors).toEqual([]);
        expect(cleared.payments).toEqual([]);
        expect(cleared.summary).toMatchObject({
            income: 0,
            paid: 0,
            billed: 0,
            stillNeeded: 50000,
            targetRubles: 50000,
        });
        expect(cleared.rate?.amountRubles).toBe(10000);
        expect(cleared.target?.amountRubles).toBe(50000);
        expect(await RentIncome.countDocuments()).toBe(0);
        expect(await RentCharge.countDocuments()).toBe(0);
        expect(await RentRate.countDocuments()).toBe(1);
        expect(await RentTarget.countDocuments()).toBe(1);

        const again = await getAdminLedger(jan4);
        expect(again.payments).toEqual([]);
        expect(await RentIncome.countDocuments()).toBe(0);
        expect(again.target?.amountRubles).toBe(50000);
        expect(again.rate?.amountRubles).toBe(10000);
    });

    it('lets only an admin record or delete a movement', async () => {
        const app = createTestApp();
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const superAdmin = await seedUser({ role: 'super_admin', first_name: 'Супер' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const month = moscowMonthKey(new Date());
        const effective = month < '2026-12' ? '2026-12' : month;
        const annaId = String(anna._id);
        const body = {
            month: effective,
            amountRubles: 2500,
            payerName: 'Пётр',
            note: 'касса',
            paidOn: '2026-12-02',
        };

        expect(parseRentPaidOn('2026-02-31')).toBeNull();
        expect(parseRentPaidOn('2026-12-02')?.toISOString()).toBe('2026-12-02T12:00:00.000Z');

        expect((await request(app).post('/api/rent/admin/payments').send(body)).status).toBe(401);
        expect((await request(app)
            .post('/api/rent/admin/payments')
            .set(authHeader(anna))
            .send(body)).status).toBe(403);

        expect((await request(app)
            .put('/api/rent/admin/rate')
            .set(authHeader(admin))
            .send({ amountRubles: 10000, effectiveMonth: effective })).status).toBe(200);
        expect((await request(app)
            .put('/api/rent/admin/target')
            .set(authHeader(admin))
            .send({ amountRubles: 50000, effectiveMonth: effective })).status).toBe(200);
        await request(app)
            .post('/api/rent/admin/contributors')
            .set(authHeader(admin))
            .send({ userId: annaId });

        expect((await request(app)
            .post('/api/rent/admin/payments')
            .set(authHeader(admin))
            .send({ month: effective, amountRubles: 100, userId: annaId, payerName: 'Пётр' })).status).toBe(400);
        expect((await request(app)
            .post('/api/rent/admin/payments')
            .set(authHeader(admin))
            .send({ month: '2026-11', amountRubles: 100, payerName: 'Пётр' })).status).toBe(400);
        expect((await request(app)
            .post('/api/rent/admin/payments')
            .set(authHeader(admin))
            .send({ month: effective, amountRubles: 100, payerName: 'Пётр', paidOn: '2026-02-31' })).status).toBe(400);

        const created = await request(app)
            .post('/api/rent/admin/payments')
            .set(authHeader(admin))
            .send(body);
        expect(created.status).toBe(200);
        expect(() => RentAdminResponseSchema.parse(created.body)).not.toThrow();
        const row = created.body.payments.find((payment) => payment.payerName === 'Пётр');
        expect(row).toMatchObject({
            source: 'income',
            amountRubles: 2500,
            note: 'касса',
            userId: null,
            month: effective,
            paidOn: '2026-12-02T12:00:00.000Z',
        });
        if (month >= '2026-12') {
            expect(created.body.summary.income).toBeGreaterThanOrEqual(2500);
            expect(created.body.summary.stillNeeded).toBe(created.body.summary.targetRubles - created.body.summary.income);
        }

        expect((await request(app)
            .delete(`/api/rent/admin/income/${row.id}`)
            .set(authHeader(anna))).status).toBe(403);
        const deleted = await request(app)
            .delete(`/api/rent/admin/income/${row.id}`)
            .set(authHeader(superAdmin));
        expect(deleted.status).toBe(200);
        expect(deleted.body.payments.some((payment) => payment.payerName === 'Пётр')).toBe(false);
        expect(await RentIncome.countDocuments()).toBe(0);

        if (month >= '2026-12') {
            const credit = await request(app)
                .post('/api/rent/admin/payments')
                .set(authHeader(admin))
                .send({ month, amountRubles: 1500, userId: annaId });
            expect(credit.status).toBe(200);
            const person = credit.body.contributors.find((entry) => entry.userId === annaId);
            expect(person.months.find((entry) => entry.month === month)).toMatchObject({ paid: 1500 });
            expect(await RentIncome.countDocuments()).toBe(0);
            expect(credit.body.payments.some((payment) => payment.source === 'charge' && payment.amountRubles === 1500)).toBe(true);
            const mine = await request(app).get('/api/rent/me').set(authHeader(anna));
            expect(mine.body.payments).toBeUndefined();
            expect(mine.body.months[0].payments[0]).not.toHaveProperty('note');
            expect(() => RentMeResponseSchema.parse(mine.body)).not.toThrow();
        }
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
