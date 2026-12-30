/**
 * @file Контекст общего плеера публичной /music. Вне провайдера значение пустое:
 * админка держит свой локальный TrackPlayer.
 */
import { createContext } from 'react';
import type { MusicQueueItem } from '@/music/musicQueue.ts';

/** Как ставить очередь: сразу играть или только подготовить файл. */
export interface MusicQueueOptions {
    /** Конец файла включает следующую запись очереди. */
    autoAdvance?: boolean;
}

/**
 * Состояние и команды общего плеера.
 */
export interface IMusicPlayerContext {
    /** Текущая запись или null, пока ничего не ставили. */
    current: MusicQueueItem | null;
    /** Очередь, по которой идут previous, next и автопереход. */
    queue: MusicQueueItem[];
    /** Индекс текущей записи. −1, если очереди нет. */
    index: number;
    /** Идёт ли звук. */
    playing: boolean;
    /** Позиция, секунды. */
    currentTime: number;
    /** Длительность, секунды. */
    duration: number;
    /** Громкость 0…1. */
    volume: number;
    /** Звук выключен кнопкой. */
    muted: boolean;
    /** Файл не открылся. */
    mediaError: boolean;
    /** Уже был жест play: мини-полоса остаётся и на паузе. */
    hasStarted: boolean;
    /** Конец сам включает следующую. */
    autoAdvance: boolean;
    /** Есть предыдущая в очереди. */
    hasPrevious: boolean;
    /** Есть следующая в очереди. */
    hasNext: boolean;
    /**
     * Растёт на previous, next и автопереходе.
     * Страница записи по нему открывает новую текущую, чужой заход не перехватывает.
     */
    followGeneration: number;
    /** Ставит очередь и запускает запись с startIndex. */
    playQueue: (tracks: MusicQueueItem[], startIndex: number, options?: MusicQueueOptions) => void;
    /**
     * Ставит очередь и файл без старта. Явный выбор строки: можно сменить текущую на паузе.
     */
    loadQueue: (tracks: MusicQueueItem[], startIndex: number, options?: MusicQueueOptions) => void;
    /**
     * Готовит очередь без старта. Идущий звук другой записи не сбрасывает:
     * иначе переход на соседнюю страницу оборвал бы прослушивание.
     */
    prepareQueue: (tracks: MusicQueueItem[], startIndex: number, options?: MusicQueueOptions) => void;
    /** Продолжает текущую запись. */
    play: () => void;
    /** Пауза без сброса позиции. */
    pause: () => void;
    /** Пауза или продолжение текущей. */
    toggle: () => void;
    /** Предыдущая в очереди. */
    previous: () => void;
    /** Следующая в очереди. */
    next: () => void;
    /** Ставит позицию в секундах. */
    seek: (time: number) => void;
    /** Громкость 0…1. Ноль глушит. */
    setVolume: (value: number) => void;
    /** Кнопка звука. */
    toggleMute: () => void;
    /** Стоп и очистка: уход с /music. */
    stop: () => void;
}

export const MusicPlayerContext = createContext<IMusicPlayerContext | null>(null);
