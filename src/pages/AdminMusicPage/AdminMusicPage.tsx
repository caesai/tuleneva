/**
 * @file Библиотека музыки супер-админа: треки, альбомы и плейлисты отдельными списками.
 * Сверху сводка прослушиваний и скачиваний за 7 дней со значком ноты, в строках — счётчики.
 * Сервер пускает только super_admin.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppHeader } from '@/components/AppHeader/AppHeader.tsx';
import {
    collectionCoverThumbUrl,
    deleteCollection,
    deleteMusicTrack,
    fetchManageCollections,
    fetchManageTracks,
    fetchMusicStats,
    fetchTrackBlob,
    publishCollection,
    publishMusicTrack,
    trackAudioUrl,
    trackCoverThumbUrl,
    trackCoverUrl,
    unpublishCollection,
    unpublishMusicTrack,
} from '@/api/music.api.ts';
import { CollectionSheet } from '@/pages/AdminMusicPage/CollectionSheet.tsx';
import { CollectionTracksSheet } from '@/pages/AdminMusicPage/CollectionTracksSheet.tsx';
import { TrackSheet } from '@/pages/AdminMusicPage/TrackSheet.tsx';
import {
    AlbumIcon,
    ListIcon,
    MusicNoteIcon,
    PencilIcon,
    PlayIcon,
    PlusIcon,
    PublishIcon,
    TrashIcon,
    UnpublishIcon,
} from '@/components/Icons/Icons.tsx';
import { TrackPlayer } from '@/components/TrackPlayer/TrackPlayer.tsx';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';
import { FadeImg } from '@/components/Skeleton/FadeImg.tsx';
import { Bone } from '@/components/Skeleton/Bone.tsx';
import { LibrarySkeleton } from '@/components/Skeleton/layouts.tsx';
import { SkeletonSlot } from '@/components/Skeleton/SkeletonSlot.tsx';
import { useAuth } from '@/hooks/useAuth.ts';
import type {
    IMusicCollection,
    IMusicItemStats,
    IMusicStats,
    IMusicTrack,
    IMusicTrackStats,
} from '@/types/music.types.ts';
import css from './AdminMusicPage.module.css';

type LibraryTab = 'tracks' | 'albums' | 'playlists';
type SheetKind = 'track' | 'collection' | 'compose';

interface PlayerSource {
    src: string;
    title: string;
    credits: string;
    description: string | null;
    coverUrl: string | null;
    revoke?: boolean;
}

interface PendingAction {
    kind: 'track' | 'collection';
    id: string;
    action: 'unpublish' | 'delete';
    title: string;
}

/**
 * «1 запись», «2 записи», «5 записей».
 * @param count Число
 * @returns Подпись
 */
const countLabel = (count: number): string => {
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

const ADD_LABEL: Record<LibraryTab, string> = {
    tracks: 'Новая запись',
    albums: 'Новый альбом',
    playlists: 'Новый плейлист',
};

/** Подпись и значок вкладки. Те же разделы, что были текстом. */
const TAB_META: Record<LibraryTab, { label: string; Icon: React.FC<{ className?: string }> }> = {
    tracks: { label: 'Треки', Icon: MusicNoteIcon },
    albums: { label: 'Альбомы', Icon: AlbumIcon },
    playlists: { label: 'Плейлисты', Icon: ListIcon },
};

const EMPTY_COPY: Record<LibraryTab, string> = {
    tracks: 'Пока нет записей.',
    albums: 'Пока нет альбомов.',
    playlists: 'Пока нет плейлистов.',
};

const ZERO_STATS: IMusicItemStats = {
    plays7d: 0,
    playsAll: 0,
    completes7d: 0,
    completesAll: 0,
};

/**
 * «1 прослушивание», «2 прослушивания», «5 прослушиваний».
 * @param count Число
 * @returns Подпись
 */
const playsLabel = (count: number): string => {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) {
        return `${count} прослушивание`;
    }
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
        return `${count} прослушивания`;
    }
    return `${count} прослушиваний`;
};

/**
 * «1 скачивание», «2 скачивания», «5 скачиваний».
 * @param count Число
 * @returns Подпись
 */
const downloadsLabel = (count: number): string => {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) {
        return `${count} скачивание`;
    }
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
        return `${count} скачивания`;
    }
    return `${count} скачиваний`;
};

/**
 * Две строки счётчика: окно 7 дней и всё время. Фраза не рвётся посередине числа.
 * Скачивания есть только у записи. У альбома и плейлиста их нет.
 * @param props.stats Прослушивания или пусто, тогда нули
 * @param props.downloads Скачивания записи. Нет поля — строка только про прослушивания
 * @returns Абзац
 */
const ListenCaption: React.FC<{
    stats?: IMusicItemStats;
    downloads?: Pick<IMusicTrackStats, 'downloads7d' | 'downloadsAll'>;
}> = ({ stats, downloads }) => {
    const item = stats ?? ZERO_STATS;
    const weekDownloads = downloads ? `${downloads.downloads7d} скач., ` : '';
    const allDownloads = downloads ? `${downloads.downloadsAll} скач., ` : '';
    return (
        <p className={css.listen}>
            {`7 дней: ${item.plays7d} прослуш., ${weekDownloads}${item.completes7d} до конца. `}
            <br />
            {`Всего: ${item.playsAll} прослуш., ${allDownloads}${item.completesAll} до конца`}
        </p>
    );
};

/**
 * Квадрат 44px: картинка или нота.
 * @param src Адрес или null
 * @returns Обложка
 */
const ThumbFrame: React.FC<{ src: string | null }> = ({ src }) => (
    src
        ? <FadeImg className={css.thumb} src={src} alt="" />
        : (
            <span className={css.thumb} aria-hidden="true">
                <MusicNoteIcon className={css.thumbIcon} />
            </span>
        )
);

/**
 * Обложка в списке. Опубликованная — прямой URL с `?v=`.
 * Черновик `<img>` не посылает JWT, поэтому байты качаются с токеном и живут в object URL.
 * @param props.src Адрес обложки или null
 * @param props.draft Черновик: нужен токен
 * @returns Квадрат
 */
const CoverThumb: React.FC<{ src: string | null; draft: boolean }> = ({ src, draft }) => {
    const [blobUrl, setBlobUrl] = useState<string | null>(null);

    useEffect(() => {
        if (!draft || !src) {
            return undefined;
        }
        let active = true;
        let objectUrl: string | null = null;
        void fetchTrackBlob(src).then((url) => {
            if (!active) {
                URL.revokeObjectURL(url);
                return;
            }
            objectUrl = url;
            setBlobUrl(url);
        }).catch(() => undefined);
        return () => {
            active = false;
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
            }
        };
    }, [draft, src]);

    if (draft && src && !blobUrl) {
        return <Bone height={44} width={44} />;
    }
    return <ThumbFrame src={draft ? blobUrl : src} />;
};

/**
 * Точка черновика или эфира.
 * @param props.published Запись или подборка опубликована
 * @returns Метка
 */
const StatusMark: React.FC<{ published: boolean }> = ({ published }) => (
    <span className={published ? css.markOn : css.markOff}>
        {published ? 'В эфире' : 'Черновик'}
    </span>
);

/**
 * Списки библиотеки. Создание и правка открываются листом, на телефоне снизу.
 * Повтор 401/403 один раз: список запрашивается сразу после сессии.
 * @returns Страница /admin/music
 */
export const AdminMusicPage: React.FC = () => {
    const { capabilities, isLoading, authStatus } = useAuth();
    const [tracks, setTracks] = useState<IMusicTrack[]>([]);
    const [collections, setCollections] = useState<IMusicCollection[]>([]);
    const [stats, setStats] = useState<IMusicStats | null>(null);
    const [statsError, setStatsError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    /** Первая загрузка уже дошла до конца: повтор не прячет списки. */
    const [seenLibrary, setSeenLibrary] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<LibraryTab>('tracks');
    const [sheet, setSheet] = useState<SheetKind | null>(null);
    const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
    const [editingCollectionId, setEditingCollectionId] = useState<string | null>(null);
    const [player, setPlayer] = useState<PlayerSource | null>(null);
    const [playRequest, setPlayRequest] = useState(0);
    const [pending, setPending] = useState<PendingAction | null>(null);
    const errorRef = useRef<HTMLParagraphElement>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        const readTracks = async () => {
            try {
                return await fetchManageTracks();
            } catch (err) {
                const status = (err as { status?: number }).status;
                if (status === 401 || status === 403) {
                    return fetchManageTracks();
                }
                throw err;
            }
        };
        try {
            const [nextTracks, nextCollections] = await Promise.all([
                readTracks(),
                fetchManageCollections().catch((err: unknown) => {
                    const status = (err as { status?: number }).status;
                    if (status === 401 || status === 403) {
                        return fetchManageCollections();
                    }
                    throw err;
                }),
            ]);
            setTracks(nextTracks);
            setCollections(nextCollections);
            try {
                setStats(await fetchMusicStats().catch((err: unknown) => {
                    const status = (err as { status?: number }).status;
                    if (status === 401 || status === 403) {
                        return fetchMusicStats();
                    }
                    throw err;
                }));
                setStatsError(null);
            } catch {
                setStats(null);
                setStatsError('Статистика не загрузилась.');
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Не удалось загрузить записи.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (isLoading || authStatus === 'loading' || !capabilities.isSuperAdmin) {
            return;
        }
        void load();
    }, [authStatus, capabilities.isSuperAdmin, isLoading, load]);

    useEffect(() => {
        if (!loading) {
            setSeenLibrary(true);
        }
    }, [loading]);

    useEffect(() => {
        const node = errorRef.current;
        if (error && node && typeof node.scrollIntoView === 'function') {
            node.scrollIntoView({ block: 'nearest' });
        }
    }, [error]);

    useEffect(() => () => {
        if (player?.revoke) {
            URL.revokeObjectURL(player.src);
        }
    }, [player]);

    const albums = collections.filter((collection) => collection.type === 'album');
    const playlists = collections.filter((collection) => collection.type === 'playlist');
    const editingTrack = tracks.find((track) => track.id === editingTrackId) ?? null;
    const editingCollection = collections.find((collection) => collection.id === editingCollectionId) ?? null;
    const sheetType = tab === 'playlists' ? 'playlist' : 'album';

    const closeSheet = () => {
        setSheet(null);
        setEditingTrackId(null);
        setEditingCollectionId(null);
    };

    const selectTab = (next: LibraryTab) => {
        setTab(next);
        closeSheet();
    };

    const openAdd = () => {
        setError(null);
        if (tab === 'tracks') {
            setEditingTrackId(null);
            setEditingCollectionId(null);
            setSheet('track');
            return;
        }
        setEditingTrackId(null);
        setEditingCollectionId(null);
        setSheet('collection');
    };

    /**
     * Слушает сохранённую запись. Черновик качается с JWT, опубликованная — прямым URL.
     * @param track Запись
     */
    const listen = async (track: IMusicTrack) => {
        setError(null);
        try {
            if (track.status === 'published') {
                setPlayer({
                    src: trackAudioUrl(track.id, track.audioVersion),
                    title: track.title,
                    credits: track.credits,
                    description: track.description,
                    coverUrl: track.hasCover ? trackCoverUrl(track.id, track.coverVersion) : null,
                });
            } else {
                const src = await fetchTrackBlob(trackAudioUrl(track.id, track.audioVersion));
                setPlayer({
                    src,
                    title: track.title,
                    credits: track.credits,
                    description: track.description,
                    coverUrl: null,
                    revoke: true,
                });
            }
            setPlayRequest((value) => value + 1);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Не удалось открыть файл.');
        }
    };

    const confirmPending = async () => {
        if (!pending) {
            return;
        }
        setError(null);
        try {
            if (pending.kind === 'track') {
                if (pending.action === 'delete') {
                    await deleteMusicTrack(pending.id);
                } else {
                    await unpublishMusicTrack(pending.id);
                }
                if (editingTrackId === pending.id) {
                    closeSheet();
                }
            } else if (pending.action === 'delete') {
                await deleteCollection(pending.id);
                if (editingCollectionId === pending.id) {
                    closeSheet();
                }
            } else {
                await unpublishCollection(pending.id);
            }
            setPending(null);
            await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Не удалось выполнить действие.');
        }
    };

    const publishCollectionNow = async (collection: IMusicCollection) => {
        setError(null);
        try {
            await publishCollection(collection.id);
            await load();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Не удалось изменить публикацию.');
        }
    };

    if (isLoading || authStatus === 'loading') {
        return (
            <main className={css.page}>
                <AppHeader title="Музыка" backTo="/admin" backLabel="К разделам" />
                <div className={css.body}>
                    <SkeletonSlot pending label="Загрузка записей" skeleton={<LibrarySkeleton />} />
                </div>
            </main>
        );
    }

    if (!capabilities.isSuperAdmin) {
        return (
            <main className={css.page}>
                <p>Публиковать музыку может только супер-админ.</p>
                <Link to="/admin">К разделам</Link>
            </main>
        );
    }

    const visibleCollections = tab === 'albums' ? albums : playlists;
    const listEmpty = tab === 'tracks' ? tracks.length === 0 : visibleCollections.length === 0;
    const confirmTitle = pending
        ? pending.action === 'delete'
            ? `Удалить «${pending.title}»?`
            : `Снять «${pending.title}» с публикации?`
        : '';
    const confirmBody = pending?.kind === 'collection'
        ? pending.action === 'delete'
            ? 'Подборка исчезнет. Записи останутся.'
            : 'Гости перестанут видеть подборку. Черновик останется у вас.'
        : pending?.action === 'delete'
            ? 'Файл и карточка исчезнут. Это нельзя отменить.'
            : 'Гости перестанут видеть запись. Черновик останется у вас.';

    return (
        <main className={css.page}>
            <AppHeader title="Музыка" backTo="/admin" backLabel="К разделам">
                <button
                    type="button"
                    className={css.addButton}
                    aria-label={ADD_LABEL[tab]}
                    title={ADD_LABEL[tab]}
                    onClick={openAdd}
                >
                    <PlusIcon className={css.addIcon} />
                </button>
            </AppHeader>
            <div className={css.body}>
                <p className={css.lead}>
                    Черновик слышите вы. Гости увидят запись только после публикации.
                </p>
                <SkeletonSlot
                    pending={loading && !seenLibrary}
                    label="Загрузка записей"
                    skeleton={<LibrarySkeleton />}
                >
                <>
                {stats ? (
                    <section className={css.summary} aria-label="Сводка за 7 дней">
                        <h2 className={css.summaryTitle}>
                            <MusicNoteIcon className={css.summaryIcon} />
                            За 7 дней
                        </h2>
                        <p className={css.summaryMetrics}>
                            <span>{playsLabel(stats.summary.plays)}</span>
                            <span>{downloadsLabel(stats.summary.downloads)}</span>
                            <span>{`до конца ${stats.summary.completes}`}</span>
                            <span>{`поделились ${stats.summary.shares}`}</span>
                        </p>
                        <p className={css.summaryLine}>
                            {stats.summary.topSources.length > 0
                                ? `Источники: ${stats.summary.topSources.map((item) => `${item.source || 'без метки'} ${item.count}`).join(', ')}`
                                : 'Источники: пока нет'}
                        </p>
                        <p className={css.summaryLine}>
                            {stats.summary.topTracks.length > 0
                                ? `Записи: ${stats.summary.topTracks.map((item) => `${item.title} ${item.plays}`).join(', ')}`
                                : 'Записи: пока нет'}
                        </p>
                    </section>
                ) : statsError ? (
                    <p className={css.summaryLine} role="status">{statsError}</p>
                ) : null}
                <div className={css.tabs} role="tablist" aria-label="Разделы библиотеки">
                    {(['tracks', 'albums', 'playlists'] as const).map((item) => {
                        const meta = TAB_META[item];
                        return (
                            <button
                                key={item}
                                type="button"
                                role="tab"
                                className={css.tab}
                                aria-selected={tab === item}
                                onClick={() => selectTab(item)}
                            >
                                <meta.Icon className={css.tabIcon} />
                                {meta.label}
                            </button>
                        );
                    })}
                </div>

                {error && sheet === null ? <p ref={errorRef} className={css.error} role="alert">{error}</p> : null}

                {player ? (
                    <TrackPlayer
                        title={player.title}
                        credits={player.credits}
                        description={player.description}
                        coverUrl={player.coverUrl}
                        src={player.src}
                        playRequest={playRequest}
                    />
                ) : null}

                {listEmpty ? (
                    <p className={css.empty}>{EMPTY_COPY[tab]}</p>
                ) : tab === 'tracks' ? (
                    <ul className={css.list}>
                        {tracks.map((track) => {
                            const published = track.status === 'published';
                            const meta = [track.credits, track.albumTitle].filter(Boolean).join(' · ');
                            return (
                                <li key={track.id} className={css.row}>
                                    <CoverThumb
                                        src={track.hasCover ? trackCoverThumbUrl(track.id, track.coverVersion) : null}
                                        draft={!published}
                                    />
                                    <div className={css.rowMain}>
                                        <p className={css.rowTitle}>{track.title}</p>
                                        <p className={css.rowMeta}>
                                            {meta ? <span className={css.rowMetaText}>{meta}</span> : null}
                                            <StatusMark published={published} />
                                        </p>
                                        {stats ? (
                                            <ListenCaption
                                                stats={stats.tracks[track.id]}
                                                downloads={stats.tracks[track.id] ?? {
                                                    downloads7d: 0,
                                                    downloadsAll: 0,
                                                }}
                                            />
                                        ) : null}
                                    </div>
                                    <div className={css.rowActions}>
                                        <button
                                            type="button"
                                            className={css.play}
                                            aria-label={`Слушать ${track.title}`}
                                            title={`Слушать ${track.title}`}
                                            onClick={() => void listen(track)}
                                        >
                                            <PlayIcon className={css.rowIcon} />
                                        </button>
                                        {published ? (
                                            <button
                                                type="button"
                                                className={css.iconButton}
                                                aria-label={`Снять «${track.title}» с публикации`}
                                                title="Снять с публикации"
                                                onClick={() => setPending({ kind: 'track', id: track.id, action: 'unpublish', title: track.title })}
                                            >
                                                <UnpublishIcon className={css.rowIcon} />
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                className={css.iconButton}
                                                aria-label={`Опубликовать «${track.title}»`}
                                                title="Опубликовать"
                                                onClick={() => {
                                                    void publishMusicTrack(track.id)
                                                        .then(() => load())
                                                        .catch((err: unknown) => {
                                                            setError(err instanceof Error ? err.message : 'Не удалось опубликовать.');
                                                        });
                                                }}
                                            >
                                                <PublishIcon className={css.rowIcon} />
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            className={css.iconButton}
                                            aria-label={`Изменить «${track.title}»`}
                                            title="Изменить"
                                            onClick={() => {
                                                setError(null);
                                                setEditingTrackId(track.id);
                                                setSheet('track');
                                            }}
                                        >
                                            <PencilIcon className={css.rowIcon} />
                                        </button>
                                        <button
                                            type="button"
                                            className={`${css.iconButton} ${css.danger}`}
                                            aria-label={`Удалить «${track.title}»`}
                                            title="Удалить"
                                            onClick={() => setPending({ kind: 'track', id: track.id, action: 'delete', title: track.title })}
                                        >
                                            <TrashIcon className={css.rowIcon} />
                                        </button>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <ul className={css.list}>
                        {visibleCollections.map((collection) => {
                            const published = collection.status === 'published';
                            return (
                                <li key={collection.id} className={css.row}>
                                    <CoverThumb
                                        src={collection.hasCover ? collectionCoverThumbUrl(collection.id, collection.coverVersion) : null}
                                        draft={!published}
                                    />
                                    <div className={css.rowMain}>
                                        <p className={css.rowTitle}>{collection.title}</p>
                                        <p className={css.rowMeta}>
                                            <span className={css.rowMetaText}>{countLabel(collection.trackCount)}</span>
                                            <StatusMark published={published} />
                                        </p>
                                        {stats ? (
                                            <ListenCaption
                                                stats={(collection.type === 'album' ? stats.albums : stats.playlists)[collection.id]}
                                            />
                                        ) : null}
                                    </div>
                                    <div className={css.rowActions}>
                                        {published ? (
                                            <button
                                                type="button"
                                                className={css.iconButton}
                                                aria-label={`Снять «${collection.title}» с публикации`}
                                                title="Снять с публикации"
                                                onClick={() => setPending({
                                                    kind: 'collection',
                                                    id: collection.id,
                                                    action: 'unpublish',
                                                    title: collection.title,
                                                })}
                                            >
                                                <UnpublishIcon className={css.rowIcon} />
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                className={css.iconButton}
                                                aria-label={`Опубликовать «${collection.title}»`}
                                                title="Опубликовать"
                                                onClick={() => void publishCollectionNow(collection)}
                                            >
                                                <PublishIcon className={css.rowIcon} />
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            className={css.iconButton}
                                            aria-label={`Изменить «${collection.title}»`}
                                            title="Изменить"
                                            onClick={() => {
                                                setError(null);
                                                setEditingCollectionId(collection.id);
                                                setSheet('collection');
                                            }}
                                        >
                                            <PencilIcon className={css.rowIcon} />
                                        </button>
                                        <button
                                            type="button"
                                            className={css.iconButton}
                                            aria-label={`Состав: ${collection.title}`}
                                            title="Состав"
                                            onClick={() => {
                                                setError(null);
                                                setEditingCollectionId(collection.id);
                                                setSheet('compose');
                                            }}
                                        >
                                            <ListIcon className={css.rowIcon} />
                                        </button>
                                        <button
                                            type="button"
                                            className={`${css.iconButton} ${css.danger}`}
                                            aria-label={`Удалить «${collection.title}»`}
                                            title="Удалить"
                                            onClick={() => setPending({
                                                kind: 'collection',
                                                id: collection.id,
                                                action: 'delete',
                                                title: collection.title,
                                            })}
                                        >
                                            <TrashIcon className={css.rowIcon} />
                                        </button>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
                </>
                </SkeletonSlot>
            </div>

            <ModalPopup
                isOpen={sheet === 'track'}
                onClose={closeSheet}
                title={editingTrackId ? 'Правка' : 'Новая запись'}
            >
                <TrackSheet
                    key={editingTrackId ?? 'new'}
                    editingId={editingTrackId}
                    initial={{
                        title: editingTrack?.title ?? '',
                        credits: editingTrack?.credits ?? '',
                        description: editingTrack?.description ?? '',
                        albumId: editingTrack?.albumId ?? '',
                    }}
                    albums={albums}
                    error={error}
                    onError={setError}
                    onPreview={setPlayer}
                    onDone={() => {
                        closeSheet();
                        setPlayer(null);
                        void load();
                    }}
                    onCancel={closeSheet}
                />
            </ModalPopup>

            <ModalPopup
                isOpen={sheet === 'collection'}
                onClose={closeSheet}
                title={editingCollection
                    ? (editingCollection.type === 'album' ? 'Правка альбома' : 'Правка плейлиста')
                    : ADD_LABEL[tab === 'tracks' ? 'albums' : tab]}
            >
                <CollectionSheet
                    key={editingCollectionId ?? `new-${sheetType}`}
                    type={editingCollection?.type ?? sheetType}
                    collection={editingCollection}
                    error={error}
                    onError={setError}
                    onDone={() => {
                        closeSheet();
                        void load();
                    }}
                />
            </ModalPopup>

            <ModalPopup
                isOpen={sheet === 'compose' && editingCollection !== null}
                onClose={closeSheet}
                title={editingCollection ? `Состав «${editingCollection.title}»` : 'Состав'}
            >
                {editingCollection ? (
                    <CollectionTracksSheet
                        collection={editingCollection}
                        tracks={tracks}
                        error={error}
                        onReload={() => void load()}
                        onError={setError}
                    />
                ) : null}
            </ModalPopup>

            <ModalPopup isOpen={pending !== null} onClose={() => setPending(null)} title={confirmTitle}>
                {pending ? (
                    <>
                        <p>{confirmBody}</p>
                        <div className={css.formActions}>
                            <button type="button" className={css.quiet} onClick={() => setPending(null)}>
                                Отмена
                            </button>
                            <button type="button" className={css.confirmDanger} onClick={() => void confirmPending()}>
                                {pending.action === 'delete' ? 'Удалить' : 'Снять'}
                            </button>
                        </div>
                    </>
                ) : null}
            </ModalPopup>
        </main>
    );
};
