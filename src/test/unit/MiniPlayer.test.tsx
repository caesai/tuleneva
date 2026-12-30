/**
 * @file Мини-полоса: появление после play, пауза, next и безопасный низ.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { MiniPlayer } from '@/components/MiniPlayer/MiniPlayer.tsx';
import { MusicPlayerProvider } from '@/contexts/MusicPlayerContext.tsx';
import { useMusicPlayer } from '@/hooks/useMusicPlayer.ts';
import type { MusicQueueItem } from '@/music/musicQueue.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const miniCss = readFileSync(path.join(root, 'components/MiniPlayer/MiniPlayer.module.css'), 'utf8');
const pageCss = readFileSync(path.join(root, 'pages/MusicPage/MusicPage.module.css'), 'utf8');

const item = (id: string, title: string): MusicQueueItem => ({
    id,
    slug: id,
    title,
    credits: 'Север',
    description: null,
    coverUrl: null,
    thumbUrl: null,
    src: `/api/music/tracks/${id}/audio?v=1`,
    listen: { trackId: id, albumId: 'alb' },
});

/**
 * Кнопки теста: поставить очередь, как это делает страница альбома.
 * @returns Панель запуска
 */
const Harness = () => {
    const player = useMusicPlayer();
    return (
        <div>
            <button
                type="button"
                onClick={() => player.playQueue([item('a', 'Ночь'), item('b', 'День')], 0, { autoAdvance: true })}
            >
                Старт очереди
            </button>
            <MiniPlayer />
        </div>
    );
};

describe('MiniPlayer', () => {
    beforeEach(() => {
        vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    });

    it('не рисуется, пока ничего не играло, и появляется после старта', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <MusicPlayerProvider>
                    <Harness />
                </MusicPlayerProvider>
            </MemoryRouter>,
        );
        expect(screen.queryByRole('region', { name: 'Мини-плеер' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Старт очереди' }));
        expect(await screen.findByRole('region', { name: 'Мини-плеер' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Пауза: Ночь' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Открыть плеер: Ночь' })).toBeInTheDocument();
        const bar = screen.getByRole('region', { name: 'Мини-плеер' });
        expect(bar).toHaveTextContent('Ночь');
        expect(bar).toHaveTextContent('Север');
    });

    it('пауза и следующая запись идут через общий плеер', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <MusicPlayerProvider>
                    <Harness />
                </MusicPlayerProvider>
            </MemoryRouter>,
        );
        await user.click(screen.getByRole('button', { name: 'Старт очереди' }));
        await user.click(await screen.findByRole('button', { name: 'Пауза: Ночь' }));
        expect(screen.getByRole('button', { name: 'Слушать: Ночь' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Слушать: Ночь' }));
        expect(screen.getByRole('button', { name: 'Пауза: Ночь' })).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Следующая запись' }));
        expect(await screen.findByRole('button', { name: 'Пауза: День' })).toBeInTheDocument();
        expect(document.querySelector('audio')?.getAttribute('src')).toContain('/api/music/tracks/b/audio');
        expect(screen.getByRole('button', { name: 'Следующая запись' })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'Предыдущая запись' }));
        expect(await screen.findByRole('button', { name: 'Пауза: Ночь' })).toBeInTheDocument();
        expect(document.querySelector('audio')?.getAttribute('src')).toContain('/api/music/tracks/a/audio');
    });

    it('перематывает ползунком и глушит звук', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <MusicPlayerProvider>
                    <Harness />
                </MusicPlayerProvider>
            </MemoryRouter>,
        );
        await user.click(screen.getByRole('button', { name: 'Старт очереди' }));
        const audio = document.querySelector('audio') as HTMLAudioElement;
        Object.defineProperty(audio, 'duration', { configurable: true, writable: true, value: 120 });
        Object.defineProperty(audio, 'currentTime', { configurable: true, writable: true, value: 0 });
        audio.dispatchEvent(new Event('loadedmetadata'));
        const seek = await screen.findByRole('slider', { name: 'Позиция воспроизведения' });
        expect(seek).toHaveAttribute('aria-valuetext', '0:00 из 2:00');
        fireEvent.change(seek, { target: { value: '15' } });
        expect(audio.currentTime).toBe(15);
        expect(seek).toHaveAttribute('aria-valuetext', '0:15 из 2:00');
        seek.focus();
        await user.keyboard('{ArrowRight}');

        await user.click(screen.getByRole('button', { name: 'Выключить звук' }));
        expect(screen.getByRole('button', { name: 'Включить звук' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('slider', { name: 'Громкость' })).toHaveAttribute('aria-valuetext', 'Без звука');
    });

    it('держит полосу над индикатором Home и нижней панелью Telegram', () => {
        expect(miniCss).toMatch(/safe-area-inset-bottom/);
        expect(miniCss).toMatch(/--tg-viewport-safe-area-inset-bottom/);
        expect(miniCss).toMatch(/--tg-viewport-content-safe-area-inset-bottom/);
        expect(miniCss).toMatch(/prefers-reduced-motion:\s*no-preference/);
        expect(pageCss).toMatch(/pageWithMini/);
        expect(pageCss).toMatch(/safe-area-inset-bottom/);
        expect(miniCss).toMatch(/position:\s*fixed/);
        expect(miniCss).toMatch(/@media \(min-width:\s*600px\)/);
        expect(miniCss).toMatch(/\.volume\s*\{[^}]*display:\s*none/s);
        expect(miniCss).toMatch(/\.meta\s*\{[^}]*flex:\s*1 1 auto/s);
        expect(miniCss).toMatch(/\.title,\s*\.credits\s*\{[^}]*display:\s*block/s);
        expect(miniCss).toMatch(/\.openInner\s*\{[^}]*display:\s*flex/s);
    });
});

describe('MiniPlayer route', () => {
    beforeEach(() => {
        vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    });

    it('остаётся после смены маршрута внутри оболочки', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter initialEntries={['/music/album/alb']}>
                <MusicPlayerProvider>
                    <Harness />
                    <Routes>
                        <Route path="/music/album/alb" element={<Link to="/music">В каталог</Link>} />
                        <Route path="/music" element={<p>Каталог</p>} />
                    </Routes>
                </MusicPlayerProvider>
            </MemoryRouter>,
        );
        await user.click(screen.getByRole('button', { name: 'Старт очереди' }));
        expect(await screen.findByRole('region', { name: 'Мини-плеер' })).toBeInTheDocument();
        await user.click(screen.getByRole('link', { name: 'В каталог' }));
        expect(await screen.findByText('Каталог')).toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Мини-плеер' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Пауза: Ночь' })).toBeInTheDocument();
    });
});
