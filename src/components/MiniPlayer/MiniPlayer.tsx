/**
 * @file Мини-плеер внизу публичной /music. Один звук с полным плеером.
 * Нажатие по названию открывает страницу записи или прокручивает к полной панели.
 */
import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MusicNoteIcon } from '@/components/Icons/Icons.tsx';
import { FadeImg } from '@/components/Skeleton/FadeImg.tsx';
import { NextIcon, PauseIcon, PlayIcon } from '@/components/TrackPlayer/PlayerIcons.tsx';
import { useMusicPlayer } from '@/hooks/useMusicPlayer.ts';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion.ts';
import { isPlaceholderCredit } from '@/pages/MusicPage/credits.ts';
import { trackPublicPath } from '../../../shared/musicSlug.ts';
import css from './MiniPlayer.module.css';

/**
 * Страница уже показывает эту запись: можно прокрутить к полной панели.
 * @param pathname Текущий путь
 * @param id Идентификатор
 * @param slug Slug или null
 * @returns true, если это экран той же записи
 */
const isCurrentTrackPage = (pathname: string, id: string, slug: string | null): boolean => {
    const canonical = trackPublicPath(slug || id);
    return pathname === canonical || pathname === `/music/${id}` || pathname === `/music/track/${id}`;
};

/**
 * Полоса текущего прослушивания. Пока play не нажимали, не рисуется.
 * @returns Панель или null
 */
export const MiniPlayer: React.FC = () => {
    const player = useMusicPlayer();
    const location = useLocation();
    const navigate = useNavigate();
    const reduced = usePrefersReducedMotion();
    const [thumbFailed, setThumbFailed] = useState(false);
    const current = player.current;

    useEffect(() => {
        setThumbFailed(false);
    }, [current?.id, current?.thumbUrl]);

    if (!player.hasStarted || !current) {
        return null;
    }

    const progress = player.duration
        ? Math.min(100, (player.currentTime / player.duration) * 100)
        : 0;
    const thumb = !thumbFailed ? current.thumbUrl : null;

    /**
     * Открывает полный плеер текущей записи.
     */
    const openFullPlayer = () => {
        const full = document.getElementById('music-full-player');
        if (full && isCurrentTrackPage(location.pathname, current.id, current.slug)) {
            full.scrollIntoView({
                behavior: reduced ? 'auto' : 'smooth',
                block: 'nearest',
            });
            full.focus();
            return;
        }
        if (full && location.pathname.startsWith('/music/album/')) {
            full.scrollIntoView({
                behavior: reduced ? 'auto' : 'smooth',
                block: 'nearest',
            });
            full.focus();
            return;
        }
        if (full && location.pathname.startsWith('/music/playlist/')) {
            full.scrollIntoView({
                behavior: reduced ? 'auto' : 'smooth',
                block: 'nearest',
            });
            full.focus();
            return;
        }
        navigate(trackPublicPath(current.slug || current.id));
    };

    return (
        <div className={css.bar} role="region" aria-label="Мини-плеер">
            <span className={css.progress} aria-hidden="true">
                <span className={css.progressFill} style={{ width: `${progress}%` }} />
            </span>
            <div className={css.row}>
                <button
                    type="button"
                    className={css.open}
                    onClick={openFullPlayer}
                    aria-label={`Открыть плеер: ${current.title}`}
                >
                    {thumb ? (
                        <FadeImg
                            className={css.thumb}
                            src={thumb}
                            alt=""
                            onError={() => setThumbFailed(true)}
                        />
                    ) : (
                        <span className={css.thumbEmpty} aria-hidden="true">
                            <MusicNoteIcon className={css.thumbIcon} />
                        </span>
                    )}
                    <span className={css.meta}>
                        <span className={css.title}>{current.title}</span>
                        {isPlaceholderCredit(current.credits) ? null : (
                            <span className={css.credits}>{current.credits}</span>
                        )}
                    </span>
                </button>
                <button
                    type="button"
                    className={css.play}
                    onClick={player.toggle}
                    aria-pressed={player.playing}
                    aria-label={player.playing ? `Пауза: ${current.title}` : `Слушать: ${current.title}`}
                >
                    {player.playing
                        ? <PauseIcon className={css.glyph} />
                        : <PlayIcon className={css.glyph} />}
                </button>
                <button
                    type="button"
                    className={css.iconButton}
                    onClick={player.next}
                    disabled={!player.hasNext}
                    aria-label="Следующая запись"
                >
                    <NextIcon className={css.glyph} />
                </button>
            </div>
        </div>
    );
};
