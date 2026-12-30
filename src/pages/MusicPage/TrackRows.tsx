/**
 * @file Строки записей: выбрать, слушать, скачать, ссылка. Плеер живёт у родителя.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { LinkIcon, MusicNoteIcon } from '@/components/Icons/Icons.tsx';
import { DownloadTrackLink } from './DownloadTrackLink.tsx';
import { PauseIcon, PlayIcon } from '@/components/TrackPlayer/PlayerIcons.tsx';
import { trackCoverThumbUrl } from '@/api/music.api.ts';
import { FadeImg } from '@/components/Skeleton/FadeImg.tsx';
import type { IMusicTrack } from '@/types/music.types.ts';
import { trackPublicPath } from '../../../shared/musicSlug.ts';
import { isPlaceholderCredit } from './credits.ts';
import css from './MusicPage.module.css';

interface TrackRowsProps {
    /** Записи сверху вниз. */
    tracks: IMusicTrack[];
    /** Какая строка сейчас в плеере. */
    currentId?: string | null;
    /** Идёт ли звук этой строки. */
    playing: boolean;
    /** Обложка альбома или плейлиста, если у записи своей нет. */
    fallbackCoverUrl?: string | null;
    /**
     * Подборка, чей кадр попадёт в MP3, если у записи нет своего.
     * Совпадает с `fallbackCoverUrl`.
     */
    artworkFromId?: string | null;
    /** Номер байтов обложки этой подборки. */
    artworkCoverVersion?: number | null;
    /** Название альбома для адреса скачивания. У плейлиста пусто. */
    albumTitle?: string | null;
    /** Считать строки дорожками альбома: номер с 1. */
    numberTracks?: boolean;
    /** Открыть запись без старта. */
    onSelect: (id: string) => void;
    /** Слушать или поставить на паузу. */
    onPress: (id: string) => void;
}

/**
 * Список записей с кнопкой play/pause.
 * @param props Состав и жесты
 * @returns Список
 */
export const TrackRows: React.FC<TrackRowsProps> = ({
    tracks,
    currentId,
    playing,
    fallbackCoverUrl,
    artworkFromId = null,
    artworkCoverVersion = null,
    albumTitle = null,
    numberTracks = false,
    onSelect,
    onPress,
}) => (
    <ul className={css.list}>
        {tracks.map((track, index) => {
            const current = track.id === currentId;
            const cover = track.hasCover ? trackCoverThumbUrl(track.id, track.coverVersion) : fallbackCoverUrl;
            return (
                <li key={track.id} className={current ? css.itemCurrent : css.item}>
                    <button
                        type="button"
                        className={css.itemMain}
                        onClick={() => onSelect(track.id)}
                        aria-current={current ? 'true' : undefined}
                    >
                        {cover ? (
                            <FadeImg className={css.thumb} src={cover} alt="" />
                        ) : (
                            <span className={css.thumbEmpty} aria-hidden="true">
                                <MusicNoteIcon className={css.placeholderIcon} />
                            </span>
                        )}
                        <span className={css.itemText}>
                            <span className={css.itemTitle}>{track.title}</span>
                            {isPlaceholderCredit(track.credits) ? null : (
                                <span className={css.itemCredits}>{track.credits}</span>
                            )}
                        </span>
                    </button>
                    <button
                        type="button"
                        className={css.rowPlay}
                        onClick={() => onPress(track.id)}
                        aria-label={current && playing ? `Пауза: ${track.title}` : `Слушать: ${track.title}`}
                    >
                        {current && playing
                            ? <PauseIcon className={css.rowIcon} />
                            : <PlayIcon className={css.rowIcon} />}
                    </button>
                    <div className={css.rowActions}>
                        <DownloadTrackLink
                            id={track.id}
                            title={track.title}
                            credits={track.credits}
                            audioVersion={track.audioVersion}
                            coverVersion={track.coverVersion}
                            albumTitle={albumTitle}
                            trackNumber={numberTracks ? index + 1 : null}
                            trackCount={numberTracks ? tracks.length : null}
                            artworkFromId={track.hasCover ? null : artworkFromId}
                            artworkCoverVersion={track.hasCover ? null : artworkCoverVersion}
                        />
                        <Link
                            className={css.share}
                            to={trackPublicPath(track.slug || track.id)}
                            aria-label={`Ссылка на «${track.title}»`}
                            title={`Ссылка на «${track.title}»`}
                        >
                            <LinkIcon className={css.shareGlyph} />
                        </Link>
                    </div>
                </li>
            );
        })}
    </ul>
);
