/**
 * @file Общая карточка человека: аватар, имя, роль и username.
 * Её показывают список на /admin/users и участники аренды на /admin/rent.
 */
import React from 'react';
import { ShieldIcon, UserIcon } from '@/components/Icons/Icons.tsx';
import { SafeAvatar } from '@/components/SafeAvatar/SafeAvatar.tsx';
import type { IUser, TRole } from '@/types/user.types.ts';
import css from './UserCard.module.css';

const ROLE_LABELS: Record<TRole, string> = {
    guest: 'Гость',
    user: 'Пользователь',
    admin: 'Администратор',
    super_admin: 'Супер администратор',
};

interface UserCardProps {
    /** Кого показываем. */
    person: IUser;
    /** Правый значок или кнопка действий. */
    trailing?: React.ReactNode;
    /**
     * Блоки под строкой: меню роли, журнал.
     * На /admin/rent не передаётся: там карточка сама открывает человека.
     */
    children?: React.ReactNode;
    /** Вся карточка открывает подробности. */
    onOpen?: () => void;
    /** Дополнительная строка, например «Пользователь удалён». */
    note?: string;
    /** Скрыть плашку роли, если роли в данных нет. */
    showRole?: boolean;
}

/**
 * Имя для подписей. Фамилия добавляется, если она есть.
 * @param person Пользователь
 * @returns Строка
 */
const userCardName = (person: IUser): string =>
    [person.first_name, person.last_name].filter(Boolean).join(' ').trim() || 'Без имени';

/**
 * Карточка одного человека в том же виде, что на /admin/users.
 * @param props Пользователь, правый значок и, при необходимости, действие по нажатию
 * @returns Карточка
 */
export const UserCard: React.FC<UserCardProps> = ({
    person,
    trailing,
    children,
    onOpen,
    note,
    showRole = true,
}) => {
    const name = userCardName(person);
    const meta = [person.bandName, person.emailLogin].filter(Boolean).join(' · ');
    const body = (
        <>
            <SafeAvatar
                src={person.photo_url || undefined}
                fallback={name.charAt(0).toUpperCase() || '?'}
                sx={{ width: 40, height: 40, fontSize: 15 }}
            />
            <div className={css.userIdentity}>
                <div className={css.userTitleRow}>
                    <p className={css.userName}>{name}</p>
                    {showRole ? (
                        <span className={css.rolePill}>
                            {person.role === 'admin' || person.role === 'super_admin'
                                ? <ShieldIcon className={css.roleIcon} />
                                : <UserIcon className={css.roleIcon} />}
                            {ROLE_LABELS[person.role]}
                        </span>
                    ) : null}
                </div>
                <p className={css.userHandle}>
                    {person.username ? `@${person.username}` : 'без username'}
                </p>
                {meta ? <p className={css.userMeta}>{meta}</p> : null}
                {note ? <p className={css.userMeta}>{note}</p> : null}
            </div>
            {trailing ? <div className={css.trailing}>{trailing}</div> : <span className={css.trailing} />}
            {children}
        </>
    );

    if (onOpen) {
        return (
            <button
                type="button"
                className={css.userCard}
                aria-haspopup="dialog"
                aria-label={name}
                onClick={onOpen}
            >
                {body}
            </button>
        );
    }

    return (
        <article className={css.userCard}>
            {body}
        </article>
    );
};

export { ROLE_LABELS };
