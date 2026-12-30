import type { FC, ReactNode } from 'react';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import css from './skeleton.module.css';

/**
 * Коротко проявляет уже готовый блок. При уменьшенном движении класс не ставится.
 * @param props.children Содержимое
 * @param props.className Класс раскладки, если блоку нужна высота родителя
 */
export const FadeIn: FC<{ children: ReactNode; className?: string }> = ({ children, className }) => {
    const reduced = usePrefersReducedMotion();
    const motion = reduced ? undefined : css.fade;
    const name = [className, motion].filter(Boolean).join(' ') || undefined;
    return <div className={name}>{children}</div>;
};
