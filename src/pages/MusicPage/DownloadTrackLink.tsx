/**
 * @file Ссылка «Скачать» на публичной записи.
 * Браузер забирает MP3 сам: плеер и статистика прослушивания не вызываются.
 */
import React from 'react';
import { trackDownloadUrl } from '@/api/music.api.ts';
import { DownloadIcon } from '@/components/Icons/Icons.tsx';
import { unicodeDownloadName, type TrackDownloadQuery } from '../../../shared/musicDownload.ts';
import css from './MusicPage.module.css';

interface DownloadTrackLinkProps extends TrackDownloadQuery {
    /** ObjectId записи. Slug в этот адрес не подставляется: файл лежит по id. */
    id: string;
    /** Класс шапки или строки списка. */
    className?: string;
}

/**
 * Иконка скачивания. Имя файла совпадает с `Content-Disposition` сервера.
 * @param props Карточка записи
 * @returns Ссылка
 */
export const DownloadTrackLink: React.FC<DownloadTrackLinkProps> = ({
    id,
    className = css.share,
    title,
    credits,
    audioVersion,
    coverVersion,
    albumTitle,
    trackNumber,
    trackCount,
    artworkFromId,
    artworkCoverVersion,
}) => {
    const label = `Скачать «${title}»`;
    return (
        <a
            className={className}
            href={trackDownloadUrl({
                id,
                title,
                credits,
                audioVersion,
                coverVersion,
                albumTitle,
                trackNumber,
                trackCount,
                artworkFromId,
                artworkCoverVersion,
            })}
            download={unicodeDownloadName(title)}
            aria-label={label}
            title={label}
        >
            <DownloadIcon className={css.shareGlyph} />
        </a>
    );
};
