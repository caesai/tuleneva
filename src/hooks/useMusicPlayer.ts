/**
 * @file Доступ к общему плееру /music. Страницы админки этот хук не вызывают.
 */
import { useContext } from 'react';
import {
    MusicPlayerContext,
    type IMusicPlayerContext,
} from '@/contexts/MusicPlayerContextDefinition.ts';

/**
 * Общий плеер. Вне провайдера — ошибка: публичные страницы всегда внутри оболочки /music.
 * @returns Контекст плеера
 */
export const useMusicPlayer = (): IMusicPlayerContext => {
    const context = useContext(MusicPlayerContext);
    if (!context) {
        throw new Error('useMusicPlayer must be used within a MusicPlayerProvider');
    }
    return context;
};

/**
 * Общий плеер или null. TrackPlayer так отличает админку от публичной /music.
 * @returns Контекст или null
 */
export const useOptionalMusicPlayer = (): IMusicPlayerContext | null => (
    useContext(MusicPlayerContext)
);
