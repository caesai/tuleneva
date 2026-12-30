/**
 * @file Дата платежа и карточка участника журнала аренды.
 */
import type { IUser } from '@/types/user.types.ts';
import type { RentParticipantView } from '../../../shared/rentLedger.ts';

/**
 * Дата платежа по календарю Москвы.
 * @param iso Метка из журнала
 * @returns Короткая дата
 */
export const formatPaidOn = (iso: string): string => (
    new Date(iso).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' })
);

/**
 * Карточка участника из журнала и, если человек ещё в студии, из списка пользователей.
 * Username журнала дополняет пустое поле списка. Роль показывается только из списка.
 * @param person Участник журнала
 * @param users Люди студии
 * @returns Человек для общей карточки и признак известной роли
 */
export const participantCard = (
    person: RentParticipantView,
    users: IUser[],
): { person: IUser; showRole: boolean } => {
    const account = users.find((candidate) => candidate._id === person.userId);
    if (!account) {
        return {
            showRole: false,
            person: {
                _id: person.userId,
                first_name: person.displayName,
                username: person.username ?? undefined,
                role: 'user',
            },
        };
    }
    return {
        showRole: true,
        person: {
            ...account,
            username: account.username || person.username || undefined,
        },
    };
};
