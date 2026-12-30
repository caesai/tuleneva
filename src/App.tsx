/**
 * @file Маршруты приложения. Ленивые страницы при битом чанке обновляются один раз.
 * /admin — плитки разделов. Список людей на /admin/users.
 * /admin/messages — письма с главной, только super_admin.
 * Сводка броней живёт отдельно от журнала аренды.
 * Статистика музыки — /admin/stats, графики не входят в первый чанк /music и /app.
 * Публичная /music и /admin/music сидят в оболочке общего плеера: мини-полоса держит управление при прокрутке.
 */
import React, { useEffect, useState, Suspense } from 'react';
import { lazyWithRetry } from '@/boot/lazyWithRetry.ts';
import { ChunkReloadReset } from '@/boot/ChunkReloadReset.tsx';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ScrollToTop } from '@/navigation/ScrollToTop.tsx';
import { ListenAttribution } from '@/music/ListenAttribution.tsx';
import { swipeBehavior } from '@telegram-apps/sdk-react';
import { AppRoot } from '@telegram-apps/telegram-ui';
import { ThemeProvider } from '@mui/material/styles';
import { appTheme } from '@/theme/appTheme.ts';
import ui from '@/theme/ui.module.css';
import { useSafeLaunchParams } from '@/telegram/useSafeLaunchParams.ts';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import { useAuth } from '@/hooks/useAuth.ts';
import { RouteSkeleton } from '@/components/Skeleton/layouts.tsx';
import { LandingScreen } from '@/components/LandingScreen/LandingScreen.tsx';
import { AdminRoute } from '@/components/AdminRoute/AdminRoute.tsx';
import { NetworkProvider } from '@/contexts/NetworkContext.tsx';
import { WebSocketProvider } from '@/contexts/WebSocketContext.tsx';
import { useToast } from '@/hooks/useToast.ts';
import { ToastContainer } from '@/components/Toast/Toast.tsx';
import { EmailAuthForm } from '@/components/EmailAuthForm/EmailAuthForm.tsx';
import { getTelegramEnvironment } from '@/telegram/env.ts';
import { useLandingInvite } from '@/auth/useInviteEntry.ts';
import { useEmailAuth } from '@/auth/useEmailAuth.ts';
import { EMAIL_AUTH_UI_ENABLED } from '@/config/emailAuthUi.ts';

const TimeTablePage = lazyWithRetry(() =>
    import('@/pages/TimeTablePage/TimeTablePage.tsx').then((m) => ({ default: m.TimeTablePage })),
);

const AdminHomePage = lazyWithRetry(() =>
    import('@/pages/AdminHomePage/AdminHomePage.tsx').then((m) => ({ default: m.AdminHomePage })),
);

const AdminPage = lazyWithRetry(() =>
    import('@/pages/AdminPage/AdminPage.tsx').then((m) => ({ default: m.AdminPage })),
);

const MusicPage = lazyWithRetry(() =>
    import('@/pages/MusicPage/MusicPage.tsx').then((m) => ({ default: m.MusicPage })),
);

const MusicCollectionPage = lazyWithRetry(() =>
    import('@/pages/MusicPage/MusicCollectionPage.tsx').then((m) => ({ default: m.MusicCollectionPage })),
);

const MusicLayout = lazyWithRetry(() =>
    import('@/pages/MusicPage/MusicLayout.tsx').then((m) => ({ default: m.MusicLayout })),
);

const AdminMusicPage = lazyWithRetry(() =>
    import('@/pages/AdminMusicPage/AdminMusicPage.tsx').then((m) => ({ default: m.AdminMusicPage })),
);

const AdminStatsPage = lazyWithRetry(() =>
    import('@/pages/AdminStatsPage/AdminStatsPage.tsx').then((m) => ({ default: m.AdminStatsPage })),
);

const AdminRentPage = lazyWithRetry(() =>
    import('@/pages/AdminRentPage/AdminRentPage.tsx').then((m) => ({ default: m.AdminRentPage })),
);

const AdminBookingsPage = lazyWithRetry(() =>
    import('@/pages/AdminBookingsPage/AdminBookingsPage.tsx').then((m) => ({ default: m.AdminBookingsPage })),
);

const AdminMessagesPage = lazyWithRetry(() =>
    import('@/pages/AdminMessagesPage/AdminMessagesPage.tsx').then((m) => ({ default: m.AdminMessagesPage })),
);

const RentPage = lazyWithRetry(() =>
    import('@/pages/RentPage/RentPage.tsx').then((m) => ({ default: m.RentPage })),
);

const IndexPage: React.FC = () => {
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isLinkEmailOpen, setIsLinkEmailOpen] = useState(false);
    const [linkEmailLoading, setLinkEmailLoading] = useState(false);
    const closeModal = () => setIsModalOpen(false);

    const { isTelegram } = useSafeLaunchParams();
    const isInTelegram = isTelegram && getTelegramEnvironment();

    const {
        user,
        isLoading,
        isAuthenticated,
        register,
        registerWithInvite,
    } = useAuth();
    const { linkEmailPassword } = useEmailAuth();
    const { toasts, showToast, removeToast } = useToast();

    const {
        isInviteModalOpen,
        setIsInviteModalOpen,
        inviteLoading,
        inviteChecking,
        webFirstName,
        setWebFirstName,
        webLastName,
        setWebLastName,
        showWebInviteForm,
        handleInviteRequestAccess,
    } = useLandingInvite({
        isLoading,
        isAuthenticated,
        user,
        isInTelegram: Boolean(isInTelegram),
        registerWithInvite,
        showToast,
        onWebInviteSuccess: () => {
            if (EMAIL_AUTH_UI_ENABLED) {
                setIsLinkEmailOpen(true);
            }
        },
    });

    const handleConfirm = () => {
        closeModal();
    };

    const handleRequestAccess = async () => {
        try {
            await register();
            showToast('Запрос на доступ отправлен администратору.', 'success');
        } catch (err) {
            console.error('Request access failed:', err);
            showToast('Не удалось отправить запрос.', 'error');
        }
    };

    return (
        <>
            <ToastContainer toasts={toasts} onRemove={removeToast} />
            <ModalPopup isOpen={isModalOpen} onClose={closeModal} title="Тюленева 25">
                <div className={ui.stack}>
                    <p className={ui.lead}>
                        {isAuthenticated && user?.role === 'guest'
                            ? 'Ваш аккаунт ожидает подтверждения администратором. Вы пока не можете бронировать репетиции.'
                            : 'Для доступа к бронированию необходима авторизация.'}
                    </p>
                    <div className={ui.actions}>
                        <button type="button" className={ui.secondary} onClick={handleConfirm}>
                            Понятно
                        </button>
                        {user?.role === 'guest' && (
                            <button type="button" className={ui.primary} onClick={handleRequestAccess}>
                                Запросить доступ
                            </button>
                        )}
                    </div>
                </div>
            </ModalPopup>

            {/* Модальное окно для инвайт-ссылки */}
            <ModalPopup isOpen={isInviteModalOpen} onClose={() => setIsInviteModalOpen(false)} title="Тюленева 25">
                <form
                    className={ui.stack}
                    onSubmit={(event) => {
                        event.preventDefault();
                        void handleInviteRequestAccess();
                    }}
                >
                    <p className={ui.lead}>
                        {showWebInviteForm
                            ? 'Вы были приглашены. Заполните форму, чтобы запросить доступ к бронированию репетиций.'
                            : 'Вы были приглашены. Нажмите кнопку ниже, чтобы запросить доступ к бронированию репетиций.'}
                    </p>
                    {showWebInviteForm && (
                        <>
                            <label className={ui.label}>
                                Имя
                                <input
                                    className={ui.field}
                                    type="text"
                                    name="given-name"
                                    autoComplete="given-name"
                                    placeholder="Имя"
                                    value={webFirstName}
                                    onChange={(e) => setWebFirstName(e.target.value)}
                                    required
                                />
                            </label>
                            <label className={ui.label}>
                                Фамилия
                                <input
                                    className={ui.field}
                                    type="text"
                                    name="family-name"
                                    autoComplete="family-name"
                                    placeholder="Фамилия"
                                    value={webLastName}
                                    onChange={(e) => setWebLastName(e.target.value)}
                                />
                            </label>
                        </>
                    )}
                    <div className={ui.actions}>
                        <button
                            type="submit"
                            className={ui.primary}
                            disabled={inviteLoading}
                        >
                            {inviteLoading ? 'Отправка...' : 'Запросить доступ'}
                        </button>
                    </div>
                </form>
            </ModalPopup>

            <ModalPopup
                isOpen={EMAIL_AUTH_UI_ENABLED && isLinkEmailOpen}
                onClose={() => setIsLinkEmailOpen(false)}
                title="Привяжите почту"
            >
                <div className={ui.stack}>
                    <p className={ui.lead}>
                        Без почты сессия в браузере действует одни сутки. После
                        подтверждения письма сможете войти снова. Можно закрыть
                        и привязать позже в расписании.
                    </p>
                    <EmailAuthForm
                        mode="link"
                        submitLabel="Привязать почту"
                        loading={linkEmailLoading}
                        onSubmit={async ({ email, password }) => {
                            if (!email || !password) return;
                            setLinkEmailLoading(true);
                            try {
                                const result = await linkEmailPassword(email, password);
                                if (result.pendingConfirmation) {
                                    showToast(
                                        'Проверьте почту — перейдите по ссылке для подтверждения.',
                                        'success',
                                    );
                                } else {
                                    showToast('Почта привязана.', 'success');
                                }
                                setIsLinkEmailOpen(false);
                            } catch (err) {
                                showToast(
                                    err instanceof Error
                                        ? err.message
                                        : 'Не удалось привязать почту. Если SMTP не настроен, попробуйте позже.',
                                    'error',
                                );
                                throw err;
                            } finally {
                                setLinkEmailLoading(false);
                            }
                        }}
                    />
                    <div className={ui.actions}>
                        <button type="button" className={ui.secondary} onClick={() => setIsLinkEmailOpen(false)}>
                            Позже
                        </button>
                    </div>
                </div>
            </ModalPopup>

            <LandingScreen inviteChecking={inviteChecking} />
        </>
    );
};

/**
 * Корневой маршрутизатор студии.
 * @returns Дерево маршрутов
 */
const App: React.FC = () => {
    const { launchParams: lp } = useSafeLaunchParams();

    useEffect(() => {
        try {
            if (swipeBehavior.mount.isAvailable()) {
                swipeBehavior.mount();
            }
        } catch (e) {
            console.warn('Swipe behavior mount failed:', e);
        }
    }, []);

    const platform = ['macos', 'ios'].includes(lp.tgWebAppPlatform) ? 'ios' : 'base';

    return (
        <ThemeProvider theme={appTheme}>
        <AppRoot appearance="light" platform={platform}>
            <NetworkProvider>
                <WebSocketProvider>
                    <BrowserRouter>
                        <ScrollToTop />
                        <ListenAttribution />
                        <Suspense fallback={<RouteSkeleton />}>
                            <ChunkReloadReset />
                            <Routes>
                                <Route path="/" element={<IndexPage />} />
                                <Route path="/app" element={<TimeTablePage />} />
                                <Route path="/app/rent" element={<RentPage />} />
                                <Route element={<MusicLayout />}>
                                    <Route element={<MusicPage />}>
                                        <Route path="/music" />
                                        <Route path="/music/track/:trackId" />
                                        <Route path="/music/:trackId" />
                                    </Route>
                                    <Route path="/music/album/:id" element={<MusicCollectionPage />} />
                                    <Route path="/music/playlist/:id" element={<MusicCollectionPage />} />
                                </Route>
                                <Route
                                    path="/admin"
                                    element={
                                        <AdminRoute>
                                            <AdminHomePage />
                                        </AdminRoute>
                                    }
                                />
                                <Route
                                    path="/admin/users"
                                    element={
                                        <AdminRoute>
                                            <AdminPage />
                                        </AdminRoute>
                                    }
                                />
                                <Route
                                    element={
                                        <AdminRoute>
                                            <MusicLayout />
                                        </AdminRoute>
                                    }
                                >
                                    <Route path="/admin/music" element={<AdminMusicPage />} />
                                </Route>
                                <Route
                                    path="/admin/stats"
                                    element={
                                        <AdminRoute>
                                            <AdminStatsPage />
                                        </AdminRoute>
                                    }
                                />
                                <Route
                                    path="/admin/rent"
                                    element={
                                        <AdminRoute>
                                            <AdminRentPage />
                                        </AdminRoute>
                                    }
                                />
                                <Route
                                    path="/admin/bookings"
                                    element={
                                        <AdminRoute>
                                            <AdminBookingsPage />
                                        </AdminRoute>
                                    }
                                />
                                <Route
                                    path="/admin/messages"
                                    element={
                                        <AdminRoute superAdminOnly>
                                            <AdminMessagesPage />
                                        </AdminRoute>
                                    }
                                />
                            </Routes>
                        </Suspense>
                    </BrowserRouter>
                </WebSocketProvider>
            </NetworkProvider>
        </AppRoot>
        </ThemeProvider>
    );
};

export default App;
