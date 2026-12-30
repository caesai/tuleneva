/**
 * @file Оболочка публичной /music: общий плеер живёт выше каталога, альбома и записи.
 * Уход с /music снимает оболочку и останавливает звук. Мини-полоса только на этих маршрутах.
 */
import React, { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { MiniPlayer } from '@/components/MiniPlayer/MiniPlayer.tsx';
import { MusicPlayerProvider } from '@/contexts/MusicPlayerContext.tsx';
import { useMusicPlayer } from '@/hooks/useMusicPlayer.ts';

/**
 * Останавливает звук при размонтировании оболочки.
 * @returns Пустой узел
 */
const MusicPlaybackGuard: React.FC = () => {
    const { stop } = useMusicPlayer();
    useEffect(() => () => {
        stop();
    }, [stop]);
    return null;
};

/**
 * Провайдер, дочерние страницы и мини-полоса.
 * @returns Оболочка маршрутов /music
 */
export const MusicLayout: React.FC = () => (
    <MusicPlayerProvider>
        <MusicPlaybackGuard />
        <Outlet />
        <MiniPlayer />
    </MusicPlayerProvider>
);
