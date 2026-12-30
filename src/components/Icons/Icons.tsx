/**
 * @file Линейные значки одного веса: обводка 1.75, цвет currentColor.
 * Play и pause — заливка, они живут только внутри чёрного круга.
 */
import React from 'react';

interface IconProps {
    className?: string;
}

const line = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
};

/**
 * Общая рамка линейного значка.
 * @param props.className Размер
 * @param props.children Контуры
 * @returns SVG 24×24
 */
const LineIcon: React.FC<IconProps & { children: React.ReactNode }> = ({ className, children }) => (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" {...line}>
        {children}
    </svg>
);

/**
 * Две восьмые под одной балкой. Та же схема, что у прежней ноты, но контуром.
 * @param props.className Размер
 * @returns SVG
 */
export const MusicNoteIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <ellipse cx="6.4" cy="17.4" rx="3.1" ry="2.25" transform="rotate(-28 6.4 17.4)" />
        <ellipse cx="16.6" cy="15.7" rx="3.1" ry="2.25" transform="rotate(-28 16.6 15.7)" />
        <path d="M9.1 16.4V4.6" />
        <path d="M19.2 14.6V7.2" />
        <path d="M9.1 4.6 19.2 7.2" />
    </LineIcon>
);

/**
 * ВКонтакте буквами, без плитки.
 * @param props.className Размер
 * @returns SVG
 */
export const VkIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M3 6.2 7.4 17.8 11.6 6.2" />
        <path d="M13.2 6.2v11.6" />
        <path d="M13.2 12.1 20.8 6.2" />
        <path d="M14.4 11.2 20.8 17.8" />
    </LineIcon>
);

/**
 * YouTube контуром: рамка и треугольник.
 * @param props.className Размер
 * @returns SVG
 */
export const YouTubeIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <rect x="2.75" y="6.25" width="18.5" height="11.5" rx="2.75" />
        <path d="M10.5 9.4v5.2l4.6-2.6z" />
    </LineIcon>
);

/**
 * Скачать: стрелка в лоток. Тот же контур 1.75, что у «Поделиться».
 * @param props.className Размер
 * @returns SVG
 */
export const DownloadIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M12 4v9" />
        <path d="m8 10 4 4 4-4" />
        <path d="M5 17.5v1.25A1.75 1.75 0 0 0 6.75 20.5h10.5A1.75 1.75 0 0 0 19 18.75V17.5" />
    </LineIcon>
);

/**
 * Поделиться: стрелка из рамки.
 * @param props.className Размер
 * @returns SVG
 */
export const ShareIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
        <path d="M16 6 12 2 8 6" />
        <path d="M12 2v13" />
    </LineIcon>
);

/**
 * Ссылка на запись: два звена.
 * @param props.className Размер
 * @returns SVG
 */
export const LinkIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </LineIcon>
);

/**
 * Назад к каталогу.
 * @param props.className Размер
 * @returns SVG
 */
export const ArrowLeftIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M19 12H5" />
        <path d="m12 19-7-7 7-7" />
    </LineIcon>
);

/**
 * Письмо для входа в браузере.
 * @param props.className Размер
 * @returns SVG
 */
export const MailIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m3 7 9 6 9-6" />
    </LineIcon>
);

/**
 * Щит админки.
 * @param props.className Размер
 * @returns SVG
 */
export const ShieldIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M12 3 5 6v6c0 4.2 2.9 7.4 7 8.5 4.1-1.1 7-4.3 7-8.5V6z" />
    </LineIcon>
);

/**
 * Замок закрытого дня. Тот же контур, что у почты и щита.
 * @param props.className Размер
 * @returns SVG
 */
export const LockIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <rect x="5" y="11" width="14" height="9" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </LineIcon>
);

/**
 * Крестик закрытия. Тот же контур 1.75, без заливки.
 * @param props.className Размер
 * @returns SVG
 */
export const CloseIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M6 6 18 18" />
        <path d="M18 6 6 18" />
    </LineIcon>
);

/**
 * Ещё действия: три точки в ряд.
 * @param props.className Размер
 * @returns SVG
 */
export const MoreIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <circle cx="5" cy="12" r="1.4" />
        <circle cx="12" cy="12" r="1.4" />
        <circle cx="19" cy="12" r="1.4" />
    </LineIcon>
);

/**
 * Опубликовать: стрелка вверх из строки.
 * @param props.className Размер
 * @returns SVG
 */
export const PublishIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M12 15V5" />
        <path d="m7.5 9.5 4.5-4.5 4.5 4.5" />
        <path d="M5 19h14" />
    </LineIcon>
);

/**
 * Снять с публикации: стрелка вниз к строке.
 * @param props.className Размер
 * @returns SVG
 */
export const UnpublishIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M12 5v10" />
        <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
        <path d="M5 20h14" />
    </LineIcon>
);

/**
 * Изменить запись.
 * @param props.className Размер
 * @returns SVG
 */
export const PencilIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7.5 18.5 3.5 19.5l1-4Z" />
    </LineIcon>
);

/**
 * Удалить запись.
 * @param props.className Размер
 * @returns SVG
 */
export const TrashIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M4 7h16" />
        <path d="M9 7V5h6v2" />
        <path d="M7 7l1 13h8l1-13" />
    </LineIcon>
);

/**
 * Добавить запись, альбом или плейлист.
 * @param props.className Размер
 * @returns SVG
 */
export const PlusIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M12 5v14" />
        <path d="M5 12h14" />
    </LineIcon>
);

/**
 * Состав подборки: строки списка.
 * @param props.className Размер
 * @returns SVG
 */
export const ListIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M9 7h11" />
        <path d="M9 12h11" />
        <path d="M9 17h11" />
        <path d="M4 7h.01" />
        <path d="M4 12h.01" />
        <path d="M4 17h.01" />
    </LineIcon>
);

/**
 * Поднять запись в составе.
 * @param props.className Размер
 * @returns SVG
 */
export const ChevronUpIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="m6 14 6-6 6 6" />
    </LineIcon>
);

/**
 * Опустить запись в составе.
 * @param props.className Размер
 * @returns SVG
 */
export const ChevronDownIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="m6 10 6 6 6-6" />
    </LineIcon>
);

/**
 * Убрать запись из состава, не удаляя файл.
 * @param props.className Размер
 * @returns SVG
 */
export const MinusIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M5 12h14" />
    </LineIcon>
);

/**
 * Треугольник play. Заливка: только внутри чёрной кнопки.
 * @param props.className Размер
 * @returns SVG
 */
export const PlayIcon: React.FC<IconProps> = ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
        <path fill="currentColor" d="M8.2 5.4v13.2L19 12 8.2 5.4z" />
    </svg>
);

/**
 * Пауза. Заливка, как у play.
 * @param props.className Размер
 * @returns SVG
 */
export const PauseIcon: React.FC<IconProps> = ({ className }) => (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
        <path fill="currentColor" d="M6 5h4.2v14H6V5zm7.8 0H18v14h-4.2V5z" />
    </svg>
);

/**
 * Предыдущая запись.
 * @param props.className Размер
 * @returns SVG
 */
export const PreviousIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M6 5v14" />
        <path d="M18 6 8.5 12 18 18z" />
    </LineIcon>
);

/**
 * Следующая запись.
 * @param props.className Размер
 * @returns SVG
 */
export const NextIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M18 5v14" />
        <path d="M6 6 15.5 12 6 18z" />
    </LineIcon>
);

/**
 * Громкость.
 * @param props.className Размер
 * @returns SVG
 */
export const VolumeIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M11 5 6 9H3v6h3l5 4z" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M18.2 6a8.5 8.5 0 0 1 0 12" />
    </LineIcon>
);

/**
 * Звук выключен.
 * @param props.className Размер
 * @returns SVG
 */
export const VolumeOffIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M11 5 6 9H3v6h3l5 4z" />
        <path d="m16 9 6 6" />
        <path d="m22 9-6 6" />
    </LineIcon>
);

/**
 * Лист журнала. Вход в свою аренду, не в расписание.
 * @param props.className Размер
 * @returns SVG
 */
export const RentIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M6 3.5h9L18.5 7V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V5A1.5 1.5 0 0 1 6 3.5z" />
        <path d="M15 3.5V7h3.5" />
        <path d="M8 12h8" />
        <path d="M8 16h5" />
    </LineIcon>
);

/**
 * Два человека. Плитка «Участники» на главной админки.
 * @param props.className Размер
 * @returns SVG
 */
export const PeopleIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <circle cx="16.35" cy="8.35" r="2.05" />
        <path d="M14.7 14.7a3.3 3.3 0 0 1 4.55 3.1v1.7" />
        <circle cx="9.15" cy="9.15" r="2.45" />
        <path d="M4.15 19.6v-.7a3.9 3.9 0 0 1 3.9-3.9h2.2a3.9 3.9 0 0 1 3.9 3.9v.7" />
    </LineIcon>
);

/**
 * Календарь. Плитка «Брони» на главной админки.
 * @param props.className Размер
 * @returns SVG
 */
export const CalendarIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <rect x="3.75" y="5" width="16.5" height="15.25" rx="2" />
        <path d="M3.75 10h16.5" />
        <path d="M8 3.25v3.5" />
        <path d="M16 3.25v3.5" />
    </LineIcon>
);

/**
 * Цель месяца: два кольца.
 * @param props.className Размер
 * @returns SVG
 */
export const TargetIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <circle cx="12" cy="12" r="8.25" />
        <circle cx="12" cy="12" r="3.75" />
        <path d="M12 2.4v2.1" />
        <path d="M12 19.5v2.1" />
        <path d="M2.4 12h2.1" />
        <path d="M19.5 12h2.1" />
    </LineIcon>
);

/**
 * Доли: круг, разделённый на части.
 * @param props.className Размер
 * @returns SVG
 */
export const SplitIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <circle cx="12" cy="12" r="8.25" />
        <path d="M12 3.75V12l6.4 3.7" />
    </LineIcon>
);

/**
 * Часы в сводке броней.
 * @param props.className Размер
 * @returns SVG
 */
export const ClockIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <circle cx="12" cy="12" r="8.25" />
        <path d="M12 7.5V12l3 2" />
    </LineIcon>
);

/**
 * Сессии: три блока времени подряд.
 * @param props.className Размер
 * @returns SVG
 */
export const SessionsIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <rect x="3.25" y="6.5" width="17.5" height="11" rx="2" />
        <path d="M9 6.5v11" />
        <path d="M15 6.5v11" />
    </LineIcon>
);

/**
 * Строка открывает подробности.
 * @param props.className Размер
 * @returns SVG
 */
export const ChevronRightIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="m9 6 6 6-6 6" />
    </LineIcon>
);

/**
 * Один человек. Роль в списке участников.
 * @param props.className Размер
 * @returns SVG
 */
export const UserIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <circle cx="12" cy="8" r="3" />
        <path d="M5.6 19.2v-.5a4.1 4.1 0 0 1 4.1-4.1h4.6a4.1 4.1 0 0 1 4.1 4.1v.5" />
    </LineIcon>
);

/**
 * Столбцы сводки. Плитка статистики.
 * @param props.className Размер
 * @returns SVG
 */
export const ChartIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <path d="M4 19.25h16" />
        <path d="M7.25 19.25v-6.5" />
        <path d="M12 19.25V6.75" />
        <path d="M16.75 19.25v-3.5" />
    </LineIcon>
);

/**
 * Альбом: конверт и отверстие.
 * @param props.className Размер
 * @returns SVG
 */
export const AlbumIcon: React.FC<IconProps> = ({ className }) => (
    <LineIcon className={className}>
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <circle cx="12" cy="12" r="3.25" />
        <circle cx="12" cy="12" r="0.9" />
    </LineIcon>
);
