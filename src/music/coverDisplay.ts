/**
 * @file Какой лёгкий кадр ставить в герой и в плеер.
 * Ширина считается из колонки страницы: до 440px, с 800px — до 720px, поля 16px.
 * Те же числа, что в MusicPage.module.css. Плеер на подборке повторяет URL героя,
 * если sha256 обложки совпал, и не качает второй файл.
 */
import { useEffect, useState } from 'react';
import { collectionCoverDisplayUrl, trackCoverDisplayUrl } from '@/api/music.api.ts';
import {
    COVER_PAGE_WIDTHS,
    type CoverPageWidth,
} from '../../shared/coverPage.ts';

/** С этой ширины окна колонка становится 720px. Совпадает с CSS. */
const COLUMN_BREAKPOINT = 800;

/** Узкая колонка, px. */
const NARROW_COLUMN = 440;

/** Широкая колонка, px. */
const WIDE_COLUMN = 720;

/** Горизонтальные поля страницы, по 16px. */
const PAGE_PADDING_X = 32;

/** Запас, если окно ещё не измерилось. */
const FALLBACK_VIEWPORT = 390;

/**
 * Ширина WebP для героя.
 * @description Если устройству нужно больше 960 px, берём 1200 — потолок сохранённого JPEG.
 * @param viewportWidth Ширина окна, CSS-пиксели
 * @param devicePixelRatio Плотность. 0 и мусор считаются как 1
 * @returns 960 или 1200
 */
export const coverDisplayWidth = (
    viewportWidth: number,
    devicePixelRatio: number,
): CoverPageWidth => {
    const viewport = Number.isFinite(viewportWidth) && viewportWidth > 0
        ? viewportWidth
        : FALLBACK_VIEWPORT;
    const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
        ? devicePixelRatio
        : 1;
    const narrow = COVER_PAGE_WIDTHS[0];
    const wide = COVER_PAGE_WIDTHS[COVER_PAGE_WIDTHS.length - 1];
    const column = viewport >= COLUMN_BREAKPOINT
        ? Math.min(WIDE_COLUMN, viewport)
        : Math.min(NARROW_COLUMN, viewport);
    const content = Math.max(1, column - PAGE_PADDING_X);
    return content * dpr > narrow ? wide : narrow;
};

/**
 * Ширина /display для текущего окна.
 * @description Герой и плеер читают одно значение, поэтому URL совпадает.
 * @returns 960 или 1200
 */
export const useCoverDisplayWidth = (): CoverPageWidth => {
    const [width, setWidth] = useState(() => coverDisplayWidth(
        window.innerWidth,
        window.devicePixelRatio || 1,
    ));
    useEffect(() => {
        const update = () => {
            setWidth(coverDisplayWidth(window.innerWidth, window.devicePixelRatio || 1));
        };
        window.addEventListener('resize', update);
        return () => window.removeEventListener('resize', update);
    }, []);
    return width;
};

/**
 * URL обложки в плеере.
 * @description Тот же кадр, что уже стоит в герое подборки, отдаётся тем же адресом.
 * Другая обложка — свой /display. Нет своей обложки — null, как раньше.
 * @param track Выбранная запись
 * @param collection Подборка или null на странице одной записи
 * @param width Сторона кадра, та же, что у героя
 * @returns Путь или null
 */
export const playerCoverUrl = (
    track: {
        id: string;
        hasCover: boolean;
        coverVersion?: number | null;
        coverDigest?: string | null;
    },
    collection: {
        id: string;
        hasCover: boolean;
        coverVersion?: number | null;
        coverDigest?: string | null;
    } | null,
    width: CoverPageWidth,
): string | null => {
    if (!track.hasCover) {
        return null;
    }
    if (
        collection?.hasCover
        && track.coverDigest
        && collection.coverDigest
        && track.coverDigest === collection.coverDigest
    ) {
        return collectionCoverDisplayUrl(collection.id, collection.coverVersion, width);
    }
    return trackCoverDisplayUrl(track.id, track.coverVersion, width);
};
