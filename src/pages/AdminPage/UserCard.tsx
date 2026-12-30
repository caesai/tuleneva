/**
 * @file Строка пользователя в админке: общая карточка человека и действия в одном меню.
 * Меню, почта и журнал монтируются только у открытой строки.
 * Журнал и форма почты сами держат загрузку; журнал, пока он пуст, держит место двумя плашками.
 */
import React, { useEffect, useState } from 'react';
import {
    APIGetUserRoleLog,
    APISetUserEmailLogin,
} from '@/api/user.api.ts';
import { requestJson } from '@/api/requestJson.ts';
import { EmailAuthForm } from '@/components/EmailAuthForm/EmailAuthForm.tsx';
import { MoreIcon } from '@/components/Icons/Icons.tsx';
import { Bone } from '@/components/Skeleton/Bone.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import { ROLE_LABELS, UserCard as UserCardView } from '@/components/UserCard/UserCard.tsx';
import { EMAIL_AUTH_UI_ENABLED } from '@/config/emailAuthUi.ts';
import type { IUser, TRole } from '@/types/user.types.ts';
import {
    canAssignRole,
    canDeleteUser,
    getAssignableRoles,
} from '@/utils/rolePermissions.ts';
import css from './AdminPage.module.css';

/** Строка журнала ролей. */
export interface IRoleLogEntry {
    id: string;
    fromRole: TRole;
    toRole: TRole;
    createdAt: string;
}

interface UserCardProps {
    /** Кого показываем. */
    person: IUser;
    /** Кто смотрит. От него зависят права. */
    actor: IUser;
    /** Меню опасных действий открыто. */
    menuOpen: boolean;
    /** Журнал ролей открыт. */
    roleLogOpen: boolean;
    /** Форма почты открыта. */
    emailFormOpen: boolean;
    onToggleMenu: () => void;
    onToggleRoleLog: () => void;
    onToggleEmail: () => void;
    /** Выбор новой роли ещё не пишет в API. */
    onRolePick: (role: TRole) => void;
    onAskDelete: () => void;
    /** После успешной записи почты страница обновляет список и закрывает форму. */
    onEmailSaved: (updated: IUser) => void;
}

interface UserActionsMenuProps {
    person: IUser;
    actor: IUser;
    name: string;
    roleLogOpen: boolean;
    emailFormOpen: boolean;
    canEditEmail: boolean;
    onToggleRoleLog: () => void;
    onToggleEmail: () => void;
    onRolePick: (role: TRole) => void;
    onAskDelete: () => void;
}

interface UserEmailLoginProps {
    person: IUser;
    actor: IUser;
    onEmailSaved: (updated: IUser) => void;
}

interface UserRoleLogProps {
    userId: string;
    /** Текущая роль: после смены журнал перечитывается. */
    role: TRole;
}

/**
 * Имя для подписей. Фамилия добавляется, если она есть.
 * @param person Пользователь
 * @returns Строка
 */
const displayName = (person: IUser): string =>
    [person.first_name, person.last_name].filter(Boolean).join(' ').trim() || 'Без имени';

/**
 * Меню строки: роль, журнал, почта и удаление.
 * Монтируется, только пока открыта кнопка действий этой строки.
 * @param props Пользователь, права и переключатели панелей
 * @returns Меню
 */
const UserActionsMenu: React.FC<UserActionsMenuProps> = ({
    person,
    actor,
    name,
    roleLogOpen,
    emailFormOpen,
    canEditEmail,
    onToggleRoleLog,
    onToggleEmail,
    onRolePick,
    onAskDelete,
}) => {
    const allowedRoles = getAssignableRoles(actor.role, person.role);
    const assignableRoles = allowedRoles.length > 0 ? allowedRoles : [person.role];
    const roleSelectDisabled = person._id === actor._id || allowedRoles.length === 0;
    const deleteDisabled = !canDeleteUser(actor.role, person.role, person._id === actor._id);

    return (
        <div className={css.menu}>
            <label className={css.menuLabel}>
                Роль
                <select
                    className={css.roleSelect}
                    aria-label={`Роль ${name}`}
                    value={person.role}
                    disabled={roleSelectDisabled}
                    onChange={(event) => onRolePick(event.target.value as TRole)}
                >
                    {assignableRoles.map((role) => (
                        <option key={role} value={role}>
                            {ROLE_LABELS[role]}
                        </option>
                    ))}
                </select>
            </label>
            <button type="button" className={css.menuItem} onClick={onToggleRoleLog}>
                {roleLogOpen ? 'Скрыть журнал' : 'Журнал'}
            </button>
            {canEditEmail ? (
                <button type="button" className={css.menuItem} onClick={onToggleEmail}>
                    {emailFormOpen ? 'Скрыть почту' : 'Почта'}
                </button>
            ) : null}
            <button
                type="button"
                className={`${css.menuItem} ${css.menuDanger}`}
                onClick={onAskDelete}
                disabled={deleteDisabled}
            >
                Удалить
            </button>
        </div>
    );
};

/**
 * Задаёт почту и временный пароль; на почту уходит ссылка подтверждения.
 * При ошибке бросает исключение, чтобы EmailAuthForm не очищал пароль.
 * @param targetId Mongo _id
 * @param targetRole Текущая роль цели
 * @param actorRole Роль того, кто сохраняет
 * @param email Почта
 * @param password Временный пароль
 * @returns Обновлённый пользователь
 */
const saveUserEmailLogin = async (
    targetId: string,
    targetRole: TRole,
    actorRole: TRole,
    email: string,
    password: string,
): Promise<IUser & { pendingConfirmation?: boolean }> => {
    if (!canAssignRole(actorRole, targetRole, targetRole)) {
        const message = 'Недостаточно прав для изменения этого пользователя';
        alert(message);
        throw new Error(message);
    }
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
        return result.data;
    } catch (err) {
        console.error(err);
        if (err instanceof Error) {
            throw err;
        }
        const message = 'Ошибка при сохранении почты';
        alert(message);
        throw new Error(message);
    }
};

/**
 * Форма почты для входа. Загрузка живёт здесь, пока форма смонтирована.
 * @param props Пользователь, кто сохраняет и колбэк после успеха
 * @returns Форма
 */
const UserEmailLogin: React.FC<UserEmailLoginProps> = ({
    person,
    actor,
    onEmailSaved,
}) => {
    const [loading, setLoading] = useState(false);

    /**
     * Отправляет почту и пароль. Пустые поля форма сама не должна слать.
     * @param email Почта
     * @param password Пароль
     */
    const handleSubmit = async (email: string, password: string) => {
        setLoading(true);
        try {
            const updated = await saveUserEmailLogin(
                person._id || '',
                person.role,
                actor.role,
                email,
                password,
            );
            onEmailSaved(updated);
            alert(
                updated.pendingConfirmation
                    ? 'На почту отправлена ссылка для подтверждения.'
                    : 'Почта и пароль сохранены.',
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className={css.userExtra}>
            <EmailAuthForm
                mode="link"
                compact
                submitLabel="Отправить ссылку на почту"
                defaultEmail={person.emailLogin || ''}
                loading={loading}
                onSubmit={({ email, password }) => {
                    if (!email || !password) {
                        return;
                    }
                    return handleSubmit(email, password);
                }}
            />
        </div>
    );
};

/**
 * Журнал смен ролей. Запрос и записи живут здесь, пока панель смонтирована.
 * @param props Id пользователя и текущая роль
 * @returns Журнал
 */
const UserRoleLog: React.FC<UserRoleLogProps> = ({ userId, role }) => {
    const [entries, setEntries] = useState<IRoleLogEntry[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;

        /**
         * Читает журнал этого пользователя.
         * Старые строки не стирает заранее: при повторной загрузке список остаётся на экране.
         */
        const loadRoleLog = async () => {
            setLoading(true);
            try {
                const result = await requestJson<{ entries?: IRoleLogEntry[] }>(
                    () => APIGetUserRoleLog(userId),
                    '',
                    { ignoreErrorBody: true },
                );
                if (cancelled) {
                    return;
                }
                if (result.ok) {
                    setEntries(result.data.entries ?? []);
                } else {
                    if (result.cause !== undefined) {
                        console.error(result.cause);
                    }
                    setEntries([]);
                }
            } catch (err) {
                if (!cancelled) {
                    console.error(err);
                    setEntries([]);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        void loadRoleLog();
        return () => {
            cancelled = true;
        };
    }, [userId, role]);

    return (
        <div className={`${css.inviteHistory} ${css.userExtra}`}>
            <p className={css.inviteHistoryTitle}>Смены ролей</p>
            {loading && entries.length === 0 ? (
                <SkeletonSlot
                    pending
                    label="Загрузка журнала"
                    skeleton={(
                        <>
                            <Bone height={14} />
                            <Bone height={14} width="70%" />
                        </>
                    )}
                />
            ) : entries.length === 0 ? (
                <p className={css.inviteDescription}>Записей нет</p>
            ) : (
                <ul className={css.inviteHistoryList}>
                    {entries.map((entry) => (
                        <li key={entry.id} className={css.inviteRow}>
                            {ROLE_LABELS[entry.fromRole]}
                            {' → '}
                            {ROLE_LABELS[entry.toRole]}
                            {' · '}
                            {new Date(entry.createdAt).toLocaleString('ru-RU')}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

/**
 * Карточка одного пользователя со сменой роли и удалением.
 * Внешний вид строки общий с участниками аренды.
 * Меню, почта и журнал — отдельные куски: каждый монтируется, только пока эта строка его открыла.
 * @param props Пользователь, права и обработчики
 * @returns Карточка
 */
export const UserCard: React.FC<UserCardProps> = ({
    person,
    actor,
    menuOpen,
    roleLogOpen,
    emailFormOpen,
    onToggleMenu,
    onToggleRoleLog,
    onToggleEmail,
    onRolePick,
    onAskDelete,
    onEmailSaved,
}) => {
    const name = displayName(person);
    const canEditEmail = EMAIL_AUTH_UI_ENABLED && canAssignRole(actor.role, person.role, person.role);

    return (
        <UserCardView
            person={person}
            trailing={(
                <button
                    type="button"
                    className={css.iconButton}
                    aria-expanded={menuOpen}
                    aria-label={`Действия ${name}`}
                    onClick={onToggleMenu}
                >
                    <MoreIcon className={css.iconGlyph} />
                </button>
            )}
        >
            {menuOpen ? (
                <UserActionsMenu
                    person={person}
                    actor={actor}
                    name={name}
                    roleLogOpen={roleLogOpen}
                    emailFormOpen={emailFormOpen}
                    canEditEmail={canEditEmail}
                    onToggleRoleLog={onToggleRoleLog}
                    onToggleEmail={onToggleEmail}
                    onRolePick={onRolePick}
                    onAskDelete={onAskDelete}
                />
            ) : null}
            {emailFormOpen && canEditEmail ? (
                <UserEmailLogin
                    person={person}
                    actor={actor}
                    onEmailSaved={onEmailSaved}
                />
            ) : null}
            {roleLogOpen ? (
                <UserRoleLog userId={person._id || ''} role={person.role} />
            ) : null}
        </UserCardView>
    );
};

export { ROLE_LABELS };
