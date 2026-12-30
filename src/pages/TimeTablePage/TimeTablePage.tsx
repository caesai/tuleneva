// src/pages/TimeTablePage/TimeTablePage.tsx
import React, { useState, useEffect, useRef, Suspense, type JSX } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { CalendarSkeleton, RouteSkeleton, SlotsSkeleton } from '@/components/Skeleton/layouts.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import { useTimeTableData } from '@/hooks/useTimeTableData.ts';
import moment, { type Moment } from '@/lib/moment';
import css from '@/pages/TimeTablePage/TimeTable.module.css';
import { useAuth } from '@/hooks/useAuth.ts';
import { useNetwork } from '@/hooks/useNetwork.ts';
import { ToastContainer } from '@/components/Toast/Toast.tsx';
import { useToast } from '@/hooks/useToast.ts';
import { useTelegramStartInvite } from '@/auth/useInviteEntry.ts';
import {
    LazyBookModalPopup,
    LazyTimeTableCalendarBlock,
    LazyTimeTableDayTabs,
    preloadBookModalChunk,
    preloadTimeTableMuiChunks,
} from '@/pages/TimeTablePage/lazyMuiChunks.ts';
import { TimeTableEmailDialogs } from '@/components/TimeTableEmailDialogs/TimeTableEmailDialogs.tsx';
import { readSavedBandNames, useTimeTableBooking } from '@/hooks/useTimeTableBooking.ts';
import { useTimeTableEmailAuth } from '@/hooks/useTimeTableEmailAuth.ts';
import { useClosedDay } from '@/hooks/useClosedDay.ts';
import { useStudioCalendarAccess } from '@/hooks/useStudioCalendarAccess.ts';
import { studioTodayMoment } from '@/lib/studioToday.ts';
import type { TRehearsalType } from '@/types/timetable.types';
import { formatDdMmYyyyMoscow } from '../../../shared/studioHours.ts';
import { resolveScheduleDayRules, resolveScheduleSlotRules } from '@/lib/scheduleRules.ts';
import { BookingActionBar } from '@/components/BookingActionBar/BookingActionBar.tsx';
import { ClosedDayDialog } from '@/components/ClosedDayDialog/ClosedDayDialog.tsx';
import { ClosedDayNotice } from '@/components/ClosedDayNotice/ClosedDayNotice.tsx';
import { APP_PAGE_META, type IPageMeta } from '@/config/siteMeta.ts';
import { StudioClosedScreen } from '@/components/StudioClosedScreen/StudioClosedScreen.tsx';
import { usePageMeta } from '@/hooks/usePageMeta.ts';
import { TimeTableHeader } from '@/pages/TimeTablePage/TimeTableHeader.tsx';

/** Head /app, пока календарь закрыт. Без слотов и часов. */
const CLOSED_PAGE_META: IPageMeta = {
    title: 'Запись по приглашению — Тюленева 25',
    description: 'Доступ открывает администратор студии.',
    canonicalPath: '/app',
    robots: 'noindex, nofollow',
};

/**
 * Текст пустой колонки дня.
 * @param dayClosed День закрыт
 * @param hasBookedHours На дне есть брони
 * @param isSelectedDayBeforeToday День уже прошёл
 * @param canManageBookings Подтверждённый участник
 * @param hasUser Сессия есть
 * @param isGuest Аккаунт ждёт подтверждения
 * @returns Сообщение или null, если колонка не пустая
 */
const readonlyDayMessage = (
    dayClosed: boolean,
    hasBookedHours: boolean,
    isSelectedDayBeforeToday: boolean,
    canManageBookings: boolean,
    hasUser: boolean,
    isGuest: boolean,
): string | null => {
    if (dayClosed) return 'Студия закрыта. Новые брони не принимаются.';
    if (hasBookedHours) return null;
    if (isSelectedDayBeforeToday) return 'На выбранную дату репетиций не было.';
    if (!canManageBookings && !hasUser) {
        return 'Бронирование доступно только авторизованным пользователям.';
    }
    if (isGuest) return 'Ваш аккаунт ожидает подтверждения администратора.';
    return 'Репетиций нет';
};

/**
 * Компонент TimeTablePage
 *
 * Этот компонент отображает главную страницу расписания, где пользователи могут просматривать график,
 * выбирать даты, а также бронировать или отменять часы репетиций.
 *
 * Основные функции:
 * - Отображает календарь для выбора даты.
 * - Показывает временные слоты для выбранной даты, указывая забронированные и доступные часы.
 * - Позволяет авторизованным пользователям бронировать свободные часы.
 * - Позволяет авторизованным пользователям (или администраторам) отменять свои бронирования.
 * - Админ и super_admin открывают прошедший день в календаре и снимают уже стоящую бронь,
 *   в том числе часы, которые сегодня уже начались. Свободный прошедший час не бронируется.
 * - Администратор закрывает и открывает день целиком из замка в шапке. Подтверждение — диалог.
 *   Закрытый день не выглядит свободным: плашка «Студия закрыта» остаётся над часами.
 * - Обрабатывает взаимодействие с API для бронирования и отмены.
 * - Управляет состоянием выбранной даты, часов для бронирования и часов для отмены.
 * - Почта, замок дня и вход в админку — в шапке. Кнопка брони закреплена у нижнего края экрана.
 * - У super_admin на кнопке админки точка, если есть непрочитанные письма с главной.
 * - Участник аренды получает в шапке вход в свой журнал. Колонка расписания от этого не меняется.
 * - В стелс-режиме человек без записи в users видит только «Запись по приглашению».
 *
 * @returns {JSX.Element} Отрисованный компонент TimeTablePage.
 */
export const TimeTablePage: React.FC = (): JSX.Element => {
    const {
        user,
        capabilities,
        isAuthenticated,
        isLoading: authLoading,
        isInTelegram,
        telegramStartParam,
        registerWithInvite,
    } = useAuth();
    const { accessReady, showCalendar } = useStudioCalendarAccess(user, authLoading);
    usePageMeta(showCalendar ? APP_PAGE_META : CLOSED_PAGE_META);

    // Календарный день студии (Москва), а не «сегодня» в поясе браузера.
    const [selectedDate, setSelectedDate] = useState<Moment | null>(() => studioTodayMoment());
    // Месяц, для которого грузится подсветка. Та же точка отсчёта, что у выбранного дня.
    const [viewDate, setViewDate] = useState<Moment | null>(() => studioTodayMoment());
    const [selectedHours, setSelectedHours] = useState<string[]>([]);
    const [hoursToCancel, setHoursToCancel] = useState<string[]>([]);
    const { isOnline } = useNetwork();
    const { toasts, showToast, removeToast } = useToast();
    const {
        highlightedDates,
        closedDates,
        dayClosed,
        dayNote,
        bookedHours,
        loading,
        hoursLoading,
        error,
        fetchBookedHours,
        refetch,
    } = useTimeTableData(viewDate, selectedDate, isOnline, showCalendar);

    /** После первого полного ответа календарь остаётся на месте при смене месяца. */
    const [scheduleReady, setScheduleReady] = useState(false);
    const sawScheduleLoad = useRef(false);

    useEffect(() => {
        if (!showCalendar || scheduleReady) {
            return;
        }
        if (loading || hoursLoading) {
            sawScheduleLoad.current = true;
            return;
        }
        if (sawScheduleLoad.current) {
            setScheduleReady(true);
        }
    }, [showCalendar, scheduleReady, loading, hoursLoading]);

    const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
    const [bookingBandName, setBookingBandName] = useState('');
    const [isScheduleMode, setIsScheduleMode] = useState(false);
    const [rehearsalType, setRehearsalType] = useState<TRehearsalType>('rehearsal');

    useEffect(() => {
        // После завершения загрузки слотов — один раз выставляем вкладку «расписание», если есть брони
        if (hoursLoading) return;
        setIsScheduleMode(bookedHours.length > 0);
    }, [bookedHours, hoursLoading]);

    useEffect(() => {
        preloadTimeTableMuiChunks();
    }, []);

    useEffect(() => {
        if (isBookingModalOpen) {
            preloadBookModalChunk();
        }
    }, [isBookingModalOpen]);

    const openBookingModal = () => {
        preloadBookModalChunk();
        setBookingBandName('');
        setIsBookingModalOpen(true);
    };
    const closeBookingModal = () => setIsBookingModalOpen(false);

    const { isAdmin, isGuest, canManageBookings, canViewUserDetails } = capabilities;
    const currentUserId = user?._id ? String(user._id) : '';
    const emailAuth = useTimeTableEmailAuth({
        user,
        isAuthenticated,
        isGuest,
        isAdmin,
        isInTelegram,
        authLoading,
        showToast,
    });

    /**
     * Mini App открывается на /app, а не на /. startapp из общей ссылки
     * нужно применить здесь, иначе человек не попадает в базу и остаётся без роли user.
     */
    useTelegramStartInvite({
        isInTelegram,
        authLoading,
        isAuthenticated,
        user,
        telegramStartParam,
        registerWithInvite,
        showToast,
    });

    const bandNames = readSavedBandNames();
    const closedDay = useClosedDay({
        selectedDate,
        isOnline,
        showToast,
        fetchBookedHours,
        refetch,
        onClosed: () => setSelectedHours([]),
    });

    useEffect(() => {
        if (error) {
            showToast(error, 'error');
        }
    }, [error, showToast]);

    /**
     * Обрабатывает изменение даты в компоненте Calendar.
     * Сбрасывает выбранные часы и часы для отмены.
     *
     * @param {Moment | null} newDate - Новая выбранная дата.
     */
    const onDateChange = (newDate: Moment | null) => {
        if (!newDate) return;
        setSelectedDate(newDate);
        setSelectedHours([]);
        setHoursToCancel([]);
        closedDay.dismissDialog();
    };

    /**
     * Обрабатывает изменение месяца в календаре.
     * Обновляет viewDate для загрузки данных нового месяца и сбрасывает выбор.
     *
     * @param {Moment} newMonth - Первый день нового месяца.
     */
    const onMonthChange = (newMonth: Moment) => {
        setViewDate(newMonth);
        setSelectedDate(newMonth);
        setSelectedHours([]);
        setHoursToCancel([]);
        closedDay.dismissDialog();
    };

    const selectedDateDdMmYyyy = selectedDate
        ? moment(selectedDate).format('DD/MM/YYYY')
        : formatDdMmYyyyMoscow(new Date());
    const hasBookedHours = bookedHours.length > 0;

    /**
     * Обрабатывает клики по отдельным часовым слотам.
     * Переключает выбор для бронирования или отмены.
     * Свободный час закрытого дня и свободный прошедший час не выбираются.
     * Свою бронь снять можно; прошедшую бронь снимает только админ.
     *
     * @param {string} hour - Строка часа (например, "14:00").
     */
    const handleHourClick = (hour: string) => {
        const slot = resolveScheduleSlotRules({
            hour,
            bookedHours,
            currentUserId,
            isAdmin,
            canManageBookings,
            selectedDateDdMmYyyy,
            isDayClosed: dayClosed,
        });
        if (!slot.isClickable) {
            return;
        }

        if (slot.action === 'cancel') {
            setHoursToCancel(prev =>
                prev.includes(hour) ? prev.filter(h => h !== hour) : [...prev, hour]
            );
            setSelectedHours([]);
            return;
        }

        if (slot.action === 'book') {
            setSelectedHours(prev =>
                prev.includes(hour) ? prev.filter(h => h !== hour) : [...prev, hour]
            );
            setHoursToCancel([]);
        }
    };

    const { handleBooking, handleCancel } = useTimeTableBooking({
        canManageBookings,
        isOnline,
        selectedDate,
        selectedHours,
        hoursToCancel,
        bookingBandName,
        rehearsalType,
        bandNames,
        showToast,
        fetchBookedHours,
        refetch,
        closeBookingModal,
        setSelectedHours,
        setHoursToCancel,
    });

    useEffect(() => {
        if (dayClosed) {
            setSelectedHours([]);
        }
    }, [dayClosed]);

    const {
        isSelectedDayBeforeToday,
        canBookSelectedDate,
        canManageSelectedDate,
        bookingMode,
        activeTab,
    } = resolveScheduleDayRules({
        canManageBookings,
        isAdmin,
        selectedDateDdMmYyyy,
        hasBookedHours,
        dayClosed,
        selectedHours,
        hoursToCancel,
        isScheduleMode,
    });

    const handleScheduleModeChange = (_event: React.SyntheticEvent, value: string) => {
        setIsScheduleMode(value === 'schedule');
    };

    if (!accessReady) {
        return (
            <div className={css.timetable} data-schedule-screen="">
                <div className={css.headerSlot}>
                    <AppHeader title="Расписание" />
                </div>
                <div className={css.schedule}>
                    <SkeletonSlot pending label="Загрузка расписания" skeleton={<RouteSkeleton />} />
                </div>
            </div>
        );
    }

    if (!showCalendar) {
        return (
            <div className={css.timetable} data-schedule-screen="">
                <StudioClosedScreen />
            </div>
        );
    }

    return (
        <div className={css.timetable} data-schedule-screen="">
            <TimeTableHeader
                isAdmin={isAdmin}
                showEmailLink={emailAuth.showEmailLinkForm}
                onOpenEmailLink={emailAuth.openEmailLink}
                dayClosed={dayClosed}
                isPast={isSelectedDayBeforeToday}
                isDayKnown={!hoursLoading}
                dialogOpen={closedDay.dialogOpen}
                pending={closedDay.pending}
                onOpenDayLock={closedDay.openDialog}
            />

            <ToastContainer toasts={toasts} onRemove={removeToast} />

            {canBookSelectedDate && isBookingModalOpen && (
                <Suspense fallback={null}>
                    <LazyBookModalPopup
                        isOpen={isBookingModalOpen}
                        onClose={closeBookingModal}
                        selectedDate={selectedDate as Moment}
                        selectedHours={selectedHours}
                        bookingBandName={bookingBandName}
                        bandNames={bandNames}
                        onBookingBandNameChange={setBookingBandName}
                        onBookingConfirm={handleBooking}
                        onBookingCancel={closeBookingModal}
                        username={user?.username || ''}
                        photoUrl={user?.photo_url || ''}
                        rehearsalType={rehearsalType}
                        onRehearsalTypeChange={setRehearsalType}
                    />
                </Suspense>
            )}

            <TimeTableEmailDialogs auth={emailAuth} />

            {isAdmin && (
                <ClosedDayDialog
                    key={selectedDateDdMmYyyy}
                    open={closedDay.dialogOpen}
                    isClosed={dayClosed}
                    hasBookings={hasBookedHours}
                    pending={closedDay.pending}
                    onDismiss={closedDay.dismissDialog}
                    onCloseDay={closedDay.closeDay}
                    onReopen={closedDay.reopenDay}
                />
            )}

            <div className={bookingMode ? `${css.schedule} ${css.scheduleWithDock}` : css.schedule}>
                <div className={css.calendarPane}>
                    <SkeletonSlot
                        pending={!scheduleReady}
                        label="Загрузка расписания"
                        skeleton={<CalendarSkeleton />}
                    >
                        <Suspense fallback={<CalendarSkeleton />}>
                            <LazyTimeTableCalendarBlock
                                onDateChange={onDateChange}
                                onMonthChange={onMonthChange}
                                date={selectedDate}
                                highlightedDates={highlightedDates}
                                closedDates={closedDates}
                            />
                        </Suspense>
                    </SkeletonSlot>
                </div>
                <SkeletonSlot
                    className={css.dayColumn}
                    pending={hoursLoading && bookedHours.length === 0}
                    label="Загрузка слотов"
                    skeleton={<SlotsSkeleton />}
                >
                    <>
                        <ClosedDayNotice
                            key={selectedDateDdMmYyyy}
                            isClosed={dayClosed}
                            note={dayNote}
                        />
                        <div className={css.hoursScroll} data-hours-scroll="">
                            <Suspense fallback={<SlotsSkeleton />}>
                                <LazyTimeTableDayTabs
                                    activeTab={activeTab}
                                    hasBookedHours={hasBookedHours}
                                    canManageSelectedDate={canManageSelectedDate}
                                    selectedDate={selectedDate}
                                    bookedHours={bookedHours}
                                    selectedHours={selectedHours}
                                    hoursToCancel={hoursToCancel}
                                    readonlyMessage={readonlyDayMessage(
                                        dayClosed,
                                        hasBookedHours,
                                        isSelectedDayBeforeToday,
                                        capabilities.canManageBookings,
                                        Boolean(user),
                                        isGuest,
                                    )}
                                    canViewUserDetails={canViewUserDetails}
                                    currentUserId={currentUserId}
                                    isAdmin={isAdmin}
                                    canManageBookings={canManageBookings}
                                    isDayClosed={dayClosed}
                                    selectedDateDdMmYyyy={selectedDateDdMmYyyy}
                                    onScheduleModeChange={handleScheduleModeChange}
                                    onHourClick={handleHourClick}
                                />
                            </Suspense>
                        </div>
                    </>
                </SkeletonSlot>
                <BookingActionBar
                    mode={bookingMode}
                    onBook={openBookingModal}
                    onCancel={handleCancel}
                />
            </div>
        </div>
    );
};
