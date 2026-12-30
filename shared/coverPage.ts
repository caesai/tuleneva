/**
 * @file Стороны лёгкого кадра на странице альбома.
 * Клиент запрашивает только эти ширины, сервер остальные отвергает.
 * Полный JPEG 1200px и превью 1200×630 для шаринга здесь не задаются.
 */

/**
 * Ширины WebP для героя.
 * Меньшая закрывает телефон около 2x, большая — 3x и широкую колонку.
 * Порядок по возрастанию: первая — порог, последняя — потолок сохранённого JPEG.
 */
export const COVER_PAGE_WIDTHS = [960, 1200] as const;

/** Одна из {@link COVER_PAGE_WIDTHS}. */
export type CoverPageWidth = (typeof COVER_PAGE_WIDTHS)[number];

/** Запасной адрес, если ширина в запросе не передана. */
export const COVER_PAGE_FALLBACK_WIDTH: CoverPageWidth = COVER_PAGE_WIDTHS[0];
