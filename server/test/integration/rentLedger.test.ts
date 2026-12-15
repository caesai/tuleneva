/**
 * @file Цели студии: старая цель аренды переносится, новые начисления не создаются,
 * платежи остаются в журнале, участник не видит чужих переводов.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import RentCharge from '../../models/RentCharge';
import RentGoal from '../../models/RentGoal';
import RentIncome from '../../models/RentIncome';
import RentRate from '../../models/RentRate';
import RentTarget from '../../models/RentTarget';
import {
    RentAdminResponseSchema,
    RentMeResponseSchema,
} from '../../../shared/contracts/rent';
import { moscowMonthKey } from '../../../shared/rentLedger';
import {
    addContributor,
    createGoal,
    deleteGoal,
    ensureRentGoalsMigrated,
    getAdminLedger,
    getMyLedger,
    recordMovement,
    removeContributor,
    resetLedger,
    updateGoal,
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
const dec6 = new Date('2026-12-05T21:00:00.000Z');
const jan4 = new Date('2027-01-04T09:00:00.000Z');
const feb2 = new Date('2027-02-02T09:00:00.000Z');

describe('studio rent ledger', () => {
    beforeAll(async () => {
        await connectTestDb();
        await RentGoal.init();
    });

    afterAll(async () => {
        await disconnectTestDb();
    });

    beforeEach(async () => {
        await clearTestDb();
    });

    it('migrates the rent target and does not open personal charges', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна', username: 'anna' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);

        await RentTarget.create({ effectiveMonth: '2026-12', amountRubles: 50000, setBy: actorId });
        await RentTarget.create({ effectiveMonth: '2027-02', amountRubles: 60000, setBy: actorId });
        await RentRate.create({ effectiveMonth: '2026-12', amountRubles: 10000, setBy: actorId });

        const opened = await getAdminLedger(dec3);
        expect(opened.goals).toHaveLength(1);
        expect(opened.goals[0]).toMatchObject({
            title: 'Аренда',
            kind: 'permanent',
            main: true,
            openedMonth: '2026-12',
        });
        expect(opened.goals[0].amounts).toEqual([
            { effectiveMonth: '2026-12', amountRubles: 50000 },
            { effectiveMonth: '2027-02', amountRubles: 60000 },
        ]);
        expect(opened.summary.goals[0]).toMatchObject({
            amountRubles: 50000,
            coveredRubles: 0,
            remainingRubles: 50000,
        });
        expect(opened.summary.incomeRubles).toBe(0);
        expect(await RentTarget.countDocuments()).toBe(2);
        await ensureRentGoalsMigrated();
        expect(await RentGoal.countDocuments({ main: true })).toBe(1);

        await addContributor({ userId: annaId, actorId, now: dec3 });
        await getAdminLedger(jan4);
        expect(await RentCharge.countDocuments()).toBe(0);
        expect(await RentRate.countDocuments()).toBe(1);

        const january = await getAdminLedger(jan4);
        expect(january.summary.goals[0].amountRubles).toBe(50000);
        const february = await getAdminLedger(feb2);
        expect(february.summary.goals[0].amountRubles).toBe(60000);

        await expect(updateGoal({
            goalId: opened.goals[0].id,
            amountRubles: 70000,
            effectiveMonth: '2026-12',
            now: jan4,
        })).rejects.toMatchObject({ status: 400 });

        const changed = await updateGoal({
            goalId: opened.goals[0].id,
            amountRubles: 70000,
            effectiveMonth: '2027-02',
            now: jan4,
        });
        expect(changed.summary.month).toBe('2027-01');
        expect(changed.summary.goals[0].amountRubles).toBe(50000);
        expect((await getAdminLedger(feb2)).summary.goals[0].amountRubles).toBe(70000);
        expect((await getAdminLedger(dec3)).summary.goals[0].amountRubles).toBe(50000);
    });

    it('keeps old payments in the pot and fills rent before a one-off', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);

        await RentCharge.create({
            userId: annaId,
            month: '2026-12',
            amountDue: 10000,
            payments: [{
                amountRubles: 4000,
                recordedAt: dec3,
                recordedBy: actorId,
                note: 'старое',
            }],
            waived: false,
        });
        await RentIncome.create({
            month: '2026-12',
            amountRubles: 56000,
            paidOn: dec6,
            payerName: 'Пётр',
            userId: '',
            note: '',
            recordedBy: actorId,
        });
        await addContributor({ userId: annaId, actorId, now: dec3 });

        await createGoal({
            title: 'Аренда',
            amountRubles: 50000,
            kind: 'permanent',
            openedMonth: '2026-12',
            main: true,
            actorId,
            now: dec3,
        });
        const withGear = await createGoal({
            title: 'Оборудование',
            amountRubles: 20000,
            kind: 'oneoff',
            openedMonth: '2026-12',
            main: false,
            actorId,
            now: dec3,
        });
        expect(withGear.payments.map((row) => row.payerName)).toEqual(['Пётр', 'Анна']);
        expect(withGear.summary).toMatchObject({
            potRubles: 60000,
            incomeRubles: 0,
            stillNeededRubles: 10000,
        });
        expect(withGear.summary.goals.map((goal) => [goal.title, goal.coveredRubles, goal.remainingRubles])).toEqual([
            ['Аренда', 50000, 0],
            ['Оборудование', 10000, 10000],
        ]);
        expect(await RentCharge.countDocuments()).toBe(1);

        await recordMovement({
            userId: annaId,
            month: '2026-12',
            amountRubles: 3000,
            actorId,
            now: dec6,
        });
        const charge = await RentCharge.findOne({ userId: annaId });
        expect(charge?.payments).toHaveLength(1);
        expect(await RentIncome.countDocuments({ userId: annaId })).toBe(1);

        await recordMovement({
            payerName: 'Пётр',
            month: '2027-01',
            amountRubles: 70000,
            actorId,
            now: jan4,
        });
        const january = await getAdminLedger(jan4);
        expect(january.summary.potRubles).toBe(70000);
        expect(january.summary.goals.map((goal) => [goal.title, goal.amountRubles, goal.coveredRubles])).toEqual([
            ['Аренда', 50000, 50000],
            ['Оборудование', 7000, 7000],
        ]);
        expect(january.summary.incomeRubles).toBe(13000);
        expect(await RentCharge.countDocuments({ month: '2027-01' })).toBe(0);

        const gear = january.goals.find((goal) => goal.title === 'Оборудование');
        await expect(deleteGoal({ goalId: gear?.id ?? '', now: jan4 })).rejects.toMatchObject({ status: 409 });
        const rent = january.goals.find((goal) => goal.main);
        await expect(deleteGoal({ goalId: rent?.id ?? '', now: jan4 })).rejects.toMatchObject({ status: 409 });
        const stopped = await updateGoal({
            goalId: gear?.id ?? '',
            retiredMonth: '2027-02',
            now: jan4,
        });
        expect(stopped.summary.goals.some((goal) => goal.title === 'Оборудование')).toBe(true);
        const february = await getAdminLedger(feb2);
        expect(february.summary.goals.map((goal) => goal.title)).toEqual(['Аренда']);
    });

    it('serves a private member view and rejects the old personal routes', async () => {
        const notifyUser = vi.fn(async () => {});
        const notifyAdmins = vi.fn(async () => {});
        const app = createTestApp({ notifyUser, notifyAdmins });
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const superAdmin = await seedUser({ role: 'super_admin', first_name: 'Супер' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна', username: 'anna' });
        const boris = await seedUser({ role: 'user', first_name: 'Борис', username: 'boris' });
        const guest = await seedUser({ role: 'guest', first_name: 'Гость' });
        const month = moscowMonthKey(new Date());
        const openedMonth = month < '2026-12' ? '2026-12' : month;

        expect((await request(app)
            .put('/api/rent/admin/rate')
            .set(authHeader(admin))
            .send({ amountRubles: 10000, effectiveMonth: openedMonth })).status).toBe(404);
        expect((await request(app)
            .put('/api/rent/admin/target')
            .set(authHeader(admin))
            .send({ amountRubles: 50000, effectiveMonth: openedMonth })).status).toBe(404);
        expect((await request(app)
            .post(`/api/rent/admin/charges/${anna._id}/${month}/payments`)
            .set(authHeader(admin))
            .send({ amountRubles: 1000 })).status).toBe(404);
        expect((await request(app)
            .post(`/api/rent/admin/charges/${anna._id}/${month}/waive`)
            .set(authHeader(admin))
            .send({})).status).toBe(404);

        expect((await request(app)
            .post('/api/rent/admin/goals')
            .set(authHeader(anna))
            .send({
                title: 'Аренда',
                amountRubles: 50000,
                kind: 'permanent',
                openedMonth,
                main: true,
            })).status).toBe(403);
        expect((await request(app).get('/api/rent/admin').set(authHeader(anna))).status).toBe(403);
        expect((await request(app).post('/api/rent/admin/goals').send({
            title: 'Аренда',
            amountRubles: 50000,
            kind: 'permanent',
            openedMonth,
        })).status).toBe(401);

        const created = await request(app)
            .post('/api/rent/admin/goals')
            .set(authHeader(admin))
            .send({
                title: 'Аренда',
                amountRubles: 50000,
                kind: 'permanent',
                openedMonth,
                main: true,
            });
        expect(created.status).toBe(201);
        expect(() => RentAdminResponseSchema.parse(created.body)).not.toThrow();
        expect(created.body.goals[0]).toMatchObject({ title: 'Аренда', main: true });

        const gear = await request(app)
            .post('/api/rent/admin/goals')
            .set(authHeader(superAdmin))
            .send({
                title: 'Оборудование',
                amountRubles: 20000,
                kind: 'oneoff',
                openedMonth,
            });
        expect(gear.status).toBe(201);

        const added = await request(app)
            .post('/api/rent/admin/contributors')
            .set(authHeader(admin))
            .send({ userId: String(anna._id) });
        expect(added.status).toBe(201);
        expect(() => RentAdminResponseSchema.parse(added.body)).not.toThrow();
        await request(app)
            .post('/api/rent/admin/contributors')
            .set(authHeader(admin))
            .send({ userId: String(boris._id) });
        expect((await request(app)
            .post('/api/rent/admin/contributors')
            .set(authHeader(admin))
            .send({ userId: String(anna._id) })).status).toBe(409);
        expect(await RentCharge.countDocuments()).toBe(0);

        if (month >= '2026-12') {
            const paid = await request(app)
                .post('/api/rent/admin/payments')
                .set(authHeader(admin))
                .send({ month, amountRubles: 80000, userId: String(boris._id), note: 'общее' });
            expect(paid.status).toBe(200);
            expect(paid.body.summary.incomeRubles).toBe(10000);
            expect(paid.body.summary.goals.every((goal: { remainingRubles: number }) => goal.remainingRubles === 0)).toBe(true);
            expect(JSON.stringify(paid.body.payments)).toContain('Борис');
        }

        const mine = await request(app).get('/api/rent/me').set(authHeader(anna));
        expect(mine.status).toBe(200);
        expect(() => RentMeResponseSchema.parse(mine.body)).not.toThrow();
        expect(mine.body.contributor).toBe(true);
        expect(mine.body.active).toBe(true);
        if (month >= '2026-12') {
            expect(mine.body.summary.goals[0].title).toBe('Аренда');
        } else {
            expect(mine.body.summary.goals).toEqual([]);
        }
        const mineJson = JSON.stringify(mine.body);
        expect(mineJson).not.toContain('Борис');
        expect(mineJson).not.toContain(String(boris._id));
        expect(mineJson).not.toContain('recordedBy');
        expect(mineJson).not.toContain('amountDue');

        const stranger = await request(app).get('/api/rent/me').set(authHeader(guest));
        expect(stranger.body).toMatchObject({
            contributor: false,
            active: false,
            summary: null,
            transfers: [],
        });
        expect(JSON.stringify(stranger.body)).not.toContain('50000');
        expect(JSON.stringify(stranger.body)).not.toContain('Анна');
        expect(JSON.stringify(stranger.body)).not.toContain('Борис');

        const removed = await request(app)
            .delete(`/api/rent/admin/contributors/${anna._id}`)
            .set(authHeader(anna));
        expect(removed.status).toBe(403);

        expect(notifyUser).not.toHaveBeenCalled();
        expect(notifyAdmins).not.toHaveBeenCalled();
    });

    it('reset and user deletion keep goals and do not drop the other payments', async () => {
        const app = createTestApp();
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const boris = await seedUser({ role: 'user', first_name: 'Борис' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);
        const month = moscowMonthKey(new Date());
        const openedMonth = month < '2026-12' ? '2026-12' : month;

        await createGoal({
            title: 'Аренда',
            amountRubles: 50000,
            kind: 'permanent',
            openedMonth,
            main: true,
            actorId,
            now: new Date(),
        });
        await addContributor({ userId: annaId, actorId, now: new Date() });
        await addContributor({ userId: String(boris._id), actorId, now: new Date() });
        await RentCharge.create({
            userId: annaId,
            month: openedMonth,
            amountDue: 10000,
            payments: [{
                amountRubles: 4000,
                recordedAt: new Date(),
                recordedBy: actorId,
                note: '',
            }],
            waived: false,
        });
        await recordMovement({
            payerName: 'Пётр',
            month: openedMonth,
            amountRubles: 1500,
            actorId,
            now: new Date(),
        });

        const erased = await removeContributor(annaId, new Date(), true);
        expect(erased.contributors.find((person) => person.userId === annaId)?.active).toBe(false);
        expect(await RentCharge.countDocuments({ userId: annaId })).toBe(0);
        expect(erased.payments.some((row) => row.payerName === 'Пётр')).toBe(true);
        expect(await RentGoal.countDocuments({ main: true })).toBe(1);

        const deleted = await request(app)
            .delete(`/api/users/${boris._id}`)
            .set(authHeader(admin));
        expect(deleted.status).toBe(200);
        const afterDelete = await getAdminLedger(new Date());
        expect(afterDelete.contributors.find((person) => person.userId === String(boris._id))?.active).toBe(false);
        expect(await RentGoal.countDocuments()).toBe(1);

        const cleared = await resetLedger(new Date());
        expect(cleared.contributors).toEqual([]);
        expect(cleared.payments).toEqual([]);
        expect(cleared.goals).toHaveLength(1);
        expect(cleared.goals[0].title).toBe('Аренда');
        expect(await RentIncome.countDocuments()).toBe(0);
        expect(await RentTarget.countDocuments()).toBe(0);
    });

    it('shows a former participant only their own transfers', async () => {
        const admin = await seedUser({ role: 'admin', first_name: 'Василий' });
        const anna = await seedUser({ role: 'user', first_name: 'Анна' });
        const actorId = String(admin._id);
        const annaId = String(anna._id);
        await createGoal({
            title: 'Аренда',
            amountRubles: 50000,
            kind: 'permanent',
            openedMonth: '2026-12',
            main: true,
            actorId,
            now: dec3,
        });
        await addContributor({ userId: annaId, actorId, now: dec3 });
        await recordMovement({
            userId: annaId,
            month: '2026-12',
            amountRubles: 2000,
            actorId,
            now: dec3,
        });
        await recordMovement({
            payerName: 'Пётр',
            month: '2026-12',
            amountRubles: 9000,
            actorId,
            now: dec6,
        });
        await removeContributor(annaId, jan4, false);

        const mine = await getMyLedger(annaId, jan4);
        expect(mine.active).toBe(false);
        expect(mine.summary).toBeNull();
        expect(mine.transfers).toEqual([
            expect.objectContaining({ amountRubles: 2000, month: '2026-12' }),
        ]);
        expect(JSON.stringify(mine)).not.toContain('Пётр');
        expect(JSON.stringify(mine)).not.toContain('9000');
    });
});
