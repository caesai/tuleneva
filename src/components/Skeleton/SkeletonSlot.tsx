import type { FC, ReactNode } from 'react';
import { useDeferredSkeleton } from '@/hooks/useDeferredSkeleton';
import { FadeIn } from './FadeIn';
import css from './skeleton.module.css';

interface ISkeletonSlotProps {
    /** Ждём первую порцию данных. Повторный запрос при уже показанном содержимом — false. */
    pending: boolean;
    /** Подпись для скринридера */
    label: string;
    skeleton: ReactNode;
    children?: ReactNode;
    /** Класс и на скелет, и на готовый блок: колонка часов должна занимать оставшуюся высоту. */
    className?: string;
}

/**
 * Держит место скелетом. Первые ~180 мс кости едва видны, но занимают ту же высоту,
 * чтобы быстрый ответ не мигал полной волной и не оставлял пустую дыру.
 * Пока pending ложь, остаётся прежнее содержимое.
 * @param props Состояние ожидания и макет скелета
 */
export const SkeletonSlot: FC<ISkeletonSlotProps> = ({
    pending,
    label,
    skeleton,
    children = null,
    className,
}) => {
    const show = useDeferredSkeleton(pending);
    if (!pending) {
        return <FadeIn className={className}>{children}</FadeIn>;
    }
    const hold = [className, show ? undefined : css.hold].filter(Boolean).join(' ') || undefined;
    return (
        <div aria-busy="true" aria-label={label} className={hold}>
            {skeleton}
        </div>
    );
};
