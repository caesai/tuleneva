/**
 * @file Раздел инвайтов на /admin/users: кнопка, живые ссылки, история и окна генерации.
 * Состояние и запросы живут в {@link useInvites}; здесь только разметка.
 */
import React from 'react';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import { LinkIcon, PlusIcon } from '@/components/Icons/Icons.tsx';
import { useInvites, type IInviteHistoryItem } from '@/hooks/useInvites.ts';
import { InviteHistorySkeleton } from '@/components/Skeleton/layouts.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import css from './AdminPage.module.css';

/**
 * Короткий код и тихие плашки статуса одной ссылки.
 * Живая строка показывает тип и срок, архивная — «отозвана» или «использована».
 * @param props.item Запись из истории инвайтов
 * @param props.archived Архивная ссылка из блока «История»
 * @returns Строка списка
 */
const InviteLinkRow: React.FC<{
    item: IInviteHistoryItem;
    archived?: boolean;
}> = ({ item, archived = false }) => {
    const status = archived
        ? (item.revokedAt ? 'отозвана' : item.usedAt ? 'использована' : null)
        : (item.multiUse ? `многоразовая (${item.useCount})` : 'одноразовая');

    return (
        <li className={css.inviteRow}>
            <code className={css.inviteCode}>{item.code.slice(0, 8)}…</code>
            <span className={css.inviteMeta}>
                {status ? <span className={css.inviteBadge}>{status}</span> : null}
                {!archived ? (
                    <span className={css.inviteBadge}>
                        до {new Date(item.expiresAt).toLocaleDateString('ru-RU')}
                    </span>
                ) : null}
            </span>
        </li>
    );
};

/**
 * Кнопка приглашения, списки ссылок и модалки настроек и результата.
 * Классы те же, что раньше стояли в {@link AdminPage}, чтобы вёрстка не сдвинулась.
 * @returns Раздел инвайтов
 */
export const InvitesSection: React.FC = () => {
    const invites = useInvites();

    return (
        <>
            <div className={css.inviteSection}>
                <button
                    className={css.inviteButton}
                    onClick={invites.openOptions}
                    disabled={invites.generating}
                >
                    <PlusIcon className={css.inviteIcon} />
                    {invites.generating ? 'Генерация...' : 'Пригласить пользователя'}
                </button>
                {invites.historyLoading && invites.live.length === 0 && invites.history.length === 0 ? (
                    <SkeletonSlot
                        pending
                        label="Загрузка приглашений"
                        skeleton={<InviteHistorySkeleton />}
                    />
                ) : null}
                {(invites.live.length > 0 || invites.history.length > 0) && (
                    <div className={css.inviteHistory}>
                        {invites.live.length > 0 && (
                            <div className={css.inviteHistoryBlock}>
                                <p className={css.inviteHistoryTitle}>
                                    <LinkIcon className={css.historyIcon} />
                                    Живые ссылки
                                </p>
                                <ul className={css.inviteHistoryList}>
                                    {invites.live.map((item) => (
                                        <InviteLinkRow key={item.code} item={item} />
                                    ))}
                                </ul>
                            </div>
                        )}
                        {invites.history.length > 0 && (
                            <div className={css.inviteHistoryBlock}>
                                <p className={css.inviteHistoryTitle}>История</p>
                                <ul className={css.inviteHistoryList}>
                                    {invites.history.slice(0, 10).map((item) => (
                                        <InviteLinkRow key={item.code} item={item} archived />
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <ModalPopup isOpen={invites.optionsOpen} onClose={invites.closeOptions} title="Настройки приглашения">
                <div className={css.inviteModal}>
                    <label className={css.inviteLabel}>Начальная роль</label>
                    <select
                        className={css.roleSelect}
                        value={invites.initialRole}
                        onChange={(e) => invites.setInitialRole(e.target.value as 'guest' | 'user')}
                    >
                        <option value="guest">Гость (ожидает подтверждения)</option>
                        <option value="user">Пользователь</option>
                    </select>
                    <label className={css.inviteLabel}>Способы входа</label>
                    <label>
                        <input
                            type="checkbox"
                            checked={invites.allowTelegram}
                            onChange={(e) => invites.setAllowTelegram(e.target.checked)}
                        />
                        {' '}Telegram Mini App
                    </label>
                    <label>
                        <input
                            type="checkbox"
                            checked={invites.allowWeb}
                            onChange={(e) => invites.setAllowWeb(e.target.checked)}
                        />
                        {' '}Веб-браузер
                    </label>
                    <label>
                        <input
                            type="checkbox"
                            checked={invites.multiUse}
                            onChange={(e) => invites.setMultiUse(e.target.checked)}
                        />
                        {' '}Ссылка для общего чата
                    </label>
                    <button
                        className={css.copyButton}
                        onClick={() => {
                            void invites.generate();
                        }}
                        disabled={invites.generating}
                    >
                        {invites.generating ? 'Генерация...' : 'Сгенерировать ссылку'}
                    </button>
                </div>
            </ModalPopup>

            <ModalPopup isOpen={invites.resultOpen} onClose={invites.closeResult} title="Пригласить пользователя">
                <div className={css.inviteModal}>
                    <p className={css.inviteDescription}>
                        {invites.multiUse
                            ? 'Ссылку можно отправить в общий чат. По ней пройдёт несколько человек, пока вы её не закроете. Сама она погаснет через 7 дней.'
                            : 'Отправьте одноразовую ссылку пользователю. После использования ссылка станет недействительной.'}
                    </p>
                    {invites.inviteLink && invites.allowedProviders.includes('telegram') && (
                        <div className={css.inviteLinkContainer}>
                            <label className={css.inviteLabel}>Telegram Mini App</label>
                            <input
                                className={css.inviteLinkInput}
                                value={invites.inviteLink}
                                readOnly
                                onClick={(e) => (e.target as HTMLInputElement).select()}
                            />
                            <button
                                className={css.copyButton}
                                onClick={() => {
                                    void invites.copyLink();
                                }}
                            >
                                {invites.copied ? 'Скопировано!' : 'Копировать'}
                            </button>
                        </div>
                    )}
                    {invites.webInviteLink && invites.allowedProviders.includes('web') && (
                        <div className={css.inviteLinkContainer}>
                            <label className={css.inviteLabel}>Веб-ссылка</label>
                            <input
                                className={css.inviteLinkInput}
                                value={invites.webInviteLink}
                                readOnly
                                onClick={(e) => (e.target as HTMLInputElement).select()}
                            />
                        </div>
                    )}
                    {invites.multiUse && invites.code && !invites.revoked && (
                        <button
                            className={css.copyButton}
                            onClick={() => {
                                void invites.revoke();
                            }}
                            disabled={invites.revoking}
                        >
                            {invites.revoking ? 'Закрытие...' : 'Закрыть ссылку'}
                        </button>
                    )}
                    {invites.revoked && (
                        <p className={css.inviteDescription}>Ссылка закрыта. Новые регистрации по ней не проходят.</p>
                    )}
                    <button
                        className={css.closeModalButton}
                        onClick={invites.closeResult}
                    >
                        Закрыть
                    </button>
                </div>
            </ModalPopup>
        </>
    );
};
