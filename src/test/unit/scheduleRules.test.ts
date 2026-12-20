/**
 * @file Правила дня и слота: роли, прошлые часы, закрытый день, вкладка и режим панели.
 */
import { describe, expect, it } from 'vitest';
import type { IHour } from '@/types/timetable.types.ts';
import {
    resolveScheduleDayRules,
    resolveScheduleSlotRules,
    type IScheduleDayRulesInput,
    type IScheduleSlotRulesInput,
} from '@/lib/scheduleRules.ts';

/** 15:00 в Москве 15 июня 2030: слот 14:00 уже начался, 16:00 ещё нет. */
const NOW = new Date('2030-06-15T12:00:00.000Z');
const TODAY = '15/06/2030';
const YESTERDAY = '14/06/2030';
const TOMORROW = '16/06/2030';

const booked = (hour: string, userId: string): IHour => ({
    hour,
    userId,
    username: userId,
    rehearsalType: 'rehearsal',
});

/**
 * Базовый вход правил дня для подтверждённого участника на сегодня.
 * @param overrides Поля, которые отличаются от базового дня
 * @returns Вход resolveScheduleDayRules
 */
const dayInput = (overrides: Partial<IScheduleDayRulesInput> = {}): IScheduleDayRulesInput => ({
    canManageBookings: true,
    isAdmin: false,
    selectedDateDdMmYyyy: TODAY,
    hasBookedHours: false,
    dayClosed: false,
    selectedHours: [],
    hoursToCancel: [],
    isScheduleMode: false,
    now: NOW,
    ...overrides,
});

/**
 * Базовый вход правил слота для участника на сегодня.
 * @param overrides Поля, которые отличаются от базового слота
 * @returns Вход resolveScheduleSlotRules
 */
const slotInput = (overrides: Partial<IScheduleSlotRulesInput> = {}): IScheduleSlotRulesInput => ({
    hour: '16:00',
    bookedHours: [],
    currentUserId: 'me',
    isAdmin: false,
    canManageBookings: true,
    selectedDateDdMmYyyy: TODAY,
    isDayClosed: false,
    now: NOW,
    ...overrides,
});

describe('resolveScheduleDayRules', () => {
    describe('роли и прошедший день', () => {
        it.each([
            { role: 'member', canManageBookings: true, isAdmin: false },
            { role: 'admin', canManageBookings: true, isAdmin: true },
            { role: 'super_admin', canManageBookings: true, isAdmin: true },
        ])('lets $role book and cancel today', ({ canManageBookings, isAdmin }) => {
            const rules = resolveScheduleDayRules(dayInput({ canManageBookings, isAdmin }));
            expect(rules.isSelectedDayBeforeToday).toBe(false);
            expect(rules.canBookSelectedDate).toBe(true);
            expect(rules.canCancelSelectedDate).toBe(true);
            expect(rules.canManageSelectedDate).toBe(true);
            expect(rules.activeTab).toBe('booking');
        });

        it.each([
            { role: 'guest', canManageBookings: false, isAdmin: false },
            { role: 'anonymous', canManageBookings: false, isAdmin: false },
        ])('keeps $role from managing today', ({ canManageBookings, isAdmin }) => {
            const rules = resolveScheduleDayRules(dayInput({
                canManageBookings,
                isAdmin,
                hasBookedHours: true,
                isScheduleMode: true,
            }));
            expect(rules.canBookSelectedDate).toBe(false);
            expect(rules.canCancelSelectedDate).toBe(false);
            expect(rules.canManageSelectedDate).toBe(false);
            expect(rules.activeTab).toBe('schedule');
            expect(rules.bookingMode).toBeNull();
        });

        it('lets a member book tomorrow and blocks booking yesterday', () => {
            const future = resolveScheduleDayRules(dayInput({ selectedDateDdMmYyyy: TOMORROW }));
            expect(future.canBookSelectedDate).toBe(true);
            expect(future.canManageSelectedDate).toBe(true);

            const past = resolveScheduleDayRules(dayInput({
                selectedDateDdMmYyyy: YESTERDAY,
                hasBookedHours: true,
            }));
            expect(past.isSelectedDayBeforeToday).toBe(true);
            expect(past.canBookSelectedDate).toBe(false);
            expect(past.canCancelSelectedDate).toBe(false);
            expect(past.canManageSelectedDate).toBe(false);
            expect(past.activeTab).toBe('schedule');
        });

        it.each(['admin', 'super_admin'] as const)(
            'lets %s open yesterday only when the day has bookings',
            () => {
                const withBookings = resolveScheduleDayRules(dayInput({
                    isAdmin: true,
                    selectedDateDdMmYyyy: YESTERDAY,
                    hasBookedHours: true,
                }));
                expect(withBookings.canBookSelectedDate).toBe(false);
                expect(withBookings.canCancelSelectedDate).toBe(true);
                expect(withBookings.canManageSelectedDate).toBe(true);
                expect(withBookings.activeTab).toBe('booking');

                const empty = resolveScheduleDayRules(dayInput({
                    isAdmin: true,
                    selectedDateDdMmYyyy: YESTERDAY,
                    hasBookedHours: false,
                }));
                expect(empty.canCancelSelectedDate).toBe(true);
                expect(empty.canManageSelectedDate).toBe(false);
                expect(empty.activeTab).toBe('schedule');
            },
        );
    });

    describe('вкладка и режим панели', () => {
        it('opens the schedule tab when the day already has bookings', () => {
            const rules = resolveScheduleDayRules(dayInput({
                hasBookedHours: true,
                isScheduleMode: true,
            }));
            expect(rules.activeTab).toBe('schedule');
        });

        it('opens the booking tab when the user switched away from schedule', () => {
            const rules = resolveScheduleDayRules(dayInput({
                hasBookedHours: true,
                isScheduleMode: false,
            }));
            expect(rules.activeTab).toBe('booking');
        });

        it('sets book mode only when hours are selected on an open bookable day', () => {
            expect(resolveScheduleDayRules(dayInput({ selectedHours: ['16:00'] })).bookingMode)
                .toBe('book');
            expect(resolveScheduleDayRules(dayInput({
                selectedHours: ['16:00'],
                dayClosed: true,
            })).bookingMode).toBeNull();
            expect(resolveScheduleDayRules(dayInput({
                selectedHours: ['16:00'],
                selectedDateDdMmYyyy: YESTERDAY,
                isAdmin: true,
                hasBookedHours: true,
            })).bookingMode).toBeNull();
        });

        it('sets cancel mode when hours are marked and cancel is allowed', () => {
            expect(resolveScheduleDayRules(dayInput({ hoursToCancel: ['16:00'] })).bookingMode)
                .toBe('cancel');
            expect(resolveScheduleDayRules(dayInput({
                hoursToCancel: ['18:00'],
                selectedDateDdMmYyyy: YESTERDAY,
                isAdmin: true,
                hasBookedHours: true,
            })).bookingMode).toBe('cancel');
            expect(resolveScheduleDayRules(dayInput({
                hoursToCancel: ['18:00'],
                selectedDateDdMmYyyy: YESTERDAY,
                hasBookedHours: true,
            })).bookingMode).toBeNull();
        });

        it('prefers book mode when both selections are somehow present', () => {
            const rules = resolveScheduleDayRules(dayInput({
                selectedHours: ['16:00'],
                hoursToCancel: ['17:00'],
            }));
            expect(rules.isBookingEnabled).toBe(true);
            expect(rules.isBookingCancelling).toBe(true);
            expect(rules.bookingMode).toBe('book');
        });
    });
});

describe('resolveScheduleSlotRules', () => {
    describe('сегодня: свободный, свой и чужой слот', () => {
        it('lets a member book a free future hour and cancel their own future booking', () => {
            const free = resolveScheduleSlotRules(slotInput({ hour: '16:00' }));
            expect(free.isBooked).toBe(false);
            expect(free.isPast).toBe(false);
            expect(free.canBook).toBe(true);
            expect(free.isDisabled).toBe(false);
            expect(free.isClickable).toBe(true);
            expect(free.action).toBe('book');

            const own = resolveScheduleSlotRules(slotInput({
                hour: '16:00',
                bookedHours: [booked('16:00', 'me')],
            }));
            expect(own.isBooked).toBe(true);
            expect(own.isBookedByCurrentUser).toBe(true);
            expect(own.canCancel).toBe(true);
            expect(own.canBook).toBe(false);
            expect(own.isClickable).toBe(true);
            expect(own.action).toBe('cancel');
        });

        it('blocks a member from clicking someone else\'s future booking', () => {
            const other = resolveScheduleSlotRules(slotInput({
                hour: '16:00',
                bookedHours: [booked('16:00', 'other')],
            }));
            expect(other.isBookedByCurrentUser).toBe(false);
            expect(other.canCancel).toBe(false);
            expect(other.isDisabled).toBe(true);
            expect(other.isClickable).toBe(false);
            expect(other.action).toBe('none');
        });

        it.each([
            { role: 'admin', isAdmin: true },
            { role: 'super_admin', isAdmin: true },
        ])('lets $role cancel another person\'s future booking', ({ isAdmin }) => {
            const other = resolveScheduleSlotRules(slotInput({
                hour: '16:00',
                isAdmin,
                currentUserId: 'admin-1',
                bookedHours: [booked('16:00', 'other')],
            }));
            expect(other.canCancel).toBe(true);
            expect(other.isDisabled).toBe(false);
            expect(other.action).toBe('cancel');
        });
    });

    describe('прошедшие часы сегодня и вчера', () => {
        it('treats the current hour as already started', () => {
            const current = resolveScheduleSlotRules(slotInput({ hour: '15:00' }));
            expect(current.isPast).toBe(true);
            expect(current.canBook).toBe(false);
            expect(current.isDisabled).toBe(true);
            expect(current.isClickable).toBe(false);
        });

        it('keeps a free past hour closed for a member and for an admin', () => {
            const member = resolveScheduleSlotRules(slotInput({ hour: '14:00' }));
            expect(member.isPast).toBe(true);
            expect(member.isDisabled).toBe(true);
            expect(member.action).toBe('none');

            const admin = resolveScheduleSlotRules(slotInput({
                hour: '14:00',
                isAdmin: true,
                currentUserId: 'admin-1',
            }));
            expect(admin.isDisabled).toBe(true);
            expect(admin.isClickable).toBe(false);
        });

        it('lets a member cancel their own future booking and not their past booking', () => {
            const futureOwn = resolveScheduleSlotRules(slotInput({
                hour: '16:00',
                bookedHours: [booked('16:00', 'me')],
            }));
            expect(futureOwn.isClickable).toBe(true);

            const pastOwn = resolveScheduleSlotRules(slotInput({
                hour: '14:00',
                bookedHours: [booked('14:00', 'me')],
            }));
            expect(pastOwn.canCancel).toBe(true);
            expect(pastOwn.isPast).toBe(true);
            expect(pastOwn.isDisabled).toBe(true);
            expect(pastOwn.isClickable).toBe(false);
            expect(pastOwn.action).toBe('none');
        });

        it.each([
            { role: 'admin', isAdmin: true },
            { role: 'super_admin', isAdmin: true },
        ])('lets $role select a booked past hour today and yesterday', ({ isAdmin }) => {
            const todayPast = resolveScheduleSlotRules(slotInput({
                hour: '14:00',
                isAdmin,
                currentUserId: 'admin-1',
                bookedHours: [booked('14:00', 'other')],
            }));
            expect(todayPast.isPast).toBe(true);
            expect(todayPast.isDisabled).toBe(false);
            expect(todayPast.isClickable).toBe(true);
            expect(todayPast.action).toBe('cancel');

            const yesterday = resolveScheduleSlotRules(slotInput({
                hour: '18:00',
                isAdmin,
                currentUserId: 'admin-1',
                selectedDateDdMmYyyy: YESTERDAY,
                bookedHours: [booked('18:00', 'other')],
            }));
            expect(yesterday.isPast).toBe(true);
            expect(yesterday.isDisabled).toBe(false);
            expect(yesterday.action).toBe('cancel');

            const yesterdayFree = resolveScheduleSlotRules(slotInput({
                hour: '19:00',
                isAdmin,
                currentUserId: 'admin-1',
                selectedDateDdMmYyyy: YESTERDAY,
            }));
            expect(yesterdayFree.isDisabled).toBe(true);
            expect(yesterdayFree.canBook).toBe(false);
        });

        it('keeps a member from selecting their own booked hour yesterday', () => {
            const mine = resolveScheduleSlotRules(slotInput({
                hour: '18:00',
                selectedDateDdMmYyyy: YESTERDAY,
                bookedHours: [booked('18:00', 'me')],
            }));
            expect(mine.canCancel).toBe(true);
            expect(mine.isDisabled).toBe(true);
            expect(mine.isClickable).toBe(false);
        });
    });

    describe('закрытый день', () => {
        it('blocks a free hour and still lets the owner cancel a future booking', () => {
            const free = resolveScheduleSlotRules(slotInput({
                hour: '16:00',
                isDayClosed: true,
            }));
            expect(free.canBook).toBe(false);
            expect(free.isDisabled).toBe(true);
            expect(free.isClickable).toBe(false);

            const own = resolveScheduleSlotRules(slotInput({
                hour: '16:00',
                isDayClosed: true,
                bookedHours: [booked('16:00', 'me')],
            }));
            expect(own.canCancel).toBe(true);
            expect(own.isDisabled).toBe(false);
            expect(own.action).toBe('cancel');
        });

        it('lets an admin cancel a booked hour on a closed past day and keeps a free hour closed', () => {
            const bookedPast = resolveScheduleSlotRules(slotInput({
                hour: '18:00',
                isAdmin: true,
                currentUserId: 'admin-1',
                selectedDateDdMmYyyy: YESTERDAY,
                isDayClosed: true,
                bookedHours: [booked('18:00', 'other')],
            }));
            expect(bookedPast.isClickable).toBe(true);
            expect(bookedPast.action).toBe('cancel');

            const freePast = resolveScheduleSlotRules(slotInput({
                hour: '19:00',
                isAdmin: true,
                currentUserId: 'admin-1',
                selectedDateDdMmYyyy: YESTERDAY,
                isDayClosed: true,
            }));
            expect(freePast.isDisabled).toBe(true);
            expect(freePast.isClickable).toBe(false);
        });
    });

    describe('гость и зритель', () => {
        it.each([
            { role: 'guest', currentUserId: 'guest-1' },
            { role: 'anonymous', currentUserId: '' },
        ])('does not let $role click a free or booked hour', ({ currentUserId }) => {
            const free = resolveScheduleSlotRules(slotInput({
                hour: '16:00',
                canManageBookings: false,
                currentUserId,
            }));
            expect(free.canBook).toBe(false);
            expect(free.isClickable).toBe(false);
            expect(free.action).toBe('none');

            const own = resolveScheduleSlotRules(slotInput({
                hour: '16:00',
                canManageBookings: false,
                currentUserId,
                bookedHours: [booked('16:00', currentUserId || 'someone')],
            }));
            expect(own.isClickable).toBe(false);
            expect(own.action).toBe('none');
        });

        it('does not treat an empty current user id as the owner of a booking without userId', () => {
            const slot = resolveScheduleSlotRules(slotInput({
                hour: '16:00',
                currentUserId: '',
                bookedHours: [{ hour: '16:00', rehearsalType: 'rehearsal' }],
            }));
            expect(slot.isBookedByCurrentUser).toBe(false);
            expect(slot.canCancel).toBe(false);
        });
    });

    describe('завтра', () => {
        it('lets a member book a free hour tomorrow and cancel their own booking', () => {
            const free = resolveScheduleSlotRules(slotInput({
                hour: '12:00',
                selectedDateDdMmYyyy: TOMORROW,
            }));
            expect(free.isPast).toBe(false);
            expect(free.action).toBe('book');

            const own = resolveScheduleSlotRules(slotInput({
                hour: '12:00',
                selectedDateDdMmYyyy: TOMORROW,
                bookedHours: [booked('12:00', 'me')],
            }));
            expect(own.action).toBe('cancel');
        });
    });
});
