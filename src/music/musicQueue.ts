/**
 * @file Очередь публичного плеера: одна карточка на запись, без второго audio.
 */
import {
    collectionCoverThumbUrl,
    trackAudioUrl,
    trackCoverDisplayUrl,
    trackCoverThumbUrl,
} from '@/api/music.api.ts';
import { playerCoverUrl } from '@/music/coverDisplay.ts';
import type { ListenTarget } from '@/music/listenStats.ts';
import type { IMusicCollection, IMusicTrack } from '@/types/music.types.ts';
import type { CoverPageWidth } from '../../shared/coverPage.ts';

/**
 * Запись в общей очереди. Обложка плеера и миниатюра полосы могут отличаться.
 */
export interface MusicQueueItem {
    /** Идентификатор записи. */
    id: string;
    /** Slug для `/music/track/:slug`. */
    slug: string | null;
    /** Название. */
    title: string;
    /** Кто играет. */
    credits: string;
    /** Короткий текст или null. */
    description: string | null;
    /** Кадр полного плеера. */
    coverUrl: string | null;
    /** Квадрат мини-полосы. */
    thumbUrl: string | null;
    /** Адрес MP3. */
    src: string;
    /** Цель статистики. Без trackId события не пишутся: так играет админский предпросмотр. */
    listen: ListenTarget;
    /** blob: URL черновика или локального файла — снять при смене очереди. */
    revokeSrc?: boolean;
}

/**
 * Миниатюра записи: своя, иначе кадр подборки.
 * @param track Запись
 * @param collection Подборка или null
 * @returns URL или null
 */
export const queueThumbUrl = (
    track: IMusicTrack,
    collection: IMusicCollection | null,
): string | null => {
    if (track.hasCover) {
        return trackCoverThumbUrl(track.id, track.coverVersion);
    }
    if (collection?.hasCover) {
        return collectionCoverThumbUrl(collection.id, collection.coverVersion);
    }
    return null;
};

/**
 * Собирает элемент очереди из карточки каталога.
 * @param track Запись
 * @param options Подборка, ширина кадра и цель статистики
 * @returns Элемент очереди
 */
export const toQueueItem = (
    track: IMusicTrack,
    options: {
        collection?: IMusicCollection | null;
        displayWidth: CoverPageWidth;
        listen: ListenTarget;
        coverUrl?: string | null;
    },
): MusicQueueItem => {
    const collection = options.collection ?? null;
    return {
        id: track.id,
        slug: track.slug ?? null,
        title: track.title,
        credits: track.credits,
        description: track.description,
        coverUrl: options.coverUrl ?? (
            track.hasCover
                ? (collection
                    ? playerCoverUrl(track, collection, options.displayWidth)
                    : trackCoverDisplayUrl(track.id, track.coverVersion, options.displayWidth))
                : null
        ),
        thumbUrl: queueThumbUrl(track, collection),
        src: trackAudioUrl(track.id, track.audioVersion),
        listen: options.listen,
    };
};
