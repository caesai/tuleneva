/**
 * @file Список пользователей студии. Пока список пуст и запрос идёт, вместо спиннера — скелет строк.
 * Разделы студии открываются с главной админки, не отсюда.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
    APIGetUsers,
    APIUpdateUserRole,
    APIDeleteUser,
    APIGetUserRoleLog,
    APISetUserEmailLogin,
} from '@/api/user.api.ts';
import type { IUser, TRole } from '@/types/user.types.ts';
import { UsersSkeleton } from '@/components/Skeleton/layouts.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import css from './AdminPage.module.css';
import { useAuth } from '@/hooks/useAuth.ts';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import ui from '@/theme/ui.module.css';
import {
    canAssignRole,
    canDeleteUser,
    isAdminLike,
} from '@/utils/rolePermissions.ts';
import { ROLE_LABELS, UserCard, type IRoleLogEntry } from './UserCard.tsx';
import { InvitesSection } from './InvitesSection.tsx';
import { useWebSocket, type WebSocketMessage } from '@/hooks/useWebSocket.ts';
import { requestJson } from '@/api/requestJson.ts';

/**
 * @description Страница администратора для управления пользователями: смена роли,
 * удаление, почта для входа. Инвайт-ссылки рисует {@link InvitesSection}.
 * Доступна только пользователям с ролью admin или super_admin
 * (проверка через {@link isAdminLike}).
 * Журнал аренды и остальные разделы открываются с главной админки.
 *
 * Список грузится только после `authStatus === 'authenticated'`. Пока сессия
 * не готова, на экране лоадер, а не ошибка и не редирект. 401/403 на первом
 * запросе повторяются один раз — токен к этому моменту уже записан.
 * Эффект зависит от примитивных идентификаторов текущего пользователя
 * (`user?._id`, `user?.role`), чтобы исключить цикл
 * "новый объект user на каждый рендер → re-fetch → re-render → ...".
 * @returns {JSX.Element} Разметка страницы или прелоадер/сообщение об ошибке.
 */
/**
 * Список пользователей студии.
 * @returns Страница /admin/users
 */
export const AdminPage: React.FC = () => {
    const [users, setUsers] = useState<IUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [emailLoginUserId, setEmailLoginUserId] = useState<string | null>(null);
    const [emailLoginLoading, setEmailLoginLoading] = useState(false);
    const [roleLogUserId, setRoleLogUserId] = useState<string | null>(null);
    const [roleLogEntries, setRoleLogEntries] = useState<IRoleLogEntry[]>([]);
    const [roleLogLoading, setRoleLogLoading] = useState(false);
    const [query, setQuery] = useState('');
    const [roleFilter, setRoleFilter] = useState<'all' | TRole>('all');
    const [openMenuId, setOpenMenuId] = useState<string | null>(null);
    const [roleConfirm, setRoleConfirm] = useState<{
        id: string;
        name: string;
        from: TRole;
        to: TRole;
    } | null>(null);
    const [deleteConfirm, setDeleteConfirm] = useState<{
        id: string;
        name: string;
        role: TRole;
    } | null>(null);
    const { user, authStatus } = useAuth();
    const userId = user?._id;
    const userRole = user?.role;

    /**
     * @description Загружает список пользователей.
     * @param [options.silent] - Без полноэкранного лоадера (WebSocket-обновление).
     * @returns {Promise<void>}
     */
    const fetchUsers = useCallback(async (options: { silent?: boolean } = {}) => {
        if (!options.silent) {
            setLoading(true);
        }
        try {
            const result = await requestJson<IUser[]>(
                () => APIGetUsers(),
                'Failed to fetch users',
                { retryUnauthorized: true, ignoreErrorBody: true },
            );
            if (result.ok) {
                setUsers(result.data);
                setError(null);
            } else if (result.cause !== undefined) {
                if (!options.silent) {
                    setError('An error occurred');
                }
                console.error(result.cause);
            } else if (!options.silent) {
                setError('Failed to fetch users');
            }
        } catch (err) {
            if (!options.silent) {
                setError('An error occurred');
            }
            console.error(err);
        } finally {
            if (!options.silent) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        if (authStatus === 'loading') {
            return;
        }
        if (authStatus !== 'authenticated' || !userRole || !isAdminLike(userRole)) {
            setLoading(false);
            return;
        }
        fetchUsers();
    }, [authStatus, userId, userRole, fetchUsers]);

    /**
     * При регистрации/инвайте/смене роли без Telegram-уведомлений
     * админка обновляет список по WebSocket `users_update`.
     */
    const handleUsersSocketMessage = useCallback(
        (message: WebSocketMessage) => {
            if (message.type !== 'users_update') {
                return;
            }
            if (!userRole || !isAdminLike(userRole)) {
                return;
            }
            void fetchUsers({ silent: true });
        },
        [fetchUsers, userRole],
    );

    useWebSocket({
        onMessage: handleUsersSocketMessage,
    });

    const handleRoleChange = async (userId: string, newRole: TRole, targetRole: TRole) => {
        if (!user || !canAssignRole(user.role, targetRole, newRole)) {
            alert('Недостаточно прав для изменения роли');
            return;
        }

        try {
            const result = await requestJson<void>(
                () => APIUpdateUserRole(userId || '', newRole),
                'Failed to update role',
                { emptySuccess: true },
            );
            if (result.ok) {
                setUsers(prev => prev.map(u => u._id === userId ? { ...u, role: newRole } : u));
                if (roleLogUserId === userId) {
                    void loadRoleLog(userId);
                }
            } else if (result.cause !== undefined) {
                console.error(result.cause);
                alert('An error occurred');
            } else {
                alert(result.error);
            }
        } catch (err) {
            console.error(err);
            alert('An error occurred');
        }
    };

    /**
     * Загружает журнал смен ролей для пользователя.
     * @param targetId - Mongo _id
     */
    const loadRoleLog = async (targetId: string) => {
        setRoleLogLoading(true);
        try {
            const result = await requestJson<{ entries?: IRoleLogEntry[] }>(
                () => APIGetUserRoleLog(targetId),
                '',
                { ignoreErrorBody: true },
            );
            if (result.ok) {
                setRoleLogEntries(result.data.entries ?? []);
            } else {
                if (result.cause !== undefined) {
                    console.error(result.cause);
                }
                setRoleLogEntries([]);
            }
        } catch (err) {
            console.error(err);
            setRoleLogEntries([]);
        } finally {
            setRoleLogLoading(false);
        }
    };

    /**
     * Открывает или закрывает журнал ролей у строки пользователя.
     * @param targetId - Mongo _id
     */
    const toggleRoleLog = (targetId: string) => {
        if (roleLogUserId === targetId) {
            setRoleLogUserId(null);
            setRoleLogEntries([]);
            return;
        }
        setRoleLogUserId(targetId);
        void loadRoleLog(targetId);
    };

    /**
     * Задаёт почту и временный пароль; на почту уходит ссылка подтверждения.
     * При ошибке бросает исключение, чтобы EmailAuthForm не очищал пароль.
     */
    const handleSetEmailLogin = async (
        targetId: string,
        targetRole: TRole,
        email: string,
        password: string,
    ) => {
        if (!user || !canAssignRole(user.role, targetRole, targetRole)) {
            const message = 'Недостаточно прав для изменения этого пользователя';
            alert(message);
            throw new Error(message);
        }
        setEmailLoginLoading(true);
        try {
            const result = await requestJson<IUser & { pendingConfirmation?: boolean }>(
                () => APISetUserEmailLogin(targetId, email, password),
                'Не удалось сохранить почту',
            );
            if (!result.ok) {
                if (result.cause !== undefined) {
                    throw result.cause;
                }
                alert(result.error);
                throw new Error(result.error);
            }
            const updated = result.data;
            setUsers((prev) =>
                prev.map((u) => (u._id === targetId ? { ...u, ...updated } : u)),
            );
            setEmailLoginUserId(null);
            alert(
                updated.pendingConfirmation
                    ? 'На почту отправлена ссылка для подтверждения.'
                    : 'Почта и пароль сохранены.',
            );
        } catch (err) {
            console.error(err);
            if (err instanceof Error) {
                throw err;
            }
            const message = 'Ошибка при сохранении почты';
            alert(message);
            throw new Error(message);
        } finally {
            setEmailLoginLoading(false);
        }
    };

    const handleDeleteUser = async (userId: string, targetRole: TRole) => {
        if (!user || !canDeleteUser(user.role, targetRole, userId === user._id)) {
            alert('Недостаточно прав для удаления пользователя');
            return;
        }

        try {
            const result = await requestJson<void>(
                () => APIDeleteUser(userId || ''),
                'Failed to delete user',
                { emptySuccess: true },
            );
            if (result.ok) {
                setUsers(prev => prev.filter(u => u._id !== userId));
            } else if (result.cause !== undefined) {
                console.error(result.cause);
                alert('An error occurred');
            } else {
                alert(result.error);
            }
        } catch (err) {
            console.error(err);
            alert('An error occurred');
        }
    };

    const usersPending = (authStatus === 'loading' || loading) && users.length === 0;
    if (error && users.length === 0 && !usersPending) return <div className={css.error}>{error}</div>;

    const visibleUsers = users.filter((person) => {
        if (roleFilter !== 'all' && person.role !== roleFilter) {
            return false;
        }
        const needle = query.trim().toLowerCase();
        if (!needle) {
            return true;
        }
        const haystack = [
            person.first_name,
            person.last_name,
            person.username,
            person.bandName,
            person.emailLogin,
        ].filter(Boolean).join(' ').toLowerCase();
        return haystack.includes(needle);
    });

    const personName = (person: IUser) =>
        [person.first_name, person.last_name].filter(Boolean).join(' ').trim() || 'Без имени';

    return (
        <div className={css.adminPage}>
            <AppHeader title="Управление пользователями" backTo="/admin" backLabel="К разделам" />
            {error ? <div className={css.error}>{error}</div> : null}
            <div className={css.shell}>
            <InvitesSection />

            <div className={css.filters}>
                <input
                    className={css.search}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Имя, username, коллектив"
                    aria-label="Поиск пользователей"
                />
                <select
                    className={css.roleSelect}
                    aria-label="Фильтр по роли"
                    value={roleFilter}
                    onChange={(event) => setRoleFilter(event.target.value as 'all' | TRole)}
                >
                    <option value="all">Все роли</option>
                    {(Object.keys(ROLE_LABELS) as TRole[]).map((role) => (
                        <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                    ))}
                </select>
            </div>

            <SkeletonSlot
                pending={usersPending}
                label="Загрузка пользователей"
                skeleton={<UsersSkeleton />}
            >
            {!user || visibleUsers.length === 0 ? (
                <p className={css.inviteDescription}>Никого не нашли.</p>
            ) : (
                <div className={css.userGrid}>
                    {visibleUsers.map((person) => (
                        <UserCard
                            key={person._id}
                            person={person}
                            actor={user}
                            menuOpen={openMenuId === person._id}
                            roleLogOpen={roleLogUserId === person._id}
                            roleLogLoading={roleLogLoading && roleLogUserId === person._id}
                            roleLogEntries={roleLogUserId === person._id ? roleLogEntries : []}
                            emailFormOpen={emailLoginUserId === person._id}
                            emailLoading={emailLoginLoading}
                            onToggleMenu={() => {
                                setOpenMenuId((current) => (current === person._id ? null : person._id || null));
                            }}
                            onToggleRoleLog={() => toggleRoleLog(person._id || '')}
                            onToggleEmail={() => {
                                setEmailLoginUserId((current) => (
                                    current === person._id ? null : person._id || null
                                ));
                            }}
                            onRolePick={(nextRole) => {
                                if (!person._id || nextRole === person.role) {
                                    return;
                                }
                                setRoleConfirm({
                                    id: person._id,
                                    name: personName(person),
                                    from: person.role,
                                    to: nextRole,
                                });
                            }}
                            onAskDelete={() => {
                                if (!person._id) {
                                    return;
                                }
                                setDeleteConfirm({
                                    id: person._id,
                                    name: personName(person),
                                    role: person.role,
                                });
                            }}
                            onSubmitEmail={(email, password) => handleSetEmailLogin(
                                person._id || '',
                                person.role,
                                email,
                                password,
                            )}
                        />
                    ))}
                </div>
            )}
            </SkeletonSlot>

            <ModalPopup
                isOpen={roleConfirm !== null}
                onClose={() => setRoleConfirm(null)}
                title={roleConfirm ? `Назначить роль «${ROLE_LABELS[roleConfirm.to]}» пользователю ${roleConfirm.name}?` : undefined}
            >
                {roleConfirm ? (
                    <div className={ui.actions}>
                        <button type="button" className={ui.secondary} onClick={() => setRoleConfirm(null)}>
                            Отмена
                        </button>
                        <button
                            type="button"
                            className={ui.primary}
                            onClick={() => {
                                const pending = roleConfirm;
                                setRoleConfirm(null);
                                void handleRoleChange(pending.id, pending.to, pending.from);
                            }}
                        >
                            Назначить
                        </button>
                    </div>
                ) : null}
            </ModalPopup>

            <ModalPopup
                isOpen={deleteConfirm !== null}
                onClose={() => setDeleteConfirm(null)}
                title={deleteConfirm ? `Удалить пользователя ${deleteConfirm.name}?` : undefined}
            >
                {deleteConfirm ? (
                    <div className={ui.stack}>
                        <p className={ui.lead}>Это нельзя отменить.</p>
                        <div className={ui.actions}>
                            <button type="button" className={ui.secondary} onClick={() => setDeleteConfirm(null)}>
                                Отмена
                            </button>
                            <button
                                type="button"
                                className={ui.danger}
                                onClick={() => {
                                    const pending = deleteConfirm;
                                    setDeleteConfirm(null);
                                    void handleDeleteUser(pending.id, pending.role);
                                }}
                            >
                                Удалить
                            </button>
                        </div>
                    </div>
                ) : null}
            </ModalPopup>
            </div>
        </div>
    );
};
