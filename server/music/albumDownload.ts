/**
 * @file ZIP опубликованного альбома.
 * Каждый MP3 собирает {@link prepareTrackDownload}: те же ID3v2.3, что у одиночного скачивания.
 * Архив пишется методом store. Временные файлы удаляются при завершении, обрыве и ошибке.
 * Одновременно собирается один архив, чтобы параллельные запросы не забили диск и CPU.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response } from 'express';
import { albumTrackZipName, contentDispositionArchive } from '../../shared/musicDownload';
import type { MusicCollectionDocument } from '../models/MusicCollection';
import type { MusicTrackDocument } from '../models/MusicTrack';
import type { ObjectStorage } from '../storage/objectStorage';
import { recordTrackDownload } from './musicEvents';
import { prepareTrackDownload } from './musicDownload';
import { loadOrderedTracks } from './musicPresenter';
import { findPublishedCollectionByRef } from './musicSlugs';
import { pipeStoredZip, storedZipByteLength } from './zipStore';

/** Сколько архивов процесс собирает разом. Второй запрос получает 429, а не очередь. */
const MAX_ALBUM_ZIPS = 1;

/** Префикс каталога в os.tmpdir, чтобы тест мог убедиться, что он исчез. */
const TEMP_PREFIX = 'tuleneva-album-';

let activeAlbumZips = 0;

/**
 * Занимает единственный слот сборки.
 * @returns false, если архив уже собирается
 */
const acquireAlbumZip = (): boolean => {
    if (activeAlbumZips >= MAX_ALBUM_ZIPS) {
        return false;
    }
    activeAlbumZips += 1;
    return true;
};

/**
 * Отпускает слот. Повторный вызов не уводит счётчик ниже нуля.
 */
const releaseAlbumZip = (): void => {
    activeAlbumZips = Math.max(0, activeAlbumZips - 1);
};

/**
 * Сбрасывает слот. Нужен тестам, если предыдущий запрос оборвался вместе с процессом проверки.
 */
export const resetAlbumZipGateForTests = (): void => {
    activeAlbumZips = 0;
};

/** Временный MP3 и имя, под которым он ляжет в ZIP. */
interface StagedTrack {
    /** Имя внутри архива. */
    name: string;
    /** Путь временного файла. */
    filePath: string;
    /** Длина MP3. */
    bytes: number;
    /** Опубликованная запись, для события download. */
    trackId: string;
}

/**
 * Номер из `2/10`. Если тега нет, берётся следующий свободный.
 * @param trackNumber Строка TRCK или null
 * @param fallback Порядковый номер с 1
 * @returns Число больше нуля
 */
const trackIndex = (trackNumber: string | null, fallback: number): number => {
    const index = Number(trackNumber?.split('/')[0]);
    return Number.isInteger(index) && index > 0 ? index : fallback;
};

/**
 * Имя внутри ZIP. Повтор того же имени получает суффикс, чтобы два файла не слиплись.
 * @param used Уже занятые имена
 * @param index Номер дорожки
 * @param title Название записи
 * @returns Уникальное имя
 */
const claimEntryName = (used: Set<string>, index: number, title: string): string => {
    let name = albumTrackZipName(index, title);
    if (!used.has(name)) {
        used.add(name);
        return name;
    }
    const stem = name.slice(0, -'.mp3'.length);
    let copy = 2;
    while (used.has(`${stem} (${copy}).mp3`)) {
        copy += 1;
    }
    name = `${stem} (${copy}).mp3`;
    used.add(name);
    return name;
};

/**
 * Пишет кусок в ответ и ждёт, пока он уйдёт из буфера.
 * @param res Ответ
 * @param chunk Байты
 * @param isAborted Клиент отключился
 */
const writeResponse = (
    res: Response,
    chunk: Buffer,
    isAborted: () => boolean,
): Promise<void> => new Promise((resolve, reject) => {
    if (isAborted() || res.destroyed) {
        reject(new Error('ALBUM_ZIP_ABORTED'));
        return;
    }
    res.write(chunk, (err) => {
        if (err || isAborted()) {
            reject(err ?? new Error('ALBUM_ZIP_ABORTED'));
            return;
        }
        resolve();
    });
});

/**
 * Закрывает ответ и ждёт finish.
 * @param res Ответ, в который уже записано тело
 */
const finishResponse = (res: Response): Promise<void> => new Promise((resolve, reject) => {
    const onError = (err: Error) => {
        res.off('finish', onFinish);
        reject(err);
    };
    const onFinish = () => {
        res.off('error', onError);
        resolve();
    };
    res.once('error', onError);
    res.once('finish', onFinish);
    res.end();
});

/**
 * Обрыв клиента: соединение закрылось раньше, чем ответ дописан.
 * @param err Ошибка потока
 * @returns true для нашего маркера обрыва
 */
const isAbortError = (err: unknown): boolean => (
    err instanceof Error && err.message === 'ALBUM_ZIP_ABORTED'
);

/**
 * @route GET /api/music/collections/:id/download
 * @description ZIP опубликованного альбома. Черновик, плейлист и неизвестный id — 404.
 * В архиве только опубликованные записи с файлом, в порядке альбома.
 * У каждой те же ID3, что у `GET /api/music/tracks/:id/download` без `?from=`:
 * название, исполнитель, альбом, номер среди опубликованных и обложка (своя, иначе альбома).
 * Когда все MP3 собраны, на каждую запись пишется `download` — в тот же момент, что у одного файла, до отдачи тела.
 * Обрыв до этого и ошибка сборки событие не пишут. Сбой записи события архив не отменяет.
 * @param req Запрос. Query архива не читается
 * @param res Ответ
 * @param storage Хранилище или null
 * @param ref ObjectId или slug альбома
 */
export const sendAlbumDownload = async (
    req: Request,
    res: Response,
    storage: ObjectStorage | null,
    ref: string,
): Promise<void> => {
    const album = await findPublishedCollectionByRef(ref, 'album');
    if (!album) {
        res.status(404).json({ message: 'Альбом не найден.' });
        return;
    }
    const published = await loadOrderedTracks(album.trackIds, true);
    if (published.length === 0) {
        res.status(404).json({ message: 'В альбоме нет записей для скачивания.' });
        return;
    }
    if (!storage) {
        res.status(503).json({
            message: 'Хранилище файлов не настроено. Задайте OBJECT_STORAGE_DRIVER и параметры бакета.',
        });
        return;
    }
    if (!acquireAlbumZip()) {
        res.status(429).json({ message: 'Архив уже собирается. Подождите немного.' });
        return;
    }

    let dir: string | null = null;
    let aborted = false;
    const isAborted = () => aborted || res.destroyed;

    /**
     * Удаляет каталог сборки до конца ответа.
     * `res.json()` завершает HTTP раньше, чем `finally` дождётся `fs.rm`,
     * и проверка временных файлов видит каталог, который уже удаляется.
     * Неуспех оставляет путь: `finally` повторит удаление и запишет ошибку, статус не меняется.
     */
    const discardWorkDir = async (): Promise<void> => {
        if (!dir) {
            return;
        }
        try {
            await fs.rm(dir, { recursive: true, force: true });
            dir = null;
        } catch {
            // Повтор и лог — в finally. Ответ клиенту остаётся тем, который уже выбран.
        }
    };

    const onClose = () => {
        // `close` у успешного ответа может прийти в том же тике, что и `finish`,
        // ещё до `writableFinished`. Микрозадача отличает обрыв от нормального конца.
        queueMicrotask(() => {
            if (!res.writableFinished) {
                aborted = true;
            }
        });
    };
    res.on('close', onClose);

    try {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), TEMP_PREFIX));
        const usedNames = new Set<string>();
        const files: StagedTrack[] = [];
        for (const track of published) {
            if (isAborted()) {
                return;
            }
            const prepared = await tagTrack(storage, track, album);
            if (isAborted()) {
                return;
            }
            if (!prepared) {
                continue;
            }
            const name = claimEntryName(
                usedNames,
                trackIndex(prepared.trackNumber, files.length + 1),
                track.title,
            );
            const filePath = path.join(dir, `${files.length}.mp3`);
            await fs.writeFile(filePath, prepared.body);
            files.push({
                name,
                filePath,
                bytes: prepared.body.length,
                trackId: String(track._id),
            });
        }
        if (files.length === 0) {
            if (!isAborted() && !res.headersSent) {
                await discardWorkDir();
                res.status(404).json({ message: 'В альбоме нет записей для скачивания.' });
            }
            return;
        }
        if (isAborted()) {
            return;
        }

        const userId = req.dbUser?._id ?? null;
        await Promise.all(files.map((file) => recordTrackDownload(file.trackId, userId)));
        if (isAborted()) {
            return;
        }

        const total = storedZipByteLength(files.map((file) => ({ name: file.name, bytes: file.bytes })));
        res.status(200);
        res.set('Content-Type', 'application/zip');
        res.set('Content-Length', String(total));
        res.set('Content-Disposition', contentDispositionArchive(album.title));
        res.set('Cache-Control', 'private, no-store');
        res.set('X-Content-Type-Options', 'nosniff');

        const written = await pipeStoredZip(
            files.map((file) => ({ name: file.name, sourcePath: file.filePath })),
            (chunk) => writeResponse(res, chunk, isAborted),
            isAborted,
        );
        if (written !== total) {
            throw new Error('Длина ZIP не сошлась с Content-Length.');
        }
        if (dir) {
            await fs.rm(dir, { recursive: true, force: true });
            dir = null;
        }
        await finishResponse(res);
    } catch (err) {
        if (isAbortError(err) || isAborted()) {
            if (!res.headersSent && !res.destroyed && !res.writableEnded) {
                return;
            }
            if (!res.writableEnded) {
                res.destroy();
            }
            return;
        }
        console.error('Album download failed:', err);
        if (!res.headersSent) {
            await discardWorkDir();
            res.status(500).json({ message: 'Не удалось собрать архив.' });
        } else if (!res.writableEnded) {
            res.destroy();
        }
    } finally {
        res.off('close', onClose);
        if (dir) {
            await fs.rm(dir, { recursive: true, force: true }).catch((cleanupErr: unknown) => {
                console.error('Album zip cleanup failed:', cleanupErr);
            });
        }
        releaseAlbumZip();
    }
};

/**
 * Теги одной дорожки альбома. `?from=` не подмешивается: обложка своя или этого альбома.
 * @param storage Хранилище
 * @param track Опубликованная запись
 * @param album Опубликованный альбом
 * @returns MP3 или null, если файла нет
 */
const tagTrack = (
    storage: ObjectStorage,
    track: MusicTrackDocument,
    album: MusicCollectionDocument,
) => prepareTrackDownload(storage, track, {
    role: null,
    fromId: '',
    lookupAlbum: false,
    album,
});
