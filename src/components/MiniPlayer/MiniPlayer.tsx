/**
 * @file Мини-плеер внизу /music и /admin/music. Один звук с полным плеером.
 * На публичной записи нажатие по названию открывает полный плеер.
 * В админке название не уводит на гостевую страницу: черновик там не открыть.
 */
import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { MusicNoteIcon } from '@/components/Icons/Icons.tsx';
import { FadeImg } from '@/components/Skeleton/FadeImg.tsx';
import {
    NextIcon,
    PauseIcon,
    PlayIcon,
    PreviousIcon,
    VolumeIcon,
    VolumeOffIcon,
} from '@/components/TrackPlayer/PlayerIcons.tsx';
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
 * Форматирует секунды как m:ss.
 * @param seconds Секунды
 * @returns Строка времени
 */
const formatTime = (seconds: number): string => {
    if (!Number.isFinite(seconds) || seconds < 0) {
        return '0:00';
    }
    const whole = Math.floor(seconds);
    const minutes = Math.floor(whole / 60);
    return `${minutes}:${String(whole % 60).padStart(2, '0')}`;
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
    const adminLibrary = location.pathname.startsWith('/admin/music');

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
    const volumeLabel = player.muted || player.volume === 0 ? 'Включить звук' : 'Выключить звук';
    const seekText = `${formatTime(player.currentTime)} из ${formatTime(player.duration)}`;

    /**
     * Открывает полный плеер текущей записи.
     */
    const openFullPlayer = () => {
        if (adminLibrary) {
            return;
        }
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
            <div className={css.row}>
                <button
                    type="button"
                    className={css.open}
                    onClick={openFullPlayer}
                    aria-label={`Открыть плеер: ${current.title}`}
                >
                    {/* Flex на самой кнопке в WebKit сжимает колонку названия до нуля. */}
                    <span className={css.openInner}>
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
                    </span>
                </button>
                <button
                    type="button"
                    className={css.iconButton}
                    onClick={player.previous}
                    disabled={!player.hasPrevious}
                    aria-label="Предыдущая запись"
                >
                    <PreviousIcon className={css.glyph} />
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
                <div className={css.volume}>
                    <button
                        type="button"
                        className={css.iconButton}
                        onClick={player.toggleMute}
                        aria-label={volumeLabel}
                        aria-pressed={player.muted || player.volume === 0}
                    >
                        {player.muted || player.volume === 0
                            ? <VolumeOffIcon className={css.glyph} />
                            : <VolumeIcon className={css.glyph} />}
                    </button>
                    <input
                        className={css.volumeSlider}
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={player.muted ? 0 : player.volume}
                        style={{ '--fill': `${(player.muted ? 0 : player.volume) * 100}%` } as React.CSSProperties}
                        aria-label="Громкость"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round((player.muted ? 0 : player.volume) * 100)}
                        aria-valuetext={player.muted || player.volume === 0
                            ? 'Без звука'
                            : `${Math.round(player.volume * 100)} процентов`}
                        onChange={(event) => {
                            player.setVolume(Number(event.target.value));
                        }}
                    />
                </div>
            </div>
            <div className={css.seekRow}>
                <span className={css.time}>{formatTime(player.currentTime)}</span>
                <input
                    className={css.seek}
                    type="range"
                    min={0}
                    max={player.duration || 0}
                    step={0.1}
                    value={Number.isFinite(player.currentTime) ? player.currentTime : 0}
                    style={{ '--fill': `${progress}%` } as React.CSSProperties}
                    disabled={!player.duration}
                    aria-label="Позиция воспроизведения"
                    aria-valuemin={0}
                    aria-valuemax={Math.floor(player.duration || 0)}
                    aria-valuenow={Math.floor(player.currentTime)}
                    aria-valuetext={seekText}
                    onChange={(event) => {
                        player.seek(Number(event.target.value));
                    }}
                />
                <span className={css.time}>{formatTime(player.duration)}</span>
            </div>
        </div>
    );
};
