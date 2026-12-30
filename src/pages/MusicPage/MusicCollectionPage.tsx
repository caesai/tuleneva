/**
 * @file Страница альбома или плейлиста: обложка, текст и плеер по порядку подборки.
 * Крупный кадр — лёгкий WebP. Плеер берёт тот же адрес, если обложка записи та же.
 * Конец записи включает следующую в этом порядке и останавливается на последней.
 * Звук держит общая оболочка /music: уход в каталог или на запись его не рвёт.
 * Назад и «Поделиться» живут в общей липкой шапке. У альбома там же «Скачать альбом».
 * «Скачать» одной записи — на каждой строке.
 * Прослушивание и шаринг пишут анонимную статистику с меткой источника.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import {
    collectionCoverDisplayUrl,
    collectionCoverThumbUrl,
    collectionCoverUrl,
    fetchCollection,
    trackAudioUrl,
} from '@/api/music.api.ts';
import { TrackPlayer } from '@/components/TrackPlayer/TrackPlayer.tsx';
import { FadeImg } from '@/components/Skeleton/FadeImg.tsx';
import { CollectionSkeleton } from '@/components/Skeleton/layouts.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import { MUSIC_PAGE_META, toAbsoluteUrl, type IPageMeta } from '@/config/siteMeta.ts';
import { collectionPublicPath } from '../../../shared/musicSlug.ts';
import { useMusicPlayer } from '@/hooks/useMusicPlayer.ts';
import { usePageMeta } from '@/hooks/usePageMeta.ts';
import { playerCoverUrl, useCoverDisplayWidth } from '@/music/coverDisplay.ts';
import { captureListenSource, type ListenTarget } from '@/music/listenStats.ts';
import { toQueueItem } from '@/music/musicQueue.ts';
import type { IMusicCollection } from '@/types/music.types.ts';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import { MusicNoteIcon } from '@/components/Icons/Icons.tsx';
import { DownloadAlbumLink } from './DownloadAlbumLink.tsx';
import { SharePageButton } from './SharePageButton.tsx';
import { TrackRows } from './TrackRows.tsx';
import { useCanonicalMusicPath } from './useCanonicalMusicPath.ts';
import css from './MusicPage.module.css';

/**
 * Большая обложка и записи. Previous и next идут по порядку подборки.
 * @returns Страница /music/album/:slug или /music/playlist/:slug
 */
export const MusicCollectionPage: React.FC = () => {
    const { id } = useParams();
    const location = useLocation();
    const collectionType: 'album' | 'playlist' = location.pathname.includes('/music/playlist/')
        ? 'playlist'
        : 'album';
    const displayWidth = useCoverDisplayWidth();
    const player = useMusicPlayer();
    const { current: currentTrack, prepareQueue } = player;
    const currentTrackId = currentTrack?.id ?? null;

    useEffect(() => {
        captureListenSource(location.search);
    }, [location.search]);
    const [collection, setCollection] = useState<IMusicCollection | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [reloadKey, setReloadKey] = useState(0);
    const [trackId, setTrackId] = useState<string | null>(null);

    const seenReload = useRef(-1);
    useEffect(() => {
        const sameCollection = Boolean(
            collection && id && (collection.id === id || collection.slug === id),
        );
        if (sameCollection && seenReload.current === reloadKey) {
            return undefined;
        }
        seenReload.current = reloadKey;
        let cancelled = false;
        setLoading(true);
        setError(null);
        if (!sameCollection) {
            setCollection(null);
            setTrackId(null);
        }
        if (!id) {
            setLoading(false);
            setError('Подборка не найдена или ещё не опубликована.');
            return undefined;
        }
        fetchCollection(id, collectionType)
            .then((next) => {
                if (!cancelled) {
                    setCollection(next);
                }
            })
            .catch((err: unknown) => {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'Не удалось загрузить подборку.');
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setLoading(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [collection, collectionType, id, reloadKey]);

    const tracks = useMemo(() => collection?.tracks ?? [], [collection]);
    const currentInCollection = Boolean(
        currentTrack && tracks.some((track) => track.id === currentTrack.id),
    );
    const selectedId = currentInCollection ? currentTrack?.id ?? null : trackId;
    const selected = tracks.find((track) => track.id === selectedId) ?? null;
    const selectedIndex = tracks.findIndex((track) => track.id === selectedId);
    const nextTrack = selectedIndex >= 0 && selectedIndex < tracks.length - 1
        ? tracks[selectedIndex + 1]
        : null;
    const kindLabel = collection?.type === 'playlist' ? 'Плейлист' : 'Альбом';
    const playing = Boolean(currentInCollection && player.playing);

    /**
     * Контекст статистики для записи внутри этой подборки.
     * @param item Запись
     * @returns Цель события
     */
    const listenTarget = useCallback((item: { id: string; albumId?: string | null }): ListenTarget => ({
        trackId: item.id,
        albumId: collection?.type === 'album' ? collection.id : item.albumId ?? null,
        playlistId: collection?.type === 'playlist' ? collection.id : null,
    }), [collection]);

    const queue = useMemo(() => {
        if (!collection) {
            return [];
        }
        return tracks.map((item) => toQueueItem(item, {
            collection,
            displayWidth,
            listen: listenTarget(item),
        }));
    }, [collection, displayWidth, listenTarget, tracks]);

    useEffect(() => {
        if (!collection || queue.length === 0) {
            return;
        }
        const currentIndex = currentTrackId
            ? queue.findIndex((item) => item.id === currentTrackId)
            : -1;
        if (currentIndex >= 0) {
            prepareQueue(queue, currentIndex, { autoAdvance: true });
            setTrackId(queue[currentIndex].id);
        }
    }, [collection, currentTrackId, prepareQueue, queue]);

    const canonicalPath = collection && id && (collection.id === id || collection.slug === id)
        ? collectionPublicPath(collection.type, collection.slug || collection.id)
        : null;
    useCanonicalMusicPath(canonicalPath);

    const pageMeta = useMemo<IPageMeta>(() => {
        if (!collection || !canonicalPath) {
            return MUSIC_PAGE_META;
        }
        const path = canonicalPath;
        const imagePath = collection.hasCover
            ? collectionCoverUrl(collection.id, collection.coverVersion)
            : MUSIC_PAGE_META.ogImagePath;
        return {
            ...MUSIC_PAGE_META,
            title: `${collection.title} — Тюленева 25`,
            description: collection.description || `${kindLabel} «${collection.title}»`,
            canonicalPath: path,
            ogType: collection.type === 'album' ? 'music.album' : 'music.playlist',
            ogImagePath: imagePath,
            ogImageAlt: collection.title,
            jsonLd: {
                '@context': 'https://schema.org',
                '@type': collection.type === 'album' ? 'MusicAlbum' : 'MusicPlaylist',
                name: collection.title,
                description: collection.description || undefined,
                url: toAbsoluteUrl(path),
                numTracks: collection.trackCount,
                ...(collection.hasCover
                    ? { image: toAbsoluteUrl(collectionCoverUrl(collection.id, collection.coverVersion)) }
                    : {}),
            },
        };
    }, [canonicalPath, collection, kindLabel]);
    usePageMeta(pageMeta);

    /**
     * Выбирает запись и просит плеер стартовать.
     * @param nextId Идентификатор
     */
    const playTrack = useCallback((nextId: string) => {
        const nextIndex = queue.findIndex((item) => item.id === nextId);
        if (nextIndex < 0) {
            return;
        }
        setTrackId(nextId);
        player.playQueue(queue, nextIndex, { autoAdvance: true });
    }, [player, queue]);

    /**
     * Пауза, если эта запись уже звучит.
     * @param nextId Идентификатор
     */
    const pressRow = (nextId: string) => {
        if (nextId === selectedId && playing) {
            player.pause();
            return;
        }
        playTrack(nextId);
    };

    /**
     * Выбирает строку и ставит файл на паузу, не обрывая чужую сессию без нужды.
     * @param nextId Идентификатор
     */
    const selectTrack = (nextId: string) => {
        const nextIndex = queue.findIndex((item) => item.id === nextId);
        setTrackId(nextId);
        if (nextIndex >= 0) {
            player.loadQueue(queue, nextIndex, { autoAdvance: true });
        }
    };

    return (
        <main className={css.shell}>
            <AppHeader title="Музыка" backTo="/music" backLabel="Вся музыка" holdTop>
                {collection ? (
                    <>
                        <DownloadAlbumLink collection={collection} />
                        <SharePageButton
                            title={`${collection.title} — Тюленева 25`}
                            url={toAbsoluteUrl(collectionPublicPath(
                                collection.type,
                                collection.slug || collection.id,
                            ))}
                            albumId={collection.type === 'album' ? collection.id : null}
                            playlistId={collection.type === 'playlist' ? collection.id : null}
                        />
                    </>
                ) : null}
            </AppHeader>
            <div className={player.hasStarted ? `${css.page} ${css.pageWithMini}` : css.page}>

            <SkeletonSlot
                pending={loading && !collection}
                label="Загрузка музыки"
                skeleton={<CollectionSkeleton />}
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

            {collection ? (
                <>
                    {collection.hasCover ? (
                        <FadeImg
                            className={css.heroCover}
                            src={collectionCoverDisplayUrl(collection.id, collection.coverVersion, displayWidth)}
                            alt={`Обложка «${collection.title}»`}
                        />
                    ) : (
                        <span className={css.heroCoverEmpty} aria-hidden="true">
                            <MusicNoteIcon className={css.placeholderIcon} />
                        </span>
                    )}
                    <p className={css.kicker}>{kindLabel}</p>
                    <h1 className={css.title}>{collection.title}</h1>
                    {collection.description ? <p className={css.lead}>{collection.description}</p> : null}
                    {tracks.length === 0 ? (
                        <p className={css.empty}>В этой подборке пока нет опубликованных записей.</p>
                    ) : (
                        <TrackRows
                            tracks={tracks}
                            currentId={selectedId}
                            playing={playing}
                            fallbackCoverUrl={collection.hasCover ? collectionCoverThumbUrl(collection.id, collection.coverVersion) : null}
                            artworkFromId={collection.hasCover ? collection.id : null}
                            artworkCoverVersion={collection.hasCover ? collection.coverVersion : null}
                            albumTitle={collection.type === 'album' ? collection.title : null}
                            numberTracks={collection.type === 'album'}
                            onSelect={selectTrack}
                            onPress={pressRow}
                        />
                    )}
                    {selected ? (
                        <TrackPlayer
                            title={selected.title}
                            credits={selected.credits}
                            description={selected.description}
                            coverUrl={playerCoverUrl(selected, collection, displayWidth)}
                            src={trackAudioUrl(selected.id, selected.audioVersion)}
                            playRequest={0}
                            hasPrevious={selectedIndex > 0}
                            hasNext={nextTrack !== null}
                            onPrevious={() => playTrack(tracks[selectedIndex - 1].id)}
                            onNext={() => playTrack(tracks[selectedIndex + 1].id)}
                            onRequestPlay={() => playTrack(selected.id)}
                            listen={listenTarget(selected)}
                        />
                    ) : null}
                </>
            ) : null}
            </>
            </SkeletonSlot>
            </div>
        </main>
    );
};
