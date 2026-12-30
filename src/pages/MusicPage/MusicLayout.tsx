/**
 * @file Оболочка общего плеера: публичная /music и библиотека /admin/music.
 * Уход с этой оболочки останавливает звук. Публичная и админская области —
 * разные экземпляры: черновик и blob не переезжают на гостевые страницы.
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
