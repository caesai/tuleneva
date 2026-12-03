/**
 * @file XML-карта публичных страниц. Закрытые разделы сюда не попадают.
 */

/** Одна строка карты. */
export interface SitemapEntry {
    /** Путь от корня, без query. */
    path: string;
    /** День последнего изменения, YYYY-MM-DD. */
    lastmod?: string;
}

/**
 * Экранирует адрес для текстового узла XML.
 * @param value Абсолютный URL
 * @returns Безопасная строка
 */
const escapeXml = (value: string): string => (
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
);

/**
 * Собирает sitemap urlset.
 * @param origin Продакшен-origin без завершающего слэша
 * @param entries Публичные пути
 * @returns Документ XML
 */
export const renderSitemapXml = (origin: string, entries: SitemapEntry[]): string => {
    const urls = entries.map((entry) => {
        const loc = escapeXml(`${origin}${entry.path === '/' ? '/' : entry.path}`);
        const lastmod = entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '';
        return `  <url>\n    <loc>${loc}</loc>${lastmod}\n  </url>`;
    });
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...urls,
        '</urlset>',
        '',
    ].join('\n');
};

/**
 * День для lastmod.
 * @param date Дата документа
 * @returns YYYY-MM-DD или undefined
 */
export const sitemapDay = (date?: Date | null): string | undefined => {
    if (!date || Number.isNaN(date.getTime())) {
        return undefined;
    }
    return date.toISOString().slice(0, 10);
};
