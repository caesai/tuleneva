/**
 * @file Страница альбома или плейлиста: обложка, текст и плеер по порядку подборки.
 * Крупный кадр — лёгкий WebP. Плеер берёт тот же адрес, если обложка записи та же.
 * Конец записи включает следующую в этом порядке и останавливается на последней.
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
import { usePageMeta } from '@/hooks/usePageMeta.ts';
import { playerCoverUrl, useCoverDisplayWidth } from '@/music/coverDisplay.ts';
import { captureListenSource, type ListenTarget } from '@/music/listenStats.ts';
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

    useEffect(() => {
        captureListenSource(location.search);
    }, [location.search]);
    const [collection, setCollection] = useState<IMusicCollection | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [reloadKey, setReloadKey] = useState(0);
    const [trackId, setTrackId] = useState<string | null>(null);
    const [playRequest, setPlayRequest] = useState(0);
    const [pauseRequest, setPauseRequest] = useState(0);
    const [playing, setPlaying] = useState(false);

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

    const tracks = collection?.tracks ?? [];
    const selected = tracks.find((track) => track.id === trackId) ?? null;
    const selectedIndex = tracks.findIndex((track) => track.id === trackId);
    const nextTrack = selectedIndex >= 0 && selectedIndex < tracks.length - 1
        ? tracks[selectedIndex + 1]
        : null;
    const kindLabel = collection?.type === 'playlist' ? 'Плейлист' : 'Альбом';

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
        setTrackId(nextId);
        setPlayRequest((value) => value + 1);
    }, []);

    const advanceTrack = useCallback(() => {
        if (nextTrack) {
            setTrackId(nextTrack.id);
        }
    }, [nextTrack]);

    /**
     * Пауза, если эта запись уже звучит.
     * @param nextId Идентификатор
     */
    const pressRow = (nextId: string) => {
        if (nextId === trackId && playing) {
            setPauseRequest((value) => value + 1);
            return;
        }
        playTrack(nextId);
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
            <div className={css.page}>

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
                            currentId={trackId}
                            playing={playing}
                            fallbackCoverUrl={collection.hasCover ? collectionCoverThumbUrl(collection.id, collection.coverVersion) : null}
                            artworkFromId={collection.hasCover ? collection.id : null}
                            artworkCoverVersion={collection.hasCover ? collection.coverVersion : null}
                            albumTitle={collection.type === 'album' ? collection.title : null}
                            numberTracks={collection.type === 'album'}
                            onSelect={setTrackId}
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
                            playRequest={playRequest}
                            pauseRequest={pauseRequest}
                            hasPrevious={selectedIndex > 0}
                            hasNext={nextTrack !== null}
                            autoAdvance
                            nextSrc={nextTrack ? trackAudioUrl(nextTrack.id, nextTrack.audioVersion) : null}
                            nextListen={nextTrack ? listenTarget(nextTrack) : null}
                            onPlayingChange={setPlaying}
                            onPrevious={() => playTrack(tracks[selectedIndex - 1].id)}
                            onNext={() => playTrack(tracks[selectedIndex + 1].id)}
                            onAutoAdvance={advanceTrack}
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
