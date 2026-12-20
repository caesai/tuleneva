/**
 * @file Строка пользователя в админке: общая карточка человека и действия в одном меню.
 * Журнал смен ролей, пока он пуст, держит место двумя плашками.
 */
import React from 'react';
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
    roleLogLoading: boolean;
    roleLogEntries: IRoleLogEntry[];
    /** Форма почты открыта. */
    emailFormOpen: boolean;
    emailLoading: boolean;
    onToggleMenu: () => void;
    onToggleRoleLog: () => void;
    onToggleEmail: () => void;
    /** Выбор новой роли ещё не пишет в API. */
    onRolePick: (role: TRole) => void;
    onAskDelete: () => void;
    onSubmitEmail: (email: string, password: string) => Promise<void>;
}

/**
 * Имя для подписей. Фамилия добавляется, если она есть.
 * @param person Пользователь
 * @returns Строка
 */
const displayName = (person: IUser): string =>
    [person.first_name, person.last_name].filter(Boolean).join(' ').trim() || 'Без имени';

/**
 * Карточка одного пользователя со сменой роли и удалением.
 * Внешний вид строки общий с участниками аренды.
 * @param props Пользователь, права и обработчики
 * @returns Карточка
 */
export const UserCard: React.FC<UserCardProps> = ({
    person,
    actor,
    menuOpen,
    roleLogOpen,
    roleLogLoading,
    roleLogEntries,
    emailFormOpen,
    emailLoading,
    onToggleMenu,
    onToggleRoleLog,
    onToggleEmail,
    onRolePick,
    onAskDelete,
    onSubmitEmail,
}) => {
    const name = displayName(person);
    const allowedRoles = getAssignableRoles(actor.role, person.role);
    const assignableRoles = allowedRoles.length > 0 ? allowedRoles : [person.role];
    const roleSelectDisabled = person._id === actor._id || allowedRoles.length === 0;
    const deleteDisabled = !canDeleteUser(actor.role, person.role, person._id === actor._id);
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
            ) : null}
            {emailFormOpen && canEditEmail ? (
                <div className={css.userExtra}>
                <EmailAuthForm
                    mode="link"
                    compact
                    submitLabel="Отправить ссылку на почту"
                    defaultEmail={person.emailLogin || ''}
                    loading={emailLoading}
                    onSubmit={({ email, password }) => {
                        if (!email || !password) {
                            return;
                        }
                        return onSubmitEmail(email, password);
                    }}
                />
                </div>
            ) : null}
            {roleLogOpen ? (
                <div className={`${css.inviteHistory} ${css.userExtra}`}>
                    <p className={css.inviteHistoryTitle}>Смены ролей</p>
                    {roleLogLoading && roleLogEntries.length === 0 ? (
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
                    ) : roleLogEntries.length === 0 ? (
                        <p className={css.inviteDescription}>Записей нет</p>
                    ) : (
                        <ul className={css.inviteHistoryList}>
                            {roleLogEntries.map((entry) => (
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
            ) : null}
        </UserCardView>
    );
};

export { ROLE_LABELS };
