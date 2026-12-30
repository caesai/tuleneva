/**
 * @file Один `<audio>` на публичные страницы /music и библиотеку /admin/music.
 * Очередь, позиция и статистика живут здесь: уход со страницы альбома звук не рвёт.
 * События play_start и play_complete пишутся так же, как раньше в TrackPlayer:
 * старт один раз на запись, дослушивание по порогу или концу, без повтора при паузе.
 * Предпросмотр админки не передаёт trackId — публичный счётчик его не видит.
 */
import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import { isPlaceholderCredit } from '@/pages/MusicPage/credits.ts';
import { recordMusicEvent } from '@/music/listenStats.ts';
import type { MusicQueueItem } from '@/music/musicQueue.ts';
import { MUSIC_COMPLETE_RATIO } from '../../shared/musicListen.ts';
import {
    MusicPlayerContext,
    type IMusicPlayerContext,
    type MusicQueueOptions,
} from './MusicPlayerContextDefinition.ts';

interface MusicPlayerProviderProps {
    children: ReactNode;
}

/**
 * Обрыв play() из-за нового src или StrictMode — не ошибка для слушателя.
 * @param err Причина отказа play()
 * @returns true, если воспроизведение просто прервали
 */
const isPlayAbort = (err: unknown): boolean => (
    typeof err === 'object'
    && err !== null
    && 'name' in err
    && err.name === 'AbortError'
);

/**
 * Тот же файл уже стоит в элементе: полный URL браузера или путь из очереди.
 * @param audio Элемент
 * @param src Путь очереди
 * @returns true, если перезагружать не нужно
 */
const audioHasSrc = (audio: HTMLAudioElement, src: string): boolean => {
    const loaded = audio.getAttribute('src') || audio.src;
    return Boolean(loaded) && (loaded === src || loaded.endsWith(src) || audio.src.endsWith(src));
};

/**
 * Снимает blob: адреса черновика, которых нет в новой очереди.
 * @param previous Прошлая очередь
 * @param next Новая очередь
 */
const revokeDroppedBlobs = (previous: MusicQueueItem[], next: MusicQueueItem[]): void => {
    const keep = new Set(
        next.flatMap((item) => [item.src, item.coverUrl, item.thumbUrl].filter(Boolean) as string[]),
    );
    for (const item of previous) {
        for (const url of [item.src, item.coverUrl, item.thumbUrl]) {
            if (url?.startsWith('blob:') && !keep.has(url)) {
                URL.revokeObjectURL(url);
            }
        }
    }
};

/**
 * Общий плеер публичной музыки. Один экземпляр на оболочку /music.
 * @param props Дочерние маршруты и мини-полоса
 * @returns Провайдер
 */
export const MusicPlayerProvider: React.FC<MusicPlayerProviderProps> = ({ children }) => {
    const audioRef = useRef<HTMLAudioElement>(null);
    const queueRef = useRef<MusicQueueItem[]>([]);
    const indexRef = useRef(-1);
    const autoAdvanceRef = useRef(false);
    const listenRef = useRef<MusicQueueItem['listen'] | null>(null);
    const startedRef = useRef(false);
    const completedRef = useRef(false);
    const hasStartedRef = useRef(false);
    const playingRef = useRef(false);
    const volumeRef = useRef(1);
    const mutedRef = useRef(false);

    const [queue, setQueue] = useState<MusicQueueItem[]>([]);
    const [index, setIndex] = useState(-1);
    const [playing, setPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [volume, setVolumeState] = useState(1);
    const [muted, setMuted] = useState(false);
    const [mediaError, setMediaError] = useState(false);
    const [hasStarted, setHasStarted] = useState(false);
    const [autoAdvance, setAutoAdvance] = useState(false);
    const [followGeneration, setFollowGeneration] = useState(0);

    const current = index >= 0 ? queue[index] ?? null : null;
    queueRef.current = queue;
    indexRef.current = index;
    autoAdvanceRef.current = autoAdvance;
    volumeRef.current = volume;
    mutedRef.current = muted;
    if (current) {
        listenRef.current = current.listen;
    }

    /**
     * Ставит src, если файла ещё нет. Позицию сбрасывает только новый файл.
     * @param src Адрес MP3
     */
    const loadSrc = useCallback((src: string) => {
        const audio = audioRef.current;
        if (!audio) {
            return;
        }
        if (audioHasSrc(audio, src)) {
            return;
        }
        audio.pause();
        startedRef.current = false;
        completedRef.current = false;
        playingRef.current = false;
        setPlaying(false);
        setCurrentTime(0);
        setDuration(0);
        setMediaError(false);
        audio.src = src;
        audio.load();
    }, []);

    /**
     * Запускает play() сразу в жесте, не дожидаясь метаданных.
     */
    const startPlay = useCallback(() => {
        const audio = audioRef.current;
        if (!audio || !audio.getAttribute('src')) {
            return;
        }
        hasStartedRef.current = true;
        setHasStarted(true);
        audio.play()
            .then(() => {
                playingRef.current = true;
                setPlaying(true);
                setMediaError(false);
            })
            .catch((err: unknown) => {
                if (!isPlayAbort(err)) {
                    setMediaError(true);
                }
            });
    }, []);

    /**
     * Кладёт очередь в состояние и в ref, чтобы ended сразу видел новый порядок.
     * @param tracks Записи
     * @param startIndex Индекс
     * @param options Автопереход
     */
    const commitQueue = useCallback((
        tracks: MusicQueueItem[],
        startIndex: number,
        options?: MusicQueueOptions,
    ) => {
        const safeIndex = tracks.length === 0
            ? -1
            : Math.min(Math.max(0, startIndex), tracks.length - 1);
        revokeDroppedBlobs(queueRef.current, tracks);
        queueRef.current = tracks;
        indexRef.current = safeIndex;
        setQueue(tracks);
        setIndex(safeIndex);
        if (options?.autoAdvance !== undefined) {
            autoAdvanceRef.current = options.autoAdvance;
            setAutoAdvance(options.autoAdvance);
        }
        const item = safeIndex >= 0 ? tracks[safeIndex] : null;
        if (item) {
            listenRef.current = item.listen;
            loadSrc(item.src);
        }
        return item;
    }, [loadSrc]);

    const loadQueue = useCallback((
        tracks: MusicQueueItem[],
        startIndex: number,
        options?: MusicQueueOptions,
    ) => {
        commitQueue(tracks, startIndex, options);
    }, [commitQueue]);

    const playQueue = useCallback((
        tracks: MusicQueueItem[],
        startIndex: number,
        options?: MusicQueueOptions,
    ) => {
        const item = commitQueue(tracks, startIndex, options);
        if (!item) {
            return;
        }
        const audio = audioRef.current;
        if (audio && audioHasSrc(audio, item.src) && playingRef.current) {
            hasStartedRef.current = true;
            setHasStarted(true);
            return;
        }
        startPlay();
    }, [commitQueue, startPlay]);

    const prepareQueue = useCallback((
        tracks: MusicQueueItem[],
        startIndex: number,
        options?: MusicQueueOptions,
    ) => {
        const currentItem = indexRef.current >= 0 ? queueRef.current[indexRef.current] : null;
        if (hasStartedRef.current && currentItem) {
            const found = tracks.findIndex((item) => item.id === currentItem.id);
            if (found >= 0) {
                const sameOrder = tracks.length === queueRef.current.length
                    && tracks.every((item, itemIndex) => item.id === queueRef.current[itemIndex]?.id);
                const sameIndex = found === indexRef.current;
                queueRef.current = tracks;
                indexRef.current = found;
                listenRef.current = tracks[found].listen;
                if (!sameOrder || !sameIndex) {
                    setQueue(tracks);
                    setIndex(found);
                }
            }
            return;
        }
        commitQueue(tracks, startIndex, options);
    }, [commitQueue]);

    const play = useCallback(() => {
        startPlay();
    }, [startPlay]);

    const pause = useCallback(() => {
        audioRef.current?.pause();
        playingRef.current = false;
        setPlaying(false);
    }, []);

    const toggle = useCallback(() => {
        const audio = audioRef.current;
        if (!audio || !audio.getAttribute('src')) {
            return;
        }
        if (playingRef.current) {
            pause();
            return;
        }
        startPlay();
    }, [pause, startPlay]);

    /**
     * Переходит к индексу очереди. follow — жест previous/next или автопереход.
     * @param nextIndex Индекс
     * @param follow Сообщить странице записи, что надо открыть новую текущую
     * @param playNow Запустить звук
     */
    const goToIndex = useCallback((nextIndex: number, follow: boolean, playNow: boolean) => {
        const tracks = queueRef.current;
        if (nextIndex < 0 || nextIndex >= tracks.length) {
            return;
        }
        const item = tracks[nextIndex];
        indexRef.current = nextIndex;
        setIndex(nextIndex);
        listenRef.current = item.listen;
        startedRef.current = false;
        completedRef.current = false;
        loadSrc(item.src);
        if (follow) {
            setFollowGeneration((value) => value + 1);
        }
        if (playNow) {
            startPlay();
        }
    }, [loadSrc, startPlay]);

    const previous = useCallback(() => {
        if (indexRef.current <= 0) {
            return;
        }
        goToIndex(indexRef.current - 1, true, true);
    }, [goToIndex]);

    const next = useCallback(() => {
        if (indexRef.current < 0 || indexRef.current >= queueRef.current.length - 1) {
            return;
        }
        goToIndex(indexRef.current + 1, true, true);
    }, [goToIndex]);

    const seek = useCallback((time: number) => {
        const audio = audioRef.current;
        if (!audio || !Number.isFinite(time)) {
            return;
        }
        const max = Number.isFinite(audio.duration) ? audio.duration : time;
        const nextTime = Math.min(max, Math.max(0, time));
        audio.currentTime = nextTime;
        setCurrentTime(nextTime);
    }, []);

    const setVolume = useCallback((value: number) => {
        const nextVolume = Math.min(1, Math.max(0, value));
        setVolumeState(nextVolume);
        setMuted(nextVolume === 0);
    }, []);

    const toggleMute = useCallback(() => {
        setMuted((value) => {
            const silencing = !(value || volumeRef.current === 0);
            if (!silencing && volumeRef.current === 0) {
                setVolumeState(1);
            }
            return silencing;
        });
    }, []);

    const stop = useCallback(() => {
        const audio = audioRef.current;
        if (audio) {
            audio.pause();
            audio.removeAttribute('src');
        }
        revokeDroppedBlobs(queueRef.current, []);
        queueRef.current = [];
        indexRef.current = -1;
        startedRef.current = false;
        completedRef.current = false;
        hasStartedRef.current = false;
        listenRef.current = null;
        setQueue([]);
        setIndex(-1);
        playingRef.current = false;
        setPlaying(false);
        setCurrentTime(0);
        setDuration(0);
        setMediaError(false);
        setHasStarted(false);
        setAutoAdvance(false);
        autoAdvanceRef.current = false;
    }, []);

    /**
     * Звук реально пошёл. Пауза и продолжение той же записи — не новый старт.
     */
    const notePlayStart = useCallback(() => {
        const target = listenRef.current;
        if (!target?.trackId || startedRef.current) {
            return;
        }
        startedRef.current = true;
        completedRef.current = false;
        recordMusicEvent('play_start', target);
    }, []);

    /**
     * Дослушали до порога или до конца файла.
     * @param audio Элемент
     * @param ended Событие ended
     * @param beacon Уход со страницы
     */
    const notePlayComplete = useCallback((audio: HTMLAudioElement, ended: boolean, beacon = false) => {
        const target = listenRef.current;
        if (!target?.trackId || !startedRef.current || completedRef.current) {
            return;
        }
        const total = audio.duration;
        const ratio = Number.isFinite(total) && total > 0 ? audio.currentTime / total : 0;
        if (!ended && ratio < MUSIC_COMPLETE_RATIO) {
            return;
        }
        completedRef.current = true;
        recordMusicEvent('play_complete', target, beacon ? { beacon: true } : undefined);
        if (ended) {
            startedRef.current = false;
        }
    }, []);

    /**
     * Конец файла. Уходящая запись дослушивается один раз, следующая стартует из этого же вызова.
     * @param audio Элемент, который только что закончил
     */
    const finishTrack = useCallback((audio: HTMLAudioElement) => {
        notePlayComplete(audio, true);
        const tracks = queueRef.current;
        const nextIndex = indexRef.current + 1;
        if (!autoAdvanceRef.current || nextIndex >= tracks.length) {
            playingRef.current = false;
            setPlaying(false);
            return;
        }
        const upcoming = tracks[nextIndex];
        listenRef.current = upcoming.listen;
        startedRef.current = false;
        completedRef.current = false;
        indexRef.current = nextIndex;
        setIndex(nextIndex);
        setCurrentTime(0);
        setMediaError(false);
        audio.src = upcoming.src;
        setFollowGeneration((value) => value + 1);
        audio.play()
            .then(() => {
                playingRef.current = true;
                setPlaying(true);
                setMediaError(false);
            })
            .catch((err: unknown) => {
                if (!isPlayAbort(err)) {
                    playingRef.current = false;
                    setMediaError(true);
                    setPlaying(false);
                }
            });
    }, [notePlayComplete]);

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) {
            return;
        }
        audio.muted = muted || volume === 0;
        audio.volume = volume > 0 ? volume : 1;
    }, [muted, volume]);

    useEffect(() => {
        const session = navigator.mediaSession;
        if (!session || typeof MediaMetadata === 'undefined' || !current) {
            return undefined;
        }
        session.metadata = new MediaMetadata({
            title: current.title,
            artist: isPlaceholderCredit(current.credits) ? '' : current.credits,
            artwork: current.coverUrl ? [{ src: current.coverUrl }] : [],
        });
        const bind = (action: MediaSessionAction, handler: (() => void) | null) => {
            try {
                session.setActionHandler(action, handler);
            } catch {
                // Часть webview не знает действие и бросает.
            }
        };
        bind('previoustrack', index > 0 ? () => previous() : null);
        bind('nexttrack', index >= 0 && index < queue.length - 1 ? () => next() : null);
        return () => {
            bind('previoustrack', null);
            bind('nexttrack', null);
        };
    }, [current, index, queue.length, previous, next]);

    useEffect(() => {
        const onHide = () => {
            const audio = audioRef.current;
            if (!audio) {
                return;
            }
            notePlayComplete(audio, false, true);
        };
        window.addEventListener('pagehide', onHide);
        return () => window.removeEventListener('pagehide', onHide);
    }, [notePlayComplete]);

    useEffect(() => () => {
        audioRef.current?.pause();
    }, []);

    const value = useMemo<IMusicPlayerContext>(() => ({
        current,
        queue,
        index,
        playing,
        currentTime,
        duration,
        volume,
        muted,
        mediaError,
        hasStarted,
        autoAdvance,
        hasPrevious: index > 0,
        hasNext: index >= 0 && index < queue.length - 1,
        followGeneration,
        playQueue,
        loadQueue,
        prepareQueue,
        play,
        pause,
        toggle,
        previous,
        next,
        seek,
        setVolume,
        toggleMute,
        stop,
    }), [
        current,
        queue,
        index,
        playing,
        currentTime,
        duration,
        volume,
        muted,
        mediaError,
        hasStarted,
        autoAdvance,
        followGeneration,
        playQueue,
        loadQueue,
        prepareQueue,
        play,
        pause,
        toggle,
        previous,
        next,
        seek,
        setVolume,
        toggleMute,
        stop,
    ]);

    return (
        <MusicPlayerContext.Provider value={value}>
            <audio
                ref={audioRef}
                preload="metadata"
                onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
                onTimeUpdate={(event) => {
                    setCurrentTime(event.currentTarget.currentTime);
                    notePlayComplete(event.currentTarget, false);
                }}
                onEnded={(event) => {
                    finishTrack(event.currentTarget);
                }}
                onPlay={() => {
                    playingRef.current = true;
                    setPlaying(true);
                    setMediaError(false);
                    hasStartedRef.current = true;
                    setHasStarted(true);
                    notePlayStart();
                }}
                onPause={() => {
                    playingRef.current = false;
                    setPlaying(false);
                }}
                onError={() => {
                    if (audioRef.current?.error?.code === MediaError.MEDIA_ERR_ABORTED) {
                        return;
                    }
                    setMediaError(true);
                }}
            />
            {children}
        </MusicPlayerContext.Provider>
    );
};
