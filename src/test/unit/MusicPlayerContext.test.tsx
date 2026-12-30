/**
 * @file Общий плеер: одна очередь, пауза без второго старта статистики, стоп очищает сессию.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MusicPlayerProvider } from '@/contexts/MusicPlayerContext.tsx';
import { useMusicPlayer } from '@/hooks/useMusicPlayer.ts';
import type { MusicQueueItem } from '@/music/musicQueue.ts';
import { recordMusicEvent } from '@/music/listenStats.ts';

vi.mock('@/music/listenStats.ts', () => ({
    recordMusicEvent: vi.fn(),
}));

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
 * Читает контекст и даёт кнопки сценария.
 * @returns Пульт
 */
const Probe = () => {
    const player = useMusicPlayer();
    return (
        <div>
            <p>{player.current?.title ?? 'тихо'}</p>
            <p>{player.playing ? 'играет' : 'пауза'}</p>
            <button
                type="button"
                onClick={() => player.playQueue([item('a', 'Ночь'), item('b', 'День')], 0, { autoAdvance: true })}
            >
                Играть
            </button>
            <button type="button" onClick={() => player.pause()}>Пауза</button>
            <button type="button" onClick={() => player.play()}>Дальше</button>
            <button type="button" onClick={() => player.next()}>Дальше по очереди</button>
            <button type="button" onClick={() => player.stop()}>Стоп</button>
        </div>
    );
};

describe('MusicPlayerProvider', () => {
    beforeEach(() => {
        vi.mocked(recordMusicEvent).mockClear();
        vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function pause(this: HTMLMediaElement) {
            this.dispatchEvent(new Event('pause'));
        });
        vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    });

    it('играет очередь, держит паузу и не пишет второй play_start той же записи', async () => {
        const user = userEvent.setup();
        render(
            <MusicPlayerProvider>
                <Probe />
            </MusicPlayerProvider>,
        );
        expect(screen.getByText('тихо')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Играть' }));
        const audio = document.querySelector('audio') as HTMLAudioElement;
        audio.dispatchEvent(new Event('play'));
        expect(screen.getByText('Ночь')).toBeInTheDocument();
        expect(screen.getByText('играет')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Пауза' }));
        expect(screen.getByText('пауза')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Дальше' }));
        audio.dispatchEvent(new Event('play'));
        expect(vi.mocked(recordMusicEvent).mock.calls.map((call) => `${call[0]}:${call[1].trackId}`)).toEqual([
            'play_start:a',
        ]);
        await user.click(screen.getByRole('button', { name: 'Дальше по очереди' }));
        audio.dispatchEvent(new Event('play'));
        expect(screen.getByText('День')).toBeInTheDocument();
        expect(audio.getAttribute('src')).toContain('/api/music/tracks/b/audio');
        await user.click(screen.getByRole('button', { name: 'Стоп' }));
        expect(screen.getByText('тихо')).toBeInTheDocument();
    });
});
