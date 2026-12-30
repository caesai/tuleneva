/**
 * @file Каталог музыки и страница одной записи.
 * Плеер на записи берёт лёгкий WebP, не полный JPEG. Карточки каталога остаются на /cover.
 * Синглы — опубликованные записи, которых нет ни в одном опубликованном альбоме или плейлисте.
 * Прямая ссылка и `?track=` останавливаются в конце. Переход из каталога продолжает порядок альбома.
 * Звук держит общая оболочка /music: каталог и соседняя запись его не останавливают.
 * Навигация — общая липкая шапка: логотип на каталоге, назад, «Скачать» и «Поделиться» на записи.
 * Старт, дослушивание и шаринг пишут анонимную статистику. Скачивание в неё не входит.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
    collectionCoverUrl,
    fetchCollection,
    fetchMusicCatalog,
    fetchPublishedTrack,
    trackAudioUrl,
    trackCoverDisplayUrl,
    trackCoverUrl,
} from '@/api/music.api.ts';
import { TrackPlayer } from '@/components/TrackPlayer/TrackPlayer.tsx';
import { FadeImg } from '@/components/Skeleton/FadeImg.tsx';
import { CatalogSkeleton, TrackPageSkeleton } from '@/components/Skeleton/layouts.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import { MUSIC_PAGE_META, toAbsoluteUrl, type IPageMeta } from '@/config/siteMeta.ts';
import { collectionPublicPath, trackPublicPath } from '../../../shared/musicSlug.ts';
import { useMusicPlayer } from '@/hooks/useMusicPlayer.ts';
import { usePageMeta } from '@/hooks/usePageMeta.ts';
import { useCoverDisplayWidth } from '@/music/coverDisplay.ts';
import { captureListenSource } from '@/music/listenStats.ts';
import { toQueueItem } from '@/music/musicQueue.ts';
import type { IMusicCatalog, IMusicCollection, IMusicTrack } from '@/types/music.types.ts';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { MusicNoteIcon } from '@/components/Icons/Icons.tsx';
import { DownloadTrackLink } from './DownloadTrackLink.tsx';
import { SharePageButton } from './SharePageButton.tsx';
import { TrackRows } from './TrackRows.tsx';
import { useCanonicalMusicPath } from './useCanonicalMusicPath.ts';
import css from './MusicPage.module.css';

/**
 * «1 запись», «2 записи», «5 записей».
 * @param count Число
 * @returns Подпись
 */
const trackCountLabel = (count: number): string => {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) {
        return `${count} запись`;
    }
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
        return `${count} записи`;
    }
    return `${count} записей`;
};

/**
 * Подпись типа на карточке.
 * @param type album или playlist
 * @returns Альбом или Плейлист
 */
const typeLabel = (type: IMusicCollection['type']): string => (
    type === 'album' ? 'Альбом' : 'Плейлист'
);

/**
 * Сетка обложек или одна запись. Канонический адрес — /music/track/:slug.
 * Старый /music/:id остаётся и заменяется на slug.
 * @returns Страница
 */
export const MusicPage: React.FC = () => {
    const { trackId } = useParams();
    const navigate = useNavigate();
    const displayWidth = useCoverDisplayWidth();
    const location = useLocation();
    const player = useMusicPlayer();
    const {
        current: currentTrack,
        prepareQueue,
        playQueue,
        followGeneration,
    } = player;
    const routeState = location.state as { play?: boolean; fromCatalog?: boolean } | null;
    const playOnOpen = Boolean(routeState?.play);
    const sharedTrack = new URLSearchParams(location.search).has('track');
    const continueList = Boolean(routeState?.fromCatalog) && !sharedTrack;

    useEffect(() => {
        captureListenSource(location.search);
    }, [location.search]);
    const [catalog, setCatalog] = useState<IMusicCatalog>({ collections: [], singles: [] });
    const [track, setTrack] = useState<IMusicTrack | null>(null);
    const [album, setAlbum] = useState<IMusicCollection | null>(null);
    const [missing, setMissing] = useState(false);
    const [loading, setLoading] = useState(true);
    /** Какой экран уже показан: каталог или id записи. Повтор того же экрана не прячет его. */
    const [settledView, setSettledView] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [reloadKey, setReloadKey] = useState(0);
    /** Уже загруженный экран. Смена hex → slug не сбрасывает плеер. */
    const seenFollow = useRef<number | null>(null);
    const openedPlay = useRef<string | null>(null);
    const loadedKey = useRef<string | null>(null);
    const loadedReload = useRef(0);
    /**
     * Запись для проверки «тот же экран» без подписки эффекта.
     * `track` в зависимостях обрывал загрузку: setTrack снимал эффект,
     * повторный прогон выходил по sameTrack и не доходил до setLoading(false).
     */
    const trackRef = useRef(track);
    trackRef.current = track;
    /**
     * Текущий запрос. Cleanup помечает его отменённым.
     * Ранний выход того же экрана (id → slug, повтор StrictMode) снимает отмену,
     * чтобы загрузка дошла до setLoading(false).
     */
    const loadToken = useRef<{ cancelled: boolean } | null>(null);

    useEffect(() => {
        const currentTrack = trackRef.current;
        const sameTrack = Boolean(
            currentTrack && trackId && (currentTrack.id === trackId || currentTrack.slug === trackId),
        );
        /**
         * Повтор того же экрана не стартует загрузку заново.
         * Cleanup уже пометил запрос отменённым; для смены id → slug это ложная отмена.
         */
        const keepCurrentLoad = () => {
            if (loadToken.current) {
                loadToken.current.cancelled = false;
            }
        };
        if (sameTrack && loadedReload.current === reloadKey) {
            loadedKey.current = trackId ?? null;
            keepCurrentLoad();
            return undefined;
        }
        if (
            !trackId
            && loadedKey.current === 'catalog'
            && loadedReload.current === reloadKey
            && currentTrack === null
        ) {
            keepCurrentLoad();
            return undefined;
        }
        loadedKey.current = trackId ?? 'catalog';
        loadedReload.current = reloadKey;
        const token = { cancelled: false };
        loadToken.current = token;
        setLoading(true);
        setError(null);
        setMissing(false);
        const run = async () => {
            if (!trackId) {
                const next = await fetchMusicCatalog();
                if (token.cancelled) {
                    return;
                }
                setCatalog(next);
                setTrack(null);
                setAlbum(null);
                return;
            }
            const nextTrack = await fetchPublishedTrack(trackId);
            if (token.cancelled) {
                return;
            }
            if (!nextTrack) {
                setTrack(null);
                setAlbum(null);
                setMissing(true);
                return;
            }
            setTrack(nextTrack);
            if (nextTrack.albumId) {
                try {
                    const nextAlbum = await fetchCollection(nextTrack.albumId);
                    if (token.cancelled) {
                        return;
                    }
                    setAlbum(nextAlbum.type === 'album' ? nextAlbum : null);
                } catch {
                    if (token.cancelled) {
                        return;
                    }
                    setAlbum(null);
                }
            } else if (!token.cancelled) {
                setAlbum(null);
            }
        };
        run()
            .catch((err: unknown) => {
                if (!token.cancelled) {
                    setError(err instanceof Error ? err.message : 'Не удалось загрузить музыку.');
                }
            })
            .finally(() => {
                if (!token.cancelled) {
                    setSettledView(trackId ?? 'catalog');
                    setLoading(false);
                }
            });
        return () => {
            token.cancelled = true;
        };
    }, [reloadKey, trackId]);

    const order = useMemo(() => album?.tracks ?? [], [album]);
    const pageListen = useMemo(() => (
        track
            ? { trackId: track.id, albumId: track.albumId ?? album?.id ?? null }
            : null
    ), [album?.id, track]);

    const trackQueue = useMemo(() => {
        if (!track || !pageListen) {
            return [];
        }
        if (order.length > 0) {
            return order.map((item) => toQueueItem(item, {
                collection: album,
                displayWidth,
                listen: {
                    trackId: item.id,
                    albumId: item.albumId ?? track.albumId ?? album?.id ?? null,
                },
            }));
        }
        return [toQueueItem(track, {
            collection: album,
            displayWidth,
            listen: pageListen,
        })];
    }, [album, displayWidth, order, pageListen, track]);

    useEffect(() => {
        if (!track || trackQueue.length === 0) {
            return;
        }
        const startIndex = Math.max(0, trackQueue.findIndex((item) => item.id === track.id));
        prepareQueue(trackQueue, startIndex, { autoAdvance: continueList });
    }, [continueList, prepareQueue, track, trackQueue]);

    useEffect(() => {
        if (!playOnOpen || !track || trackQueue.length === 0) {
            return;
        }
        if (!(track.id === trackId || track.slug === trackId)) {
            return;
        }
        if (openedPlay.current === track.id) {
            return;
        }
        openedPlay.current = track.id;
        const startIndex = Math.max(0, trackQueue.findIndex((item) => item.id === track.id));
        playQueue(trackQueue, startIndex, { autoAdvance: continueList });
    }, [continueList, playOnOpen, playQueue, track, trackId, trackQueue]);

    useEffect(() => {
        if (!trackId || !currentTrack) {
            return;
        }
        if (seenFollow.current === null) {
            seenFollow.current = followGeneration;
            return;
        }
        if (followGeneration === seenFollow.current) {
            return;
        }
        seenFollow.current = followGeneration;
        if (currentTrack.id === track?.id || currentTrack.slug === trackId) {
            return;
        }
        navigate(trackPublicPath(currentTrack.slug || currentTrack.id), {
            state: location.state,
        });
    }, [currentTrack, followGeneration, location.state, navigate, track?.id, trackId]);

    const canonicalPath = track && trackId && (track.id === trackId || track.slug === trackId)
        ? trackPublicPath(track.slug || track.id)
        : null;
    useCanonicalMusicPath(canonicalPath);

    const pageMeta = useMemo<IPageMeta>(() => {
        if (!track || !canonicalPath) {
            return MUSIC_PAGE_META;
        }
        const description = track.description || `${track.title}. ${track.credits}`;
        return {
            ...MUSIC_PAGE_META,
            title: `${track.title} — Тюленева 25`,
            description,
            canonicalPath,
            ogType: 'music.song',
            ogImagePath: track.hasCover ? trackCoverUrl(track.id, track.coverVersion) : MUSIC_PAGE_META.ogImagePath,
            ogImageAlt: track.title,
            jsonLd: {
                '@context': 'https://schema.org',
                '@type': 'MusicRecording',
                name: track.title,
                description,
                url: toAbsoluteUrl(canonicalPath),
            },
        };
    }, [canonicalPath, track]);
    usePageMeta(pageMeta);

    const selectedIndex = order.findIndex((item) => item.id === track?.id);
    const nextTrack = selectedIndex >= 0 && selectedIndex < order.length - 1
        ? order[selectedIndex + 1]
        : null;

    /**
     * Открывает запись из списка каталога. play — сразу просит плеер стартовать.
     * fromCatalog разрешает автопродолжение по тому же порядку, что previous и next.
     * @param id Идентификатор
     * @param play Начать воспроизведение
     */
    const openTrack = useCallback((id: string, play: boolean) => {
        const item = catalog.singles.find((row) => row.id === id)
            ?? (album?.tracks ?? []).find((row) => row.id === id);
        navigate(trackPublicPath(item?.slug || id), { state: { play, fromCatalog: true } });
    }, [album?.tracks, catalog.singles, navigate]);

    const quiet = catalog.collections.length === 0 && catalog.singles.length === 0;
    const viewKey = trackId ?? 'catalog';

    return (
        <main className={css.shell}>
            <AppHeader
                title="Музыка"
                backTo={trackId ? '/music' : undefined}
                backLabel="Вся музыка"
                holdTop
            >
                {track ? (
                    <>
                        <DownloadTrackLink
                            className={css.shareButton}
                            id={track.id}
                            title={track.title}
                            credits={track.credits}
                            audioVersion={track.audioVersion}
                            coverVersion={track.coverVersion}
                            albumTitle={album?.title ?? null}
                            trackNumber={selectedIndex >= 0 ? selectedIndex + 1 : null}
                            trackCount={album ? order.length : null}
                            artworkFromId={!track.hasCover && album?.hasCover ? album.id : null}
                            artworkCoverVersion={!track.hasCover && album?.hasCover ? album.coverVersion : null}
                        />
                        <SharePageButton
                            title={`${track.title} — Тюленева 25`}
                            url={toAbsoluteUrl(trackPublicPath(track.slug || track.id))}
                            trackId={track.id}
                            albumId={track.albumId}
                        />
                    </>
                ) : null}
            </AppHeader>
            <div className={player.hasStarted ? `${css.page} ${css.pageWithMini}` : css.page}>

            <SkeletonSlot
                pending={loading && settledView !== viewKey}
                label="Загрузка музыки"
                skeleton={trackId ? <TrackPageSkeleton /> : <CatalogSkeleton />}
            >
            <>
            {error ? (
                <div className={css.status} role="alert">
                    <p>{error}</p>
                    <button type="button" className={css.retry} onClick={() => setReloadKey((value) => value + 1)}>
                        Повторить
                    </button>
                </div>
            ) : null}

            {!error && !trackId && quiet && settledView === 'catalog' ? (
                <p className={css.empty}>Пока здесь тихо. Записи появятся, когда студия их опубликует.</p>
            ) : null}

            {!error && !trackId && catalog.collections.length > 0 ? (
                <ul className={css.grid}>
                    {catalog.collections.map((collection) => (
                        <li key={collection.id}>
                            <Link
                                className={css.coverCard}
                                to={collectionPublicPath(collection.type, collection.slug || collection.id)}
                            >
                                {collection.hasCover ? (
                                    <FadeImg
                                        className={css.cover}
                                        src={collectionCoverUrl(collection.id, collection.coverVersion)}
                                        alt=""
                                    />
                                ) : (
                                    <span className={css.coverEmpty} aria-hidden="true">
                                        <MusicNoteIcon className={css.placeholderIcon} />
                                    </span>
                                )}
                                <span className={css.coverTitle}>{collection.title}</span>
                                <span className={css.coverMeta}>
                                    {typeLabel(collection.type)}
                                    {' · '}
                                    {trackCountLabel(collection.trackCount)}
                                </span>
                            </Link>
                        </li>
                    ))}
                </ul>
            ) : null}

            {!error && !trackId && catalog.singles.length > 0 ? (
                <section className={css.singles}>
                    <h2 className={css.sectionTitle}>Синглы</h2>
                    <TrackRows
                        tracks={catalog.singles}
                        currentId={currentTrack?.id ?? null}
                        playing={player.playing}
                        onSelect={(id) => openTrack(id, false)}
                        onPress={(id) => {
                            if (id === currentTrack?.id && player.playing) {
                                player.pause();
                                return;
                            }
                            if (id === currentTrack?.id) {
                                player.play();
                                return;
                            }
                            openTrack(id, true);
                        }}
                    />
                </section>
            ) : null}

            {missing && !loading ? (
                <p className={css.empty} role="status">Запись не найдена или ещё не опубликована.</p>
            ) : null}

            {track ? (
                <>
                    <h1 className={css.title}>{track.title}</h1>
                    {album ? (
                        <p className={css.back}>
                            <Link to={collectionPublicPath('album', album.slug || album.id)}>{`Альбом «${album.title}»`}</Link>
                        </p>
                    ) : null}
                    <TrackPlayer
                        title={track.title}
                        credits={track.credits}
                        description={track.description}
                        coverUrl={track.hasCover
                            ? trackCoverDisplayUrl(track.id, track.coverVersion, displayWidth)
                            : null}
                        src={trackAudioUrl(track.id, track.audioVersion)}
                        playRequest={0}
                        hasPrevious={selectedIndex > 0}
                        hasNext={nextTrack !== null}
                        onPrevious={() => player.previous()}
                        onNext={() => player.next()}
                        onRequestPlay={() => {
                            const startIndex = Math.max(0, trackQueue.findIndex((item) => item.id === track.id));
                            player.playQueue(trackQueue, startIndex, { autoAdvance: continueList });
                        }}
                        listen={{ trackId: track.id, albumId: track.albumId ?? null }}
                    />
                </>
            ) : null}
            </>
            </SkeletonSlot>
            </div>
        </main>
    );
};
