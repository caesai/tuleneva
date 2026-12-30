/**
 * @file Ссылка «Скачать альбом» в шапке опубликованного альбома.
 * Браузер забирает ZIP сам. Плеер и статистика прослушивания не вызываются.
 */
import React from 'react';
import { collectionDownloadUrl } from '@/api/music.api.ts';
import { DownloadIcon } from '@/components/Icons/Icons.tsx';
import type { IMusicCollection } from '@/types/music.types.ts';
import { unicodeArchiveName } from '../../../shared/musicDownload.ts';
import css from './MusicPage.module.css';

interface DownloadAlbumLinkProps {
    /** Опубликованный альбом со списком записей. */
    collection: IMusicCollection;
}

/**
 * Иконка скачивания альбома. Плейлист и альбом без записей кнопки не получают.
 * Имя файла совпадает с юникодным `filename*` сервера.
 * @param props Карточка альбома
 * @returns Ссылка или null
 */
export const DownloadAlbumLink: React.FC<DownloadAlbumLinkProps> = ({ collection }) => {
    const tracks = collection.tracks ?? [];
    if (collection.type !== 'album' || tracks.length === 0) {
        return null;
    }
    const label = `Скачать альбом «${collection.title}»`;
    return (
        <a
            className={css.shareButton}
            href={collectionDownloadUrl({
                id: collection.id,
                title: collection.title,
                coverVersion: collection.coverVersion,
                tracks: tracks.map((track) => ({
                    id: track.id,
                    title: track.title,
                    credits: track.credits,
                    audioVersion: track.audioVersion,
                    coverVersion: track.coverVersion,
                })),
            })}
            download={unicodeArchiveName(collection.title)}
            aria-label={label}
            title={label}
        >
            <DownloadIcon className={css.shareGlyph} />
        </a>
    );
};
