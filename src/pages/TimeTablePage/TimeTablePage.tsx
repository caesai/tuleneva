// src/pages/TimeTablePage/TimeTablePage.tsx
import React, { useState, useEffect, useRef, Suspense, type JSX } from 'react';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { MailIcon, RentIcon } from '@/components/Icons/Icons.tsx';
import { useNavigate } from 'react-router-dom';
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
import { studioTodayMoment } from '@/lib/studioToday.ts';
import type { TRehearsalType } from '@/types/timetable.types';
import { formatDdMmYyyyMoscow, isSlotInPast, isStudioDayBeforeToday } from '../../../shared/studioHours.ts';
import { APICloseStudioDay, APIReopenStudioDay } from '@/api/timetable.api.ts';
import { APIGetMyRent } from '@/api/rent.api.ts';
import { BookingActionBar } from '@/components/BookingActionBar/BookingActionBar.tsx';
import { ClosedDayDialog } from '@/components/ClosedDayDialog/ClosedDayDialog.tsx';
import { ClosedDayNotice } from '@/components/ClosedDayNotice/ClosedDayNotice.tsx';
import { ScheduleDayLock } from '@/components/ScheduleDayLock/ScheduleDayLock.tsx';
import {
    closeSuccessMessage,
    closedDayFailureMessage,
    reopenSuccessMessage,
} from '@/lib/closedDayCopy.ts';
import { APP_PAGE_META, type IPageMeta } from '@/config/siteMeta.ts';
import { canSeeStudioCalendar } from '@/auth/calendarAuth.ts';
import { StudioClosedScreen } from '@/components/StudioClosedScreen/StudioClosedScreen.tsx';
import { usePageMeta } from '@/hooks/usePageMeta.ts';
import { AdminEntryButton } from '@/pages/TimeTablePage/AdminEntryButton.tsx';

/** Head /app, пока календарь закрыт. Без слотов и часов. */
const CLOSED_PAGE_META: IPageMeta = {
    title: 'Запись по приглашению — Тюленева 25',
    description: 'Доступ открывает администратор студии.',
    canonicalPath: '/app',
    robots: 'noindex, nofollow',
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
    const navigate = useNavigate();
    const {
        user,
        capabilities,
        isAuthenticated,
        isLoading: authLoading,
        isInTelegram,
        telegramStartParam,
        registerWithInvite,
    } = useAuth();
    const [stealthMode, setStealthMode] = useState<boolean | null>(null);

    useEffect(() => {
        let cancelled = false;
        fetch('/api/config')
            .then(async (response) => {
                if (!response.ok) {
                    throw new Error('config');
                }
                return response.json() as Promise<{ stealthMode?: boolean }>;
            })
            .then((data) => {
                if (!cancelled) {
                    setStealthMode(data.stealthMode !== false);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setStealthMode(true);
                }
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const accessReady = !authLoading && stealthMode !== null;
    const showCalendar = accessReady && canSeeStudioCalendar(Boolean(stealthMode), user);
    usePageMeta(showCalendar ? APP_PAGE_META : CLOSED_PAGE_META);
    // Календарный день студии (Москва), а не «сегодня» в поясе браузера.
    const [selectedDate, setSelectedDate] = useState<Moment | null>(() => studioTodayMoment());
    // Месяц, для которого грузится подсветка. Та же точка отсчёта, что у выбранного дня.
    const [viewDate, setViewDate] = useState<Moment | null>(() => studioTodayMoment());
    // Состояние для часов, выбранных для бронирования
    const [selectedHours, setSelectedHours] = useState<string[]>([]);
    // Состояние для часов, выбранных для отмены
    const [hoursToCancel, setHoursToCancel] = useState<string[]>([]);
    // Хук для отслеживания сетевого подключения
    const { isOnline } = useNetwork();
    // Хук для toast-уведомлений
    const { toasts, showToast, removeToast } = useToast();
    // Пользовательский хук для получения данных расписания (подсвеченные даты, забронированные часы)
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
    const [closurePending, setClosurePending] = useState(false);
    const [closureDialogOpen, setClosureDialogOpen] = useState(false);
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
    // Состояние видимости модального окна подтверждения бронирования
    const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
    // Состояние для поля "Имя пользователя" в форме бронирования
    // const [bookingUsername, setBookingUsername] = useState('');
    // Состояние для поля "Название коллектива" в форме бронирования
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
    const [showRentLink, setShowRentLink] = useState(false);

    useEffect(() => {
        if (!isAuthenticated || !currentUserId) {
            setShowRentLink(false);
            return;
        }
        let cancelled = false;
        APIGetMyRent()
            .then(async (response) => {
                if (!response.ok) {
                    return;
                }
                const data = await response.json() as { contributor?: boolean };
                if (!cancelled) {
                    setShowRentLink(data.contributor === true);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setShowRentLink(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [isAuthenticated, currentUserId]);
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

    // Показать toast при ошибке загрузки данных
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
        setClosureDialogOpen(false);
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
        setClosureDialogOpen(false);
    };

    const selectedDateDdMmYyyy = selectedDate
        ? moment(selectedDate).format('DD/MM/YYYY')
        : formatDdMmYyyyMoscow(new Date());
    const isSelectedDayBeforeToday = isStudioDayBeforeToday(selectedDateDdMmYyyy);
    const hasBookedHours = bookedHours.length > 0;
    // Бронь только сегодня и позже. Админ на прошедшем дне с бронями открывает сетку, чтобы снять слот.
    const canBookSelectedDate = canManageBookings && !isSelectedDayBeforeToday;
    const canCancelSelectedDate = canManageBookings && (!isSelectedDayBeforeToday || isAdmin);
    const canManageSelectedDate = canBookSelectedDate
        || (canCancelSelectedDate && isSelectedDayBeforeToday && hasBookedHours);

    /**
     * Обрабатывает клики по отдельным часовым слотам.
     * Переключает выбор для бронирования или отмены.
     * Свободный час закрытого дня и свободный прошедший час не выбираются.
     * Свою бронь снять можно; прошедшую бронь снимает только админ.
     *
     * @param {string} hour - Строка часа (например, "14:00").
     */
    const handleHourClick = (hour: string) => {
        // Только подтвержденный авторизованный пользователь может выбирать слоты.
        if (!canManageBookings) {
            return;
        }

        // Проверяем, является ли кликнутый час одним из уже забронированных
        const isBooked = bookedHours.some(b => b.hour === hour);
        const booking = bookedHours.find(b => b.hour === hour);
        const isMyBooking = currentUserId !== '' && String(booking?.userId) === currentUserId;
        const slotIsPast = isSlotInPast(selectedDateDdMmYyyy, hour);

        if (!isBooked && (dayClosed || slotIsPast)) {
            return;
        }

        if (isBooked) {
            if (slotIsPast && !isAdmin) {
                return;
            }
            if (isMyBooking || isAdmin) {
                // Переключаем часы для отмены
                setHoursToCancel(prev =>
                    prev.includes(hour) ? prev.filter(h => h !== hour) : [...prev, hour]
                );
                setSelectedHours([]); // Очищаем часы для бронирования
            }
        } else {
            // Переключаем часы для нового бронирования
            setSelectedHours(prev =>
                prev.includes(hour) ? prev.filter(h => h !== hour) : [...prev, hour]
            );
            setHoursToCancel([]); // Очищаем часы для отмены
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

    const isBookingEnabled = selectedHours.length > 0 && canBookSelectedDate && !dayClosed;
    const isBookingCancelling = hoursToCancel.length > 0 && canCancelSelectedDate;
    const bookingMode = isBookingEnabled ? 'book' : isBookingCancelling ? 'cancel' : null;
    const activeTab = canManageSelectedDate && !isScheduleMode ? 'booking' : 'schedule';

    const getReadonlyMessage = () => {
        if (dayClosed) return 'Студия закрыта. Новые брони не принимаются.';
        if (hasBookedHours) return null;
        if (isSelectedDayBeforeToday) return 'На выбранную дату репетиций не было.';
        if (!capabilities.canManageBookings && !user) {
            return 'Бронирование доступно только авторизованным пользователям.';
        }
        if (isGuest) return 'Ваш аккаунт ожидает подтверждения администратора.';
        return 'Репетиций нет';
    };

    /**
     * Закрывает выбранный день. notify true только с кнопки «Закрыть и уведомить».
     * @param note Комментарий
     * @param notify Подтверждение отправки в Telegram
     */
    const handleCloseDay = async (note: string, notify: boolean) => {
        if (!selectedDate || !isOnline || closurePending) {
            if (!isOnline) {
                showToast('Нет подключения к интернету. Попробуйте позже.', 'error');
            }
            return;
        }
        setClosurePending(true);
        try {
            const response = await APICloseStudioDay(
                moment(selectedDate).format('DD/MM/YYYY'),
                note,
                notify,
            );
            if (!response.ok) {
                showToast(closedDayFailureMessage(response.status), 'error');
                return;
            }
            const body = await response.json() as { notified?: number; affectedUsers?: number };
            showToast(closeSuccessMessage(notify, body), 'success');
            setClosureDialogOpen(false);
            setSelectedHours([]);
            await fetchBookedHours(selectedDate);
            refetch();
        } catch (err) {
            console.error('Close day failed:', err);
            showToast('Не удалось закрыть день.', 'error');
        } finally {
            setClosurePending(false);
        }
    };

    /**
     * Открывает выбранный день. Сообщение в Telegram не отправляется.
     */
    const handleReopenDay = async () => {
        if (!selectedDate || !isOnline || closurePending) {
            if (!isOnline) {
                showToast('Нет подключения к интернету. Попробуйте позже.', 'error');
            }
            return;
        }
        setClosurePending(true);
        try {
            const response = await APIReopenStudioDay(moment(selectedDate).format('DD/MM/YYYY'));
            if (!response.ok) {
                showToast(closedDayFailureMessage(response.status), 'error');
                return;
            }
            showToast(reopenSuccessMessage(), 'success');
            setClosureDialogOpen(false);
            await fetchBookedHours(selectedDate);
            refetch();
        } catch (err) {
            console.error('Reopen day failed:', err);
            showToast('Не удалось открыть день.', 'error');
        } finally {
            setClosurePending(false);
        }
    };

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
            <div className={css.headerSlot}>
                <AppHeader title="Расписание">
                    {showRentLink && (
                        <button
                            type="button"
                            className={css.headerButton}
                            onClick={() => navigate('/app/rent')}
                            aria-label="Аренда"
                            title="Аренда"
                        >
                            <RentIcon className={css.headerIcon} />
                        </button>
                    )}
                    {emailAuth.showEmailLinkForm && (
                        <button
                            type="button"
                            className={css.headerButton}
                            onClick={emailAuth.openEmailLink}
                            aria-label="Вход в браузере"
                            title="Вход в браузере"
                        >
                            <MailIcon className={css.headerIcon} />
                        </button>
                    )}
                    <ScheduleDayLock
                        isAdmin={isAdmin}
                        isClosed={dayClosed}
                        isPast={isSelectedDayBeforeToday}
                        isDayKnown={!hoursLoading}
                        open={closureDialogOpen}
                        pending={closurePending}
                        onClick={() => setClosureDialogOpen(true)}
                    />
                    {isAdmin && (
                        <AdminEntryButton onOpen={() => navigate('/admin')} />
                    )}
                </AppHeader>
            </div>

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
                    open={closureDialogOpen}
                    isClosed={dayClosed}
                    hasBookings={hasBookedHours}
                    pending={closurePending}
                    onDismiss={() => setClosureDialogOpen(false)}
                    onCloseDay={handleCloseDay}
                    onReopen={handleReopenDay}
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
                                    readonlyMessage={getReadonlyMessage()}
                                    canViewUserDetails={canViewUserDetails}
                                    currentUserId={currentUserId}
                                    isAdmin={isAdmin}
                                    isSelectedDayBeforeToday={isSelectedDayBeforeToday}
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
