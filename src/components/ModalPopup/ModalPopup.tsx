/**
 * @file Общий диалог: заголовок, крестик, содержимое.
 * На узком экране и в Telegram открывается снизу, на широком — по центру.
 * Шапка остаётся на месте, длинное содержимое прокручивается под ней.
 * Пока окно открыто, фокус остаётся внутри, фон inert, при закрытии фокус возвращается.
 */
import React, { type ReactNode, useEffect, useRef } from 'react';
import { CloseIcon } from '@/components/Icons/Icons.tsx';
import css from '@/components/ModalPopup/ModalPopup.module.css';

interface ModalPopupProps {
    /** Флаг видимости */
    isOpen: boolean;
    /** Закрытие по фону, Esc и крестику */
    onClose: () => void;
    /** Заголовок. Без него остаётся только крестик. */
    title?: string;
    /** id заголовка, если на экране два диалога сразу. */
    titleId?: string;
    /** Содержимое */
    children: ReactNode;
}

const FOCUSABLE =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Собирает элементы, между которыми ходит Tab внутри диалога.
 * @param root Корень диалога
 * @returns Список фокусируемых узлов
 */
const focusableIn = (root: HTMLElement): HTMLElement[] =>
    Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (node) => !node.hasAttribute('disabled') && node.tabIndex !== -1 && node.getAttribute('aria-hidden') !== 'true',
    );

/**
 * Помечает соседей диалога inert, чтобы Tab и скринридер не уходили на страницу.
 * Живые области (`data-live-region`) не трогает: тост должен остаться слышен.
 * @param overlay Затемнение вокруг листа
 * @returns Узлы, которым нужно вернуть прежнее состояние
 */
const inertBackground = (overlay: HTMLElement): HTMLElement[] => {
    const marked: HTMLElement[] = [];
    let node: HTMLElement | null = overlay;
    while (node && node !== document.body) {
        const parent: HTMLElement | null = node.parentElement;
        if (!parent) {
            break;
        }
        for (const child of Array.from(parent.children)) {
            if (!(child instanceof HTMLElement) || child === node) {
                continue;
            }
            if (child.hasAttribute('data-live-region') || child.inert) {
                continue;
            }
            child.inert = true;
            marked.push(child);
        }
        node = parent;
    }
    return marked;
};

/**
 * Модальное окно с единой шапкой.
 * @param props Видимость, заголовок и содержимое
 * @returns Диалог или null
 */
export const ModalPopup: React.FC<ModalPopupProps> = ({
    isOpen,
    onClose,
    title,
    titleId = 'modal-title',
    children,
}) => {
    const overlayRef = useRef<HTMLDivElement>(null);
    const sheetRef = useRef<HTMLDivElement>(null);
    const restoreRef = useRef<HTMLElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        if (!isOpen) {
            return undefined;
        }
        restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const overlay = overlayRef.current;
        const sheet = sheetRef.current;
        if (!overlay || !sheet) {
            return undefined;
        }

        const inerted = inertBackground(overlay);
        if (!sheet.hasAttribute('tabindex')) {
            sheet.tabIndex = -1;
        }
        const initial = focusableIn(sheet)[0] ?? sheet;
        initial.focus();

        /**
         * Esc закрывает окно, Tab крутится внутри листа.
         * @param event Клавиша
         */
        const handleKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onCloseRef.current();
                return;
            }
            if (event.key !== 'Tab') {
                return;
            }
            const items = focusableIn(sheet);
            if (items.length === 0) {
                event.preventDefault();
                sheet.focus();
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            if (event.shiftKey && (active === first || active === sheet)) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && active === last) {
                event.preventDefault();
                first.focus();
            }
        };

        window.addEventListener('keydown', handleKey);
        return () => {
            window.removeEventListener('keydown', handleKey);
            for (const node of inerted) {
                node.inert = false;
            }
            const restore = restoreRef.current;
            if (restore && document.contains(restore)) {
                restore.focus();
            }
        };
    }, [isOpen]);

    if (!isOpen) return null;

    return (
        <div ref={overlayRef} className={css.overlay} onClick={onClose}>
            <div
                ref={sheetRef}
                className={css.sheet}
                role="dialog"
                aria-modal="true"
                aria-labelledby={title ? titleId : undefined}
                onClick={(event) => event.stopPropagation()}
            >
                <div className={css.head}>
                    {title ? <h2 id={titleId} className={css.title}>{title}</h2> : null}
                    <button type="button" className={css.close} onClick={onClose} aria-label="Закрыть">
                        <CloseIcon className={css.icon} />
                    </button>
                </div>
                <div className={css.body}>{children}</div>
            </div>
        </div>
    );
};
