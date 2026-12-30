/**
 * @file Каталог — сетка обложек. Плеер на подборке идёт по её порядку и сам не стартует.
 */
import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { MiniPlayer } from '@/components/MiniPlayer/MiniPlayer.tsx';
import { MusicPlayerProvider } from '@/contexts/MusicPlayerContext.tsx';
import { usePageMeta } from '@/hooks/usePageMeta.ts';
import headerCss from '@/components/AppHeader/AppHeader.module.css';
import css from '@/pages/MusicPage/MusicPage.module.css';
import { MusicCollectionPage } from '@/pages/MusicPage/MusicCollectionPage.tsx';
import { MusicPage } from '@/pages/MusicPage/MusicPage.tsx';
import { fetchCollection, fetchMusicCatalog, fetchPublishedTrack } from '@/api/music.api.ts';

vi.mock('@/hooks/usePageMeta.ts', () => ({
    usePageMeta: vi.fn(),
}));

vi.mock('@/api/music.api.ts', async () => {
    const actual = await vi.importActual<typeof import('@/api/music.api.ts')>('@/api/music.api.ts');
    return {
        ...actual,
        fetchMusicCatalog: vi.fn(),
        fetchPublishedTrack: vi.fn(),
        fetchCollection: vi.fn(),
    };
});

/** `querySelector` ломается на `&` в адресе кадра. */
const imageSrcs = (): Array<string | null> => (
    [...document.querySelectorAll('img')].map((img) => img.getAttribute('src'))
);

/** Текущий путь SPA, чтобы проверить подмену id на slug. */
const PathProbe = () => {
    const { pathname } = useLocation();
    return <div data-testid="music-path">{pathname}</div>;
};

const renderMusic = (
    entry: string | { pathname: string; search?: string; state?: unknown } = '/music',
    options?: { strict?: boolean },
) => {
    const tree = (
        <MemoryRouter initialEntries={[entry]}>
            <MusicPlayerProvider>
                <PathProbe />
                <Routes>
                    <Route element={<MusicPage />}>
                        <Route path="/music" />
                        <Route path="/music/track/:trackId" />
                        <Route path="/music/:trackId" />
                    </Route>
                    <Route path="/music/album/:id" element={<MusicCollectionPage />} />
                    <Route path="/music/playlist/:id" element={<MusicCollectionPage />} />
                </Routes>
                <MiniPlayer />
            </MusicPlayerProvider>
        </MemoryRouter>
    );
    return render(options?.strict ? <StrictMode>{tree}</StrictMode> : tree);
};

/**
 * Промис, который тест завершает после отрисовки.
 * Так setTrack успевает перезапустить эффект до ответа альбома.
 */
const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { promise, resolve };
};

const track = (
    id: string,
    title: string,
    extra: { albumId?: string | null; description?: string | null; slug?: string } = {},
) => ({
    id,
    slug: extra.slug ?? id,
    title,
    credits: 'Студия',
    description: extra.description ?? null,
    hasCover: false,
    publishedAt: '2026-11-01T00:00:00.000Z',
    albumId: extra.albumId ?? null,
});

describe('MusicPage', () => {
    const play = vi.fn().mockResolvedValue(undefined);

    beforeEach(() => {
        play.mockClear();
        vi.mocked(usePageMeta).mockClear();
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 1 });
        vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockImplementation(play);
        vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
        vi.spyOn(window.HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    });

    it('показывает пустой каталог без прежнего вступления', async () => {
        vi.mocked(fetchMusicCatalog).mockResolvedValue({ collections: [], singles: [] });
        renderMusic();
        expect(await screen.findByText(/Пока здесь тихо/)).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Музыка' }).closest('header')).toHaveClass(headerCss.barHold);
        expect(screen.queryByText(/Слушать можно без входа/)).not.toBeInTheDocument();
        expect(play).not.toHaveBeenCalled();
        expect(screen.queryByRole('link', { name: 'Расписание' })).not.toBeInTheDocument();
    });

    it('даёт повторить загрузку после ошибки', async () => {
        vi.mocked(fetchMusicCatalog)
            .mockRejectedValueOnce(new Error('Сеть недоступна'))
            .mockResolvedValueOnce({ collections: [], singles: [] });
        const user = userEvent.setup();
        renderMusic();
        expect(await screen.findByRole('alert')).toHaveTextContent('Сеть недоступна');
        await user.click(screen.getByRole('button', { name: 'Повторить' }));
        expect(await screen.findByText(/Пока здесь тихо/)).toBeInTheDocument();
    });

    it('показывает обложки альбомов и синглы без подборки', async () => {
        vi.mocked(fetchMusicCatalog).mockResolvedValue({
            collections: [
                {
                    id: 'alb',
                    slug: 'sever',
                    type: 'album',
                    title: 'Север',
                    description: null,
                    hasCover: false,
                    trackCount: 2,
                    publishedAt: '2026-11-01T00:00:00.000Z',
                },
            ],
            singles: [track('solo', 'Одна', { slug: 'odna' })],
        });
        renderMusic();
        const album = await screen.findByRole('link', { name: /Север/ });
        expect(album).toHaveAttribute('href', '/music/album/sever');
        expect(album).toHaveTextContent('Альбом');
        expect(album).toHaveTextContent('2 записи');
        expect(screen.getByRole('heading', { name: 'Синглы' })).toBeInTheDocument();
        expect(screen.getAllByRole('heading', { name: 'Музыка' })).toHaveLength(1);
        expect(screen.queryByText('Тюленева 25')).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'На главную' })).toHaveAttribute('href', '/');
        expect(screen.getByRole('link', { name: 'Ссылка на «Одна»' })).toHaveAttribute('href', '/music/track/odna');
        const download = screen.getByRole('link', { name: 'Скачать «Одна»' });
        expect(download).toHaveAttribute('download', 'Одна.mp3');
        expect(download.getAttribute('href')).toContain('/api/music/tracks/solo/download?');
        expect(download.getAttribute('href')).not.toContain('from=');
        expect(screen.queryByText('Студия')).not.toBeInTheDocument();
        expect(play).not.toHaveBeenCalled();
    });

    it('открывает старую ссылку на запись и не играет сам', async () => {
        vi.mocked(fetchPublishedTrack).mockResolvedValue(track('a', 'Ночь', {
            description: 'Тихий дубль',
            slug: 'noch',
        }));
        const user = userEvent.setup();
        renderMusic('/music/a');
        const download = await screen.findByRole('link', { name: 'Скачать «Ночь»' });
        expect(download).toHaveAttribute('download', 'Ночь.mp3');
        expect(download.getAttribute('href')).toContain('/api/music/tracks/a/download?');
        expect(screen.getByRole('button', { name: 'Слушать: Ночь' })).toBeInTheDocument();
        expect(play).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Слушать: Ночь' }));
        expect(play).toHaveBeenCalled();
        expect(document.querySelector('audio')?.getAttribute('src')).toContain('/api/music/tracks/a/audio');
        expect(vi.mocked(usePageMeta)).toHaveBeenCalledWith(expect.objectContaining({
            title: 'Ночь — Тюленева 25',
            canonicalPath: '/music/track/noch',
            ogType: 'music.song',
        }));
    });

    it('на альбоме переключает previous и next по порядку подборки', async () => {
        vi.mocked(fetchCollection).mockResolvedValue({
            id: 'alb',
            type: 'album',
            title: 'Север',
            description: 'Холод',
            hasCover: true,
            trackCount: 2,
            publishedAt: '2026-11-01T00:00:00.000Z',
            tracks: [track('a', 'Ночь'), track('b', 'День')],
        });
        const user = userEvent.setup();
        renderMusic('/music/album/alb');
        expect(await screen.findByRole('heading', { name: 'Север' })).toBeInTheDocument();
        const nightDownload = screen.getByRole('link', { name: 'Скачать «Ночь»' });
        expect(nightDownload).toHaveAttribute('download', 'Ночь.mp3');
        expect(nightDownload.getAttribute('href')).toContain('/api/music/tracks/a/download?');
        expect(nightDownload.getAttribute('href')).toContain('from=alb');
        expect(screen.getByRole('link', { name: 'Скачать «День»' }).getAttribute('href')).toContain('from=alb');
        expect(screen.getByRole('heading', { name: 'Музыка' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Вся музыка' })).toHaveAttribute('href', '/music');
        expect(screen.getByRole('button', { name: 'Поделиться' })).toBeInTheDocument();
        expect(screen.queryByText('Студия')).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Музыка' }).closest('header')).toHaveClass(headerCss.barHold);
        expect(imageSrcs().filter((src) => src === '/api/music/collections/alb/display?v=0&w=960')).toHaveLength(1);
        expect(document.querySelectorAll('img[src="/api/music/collections/alb/thumb?v=0"]')).toHaveLength(2);
        expect(document.querySelector('img[src="/api/music/collections/alb/cover?v=0"]')).toBeNull();
        expect(screen.getByText('Альбом')).toBeInTheDocument();
        expect(play).not.toHaveBeenCalled();
        expect(screen.getByRole('img', { name: 'Обложка «Север»' })).toHaveAttribute(
            'src',
            '/api/music/collections/alb/display?v=0&w=960',
        );

        await user.click(screen.getByRole('button', { name: 'Слушать: Ночь' }));
        const audio = document.querySelector('audio');
        expect(audio?.getAttribute('src')).toContain('/api/music/tracks/a/audio');
        const fullPlayer = screen.getByRole('region', { name: 'Плеер' });
        expect(within(fullPlayer).getByRole('button', { name: 'Предыдущая запись' })).toBeDisabled();

        await user.click(within(fullPlayer).getByRole('button', { name: 'Следующая запись' }));
        expect(audio?.getAttribute('src')).toContain('/api/music/tracks/b/audio');
        expect(within(fullPlayer).getByRole('button', { name: 'Предыдущая запись' })).toBeEnabled();

        await user.click(within(fullPlayer).getByRole('button', { name: 'Предыдущая запись' }));
        expect(audio?.getAttribute('src')).toContain('/api/music/tracks/a/audio');
        expect(vi.mocked(usePageMeta)).toHaveBeenCalledWith(expect.objectContaining({
            title: 'Север — Тюленева 25',
            canonicalPath: '/music/album/alb',
            ogType: 'music.album',
            ogImagePath: '/api/music/collections/alb/cover?v=0',
        }));
    });

    it('герой и плеер делят один кадр, если обложка та же, и берут свой, если другая', async () => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 3 });
        const digest = 'a'.repeat(64);
        vi.mocked(fetchCollection).mockResolvedValue({
            id: 'alb',
            type: 'album',
            title: 'Север',
            description: null,
            hasCover: true,
            coverVersion: 3,
            coverDigest: digest,
            trackCount: 2,
            publishedAt: '2026-11-01T00:00:00.000Z',
            tracks: [
                {
                    ...track('a', 'Ночь'),
                    hasCover: true,
                    coverVersion: 2,
                    coverDigest: digest,
                },
                {
                    ...track('b', 'День'),
                    hasCover: true,
                    coverVersion: 4,
                    coverDigest: 'b'.repeat(64),
                },
            ],
        });
        const user = userEvent.setup();
        renderMusic('/music/album/alb');
        const hero = '/api/music/collections/alb/display?v=3&w=1200';
        expect(await screen.findByRole('img', { name: 'Обложка «Север»' })).toHaveAttribute('src', hero);
        expect(screen.getByRole('link', { name: 'Скачать «Ночь»' }).getAttribute('href')).not.toContain('from=');
        expect(screen.getByRole('link', { name: 'Скачать «День»' }).getAttribute('href')).toContain('c=4');
        expect(document.querySelectorAll('img[src="/api/music/tracks/a/thumb?v=2"]')).toHaveLength(1);
        expect(document.querySelectorAll('img[src="/api/music/tracks/b/thumb?v=4"]')).toHaveLength(1);
        expect(document.querySelector('img[src*="/cover?"]')).toBeNull();

        await user.click(screen.getByRole('button', { name: 'Слушать: Ночь' }));
        expect(screen.getByRole('img', { name: 'Обложка «Ночь»' })).toHaveAttribute('src', hero);
        expect(imageSrcs().filter((src) => src === hero)).toHaveLength(2);

        await user.click(within(screen.getByRole('region', { name: 'Плеер' })).getByRole('button', { name: 'Следующая запись' }));
        expect(screen.getByRole('img', { name: 'Обложка «День»' })).toHaveAttribute(
            'src',
            '/api/music/tracks/b/display?v=4&w=1200',
        );
        expect(vi.mocked(usePageMeta)).toHaveBeenCalledWith(expect.objectContaining({
            ogImagePath: '/api/music/collections/alb/cover?v=3',
        }));
    });

    it('на странице записи плеер берёт лёгкий кадр, скачивание не подменяет поток', async () => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
        vi.mocked(fetchPublishedTrack).mockResolvedValue({
            ...track('a', 'Ночь'),
            hasCover: true,
            coverVersion: 4,
            audioVersion: 2,
        });
        renderMusic('/music/a');
        const download = await screen.findByRole('link', { name: 'Скачать «Ночь»' });
        expect(download.getAttribute('href')).toContain('v=2');
        expect(download.getAttribute('href')).toContain('c=4');
        expect(download.getAttribute('href')).not.toContain('from=');
        expect(document.querySelector('audio')?.getAttribute('src')).toContain('/api/music/tracks/a/audio?v=2');
        expect(screen.getByRole('img', { name: 'Обложка «Ночь»' })).toHaveAttribute(
            'src',
            '/api/music/tracks/a/display?v=4&w=960',
        );
        expect(document.querySelector('img[src*="/cover?"]')).toBeNull();
        expect(vi.mocked(usePageMeta)).toHaveBeenCalledWith(expect.objectContaining({
            ogImagePath: '/api/music/tracks/a/cover?v=4',
        }));
    });

    it('даёт скачать опубликованный альбом и не показывает кнопку без записей', async () => {
        vi.mocked(fetchCollection).mockResolvedValue({
            id: 'alb',
            slug: 'sever',
            type: 'album',
            title: 'Север',
            description: null,
            hasCover: false,
            coverVersion: 3,
            trackCount: 2,
            publishedAt: '2026-11-01T00:00:00.000Z',
            tracks: [
                track('a', 'Ночь'),
                { ...track('b', 'День'), audioVersion: 2, coverVersion: 4 },
            ],
        });
        const user = userEvent.setup();
        const view = renderMusic('/music/album/sever');
        const link = await screen.findByRole('link', { name: 'Скачать альбом «Север»' });
        expect(link).toHaveClass(css.shareButton);
        expect(link).toHaveAttribute('download', 'Север.zip');
        const href = link.getAttribute('href') ?? '';
        expect(href).toContain('/api/music/collections/alb/download?');
        expect(href).toContain('c=3');
        expect(href).toContain('m=');
        expect(href).not.toContain('from=');
        await user.click(link);
        expect(link).toHaveAttribute('href', href);
        expect(screen.getByRole('button', { name: 'Поделиться' })).toBeInTheDocument();
        view.unmount();

        vi.mocked(fetchCollection).mockResolvedValue({
            id: 'empty',
            type: 'album',
            title: 'Тишина',
            description: null,
            hasCover: false,
            trackCount: 0,
            publishedAt: '2026-11-01T00:00:00.000Z',
            tracks: [],
        });
        renderMusic('/music/album/empty');
        expect(await screen.findByText(/нет опубликованных записей/)).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /Скачать альбом/ })).not.toBeInTheDocument();
    });

    it('копирует ссылку альбома, если нет системного «Поделиться»', async () => {
        vi.mocked(fetchCollection).mockResolvedValue({
            id: 'alb',
            type: 'album',
            title: 'Север',
            description: null,
            hasCover: false,
            trackCount: 1,
            publishedAt: '2026-11-01T00:00:00.000Z',
            tracks: [track('a', 'Ночь')],
        });
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: undefined,
        });
        const user = userEvent.setup();
        renderMusic('/music/album/alb');
        await user.click(await screen.findByRole('button', { name: 'Поделиться' }));
        expect(await screen.findByText('Ссылка скопирована')).toBeInTheDocument();
        expect(await navigator.clipboard.readText()).toBe('https://tuleneva25.ru/music/album/alb?from=share');
    });

    it('на странице записи копирует канонический адрес', async () => {
        vi.mocked(fetchPublishedTrack).mockResolvedValue(track('a', 'Ночь', { slug: 'noch' }));
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: undefined,
        });
        const user = userEvent.setup();
        renderMusic('/music/track/noch');
        await user.click(await screen.findByRole('button', { name: 'Поделиться' }));
        expect(await screen.findByText('Ссылка скопирована')).toBeInTheDocument();
        expect(await navigator.clipboard.readText()).toBe('https://tuleneva25.ru/music/track/noch?from=share');
    });

    it('на странице записи молчит, если человек закрыл системный лист', async () => {
        vi.mocked(fetchPublishedTrack).mockResolvedValue(track('a', 'Ночь', { slug: 'noch' }));
        const abort = new Error('aborted');
        abort.name = 'AbortError';
        const share = vi.fn().mockRejectedValue(abort);
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: share,
        });
        const user = userEvent.setup();
        renderMusic('/music/track/noch');
        await user.click(await screen.findByRole('button', { name: 'Поделиться' }));
        await waitFor(() => expect(share).toHaveBeenCalledWith({
            title: 'Ночь — Тюленева 25',
            url: 'https://tuleneva25.ru/music/track/noch?from=share',
        }));
        await act(async () => {
            await Promise.resolve();
        });
        expect(screen.queryByText('Ссылка скопирована')).not.toBeInTheDocument();
        expect(screen.queryByText('Не удалось поделиться ссылкой')).not.toBeInTheDocument();
    });

    it('на плейлисте делится адресом плейлиста через Web Share', async () => {
        vi.mocked(fetchCollection).mockResolvedValue({
            id: 'pl',
            type: 'playlist',
            title: 'Вечер',
            description: null,
            hasCover: false,
            trackCount: 1,
            publishedAt: '2026-11-01T00:00:00.000Z',
            tracks: [track('a', 'Ночь')],
        });
        const share = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: share,
        });
        const user = userEvent.setup();
        renderMusic('/music/playlist/pl');
        expect(await screen.findByText('Плейлист')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Скачать «Ночь»' }).getAttribute('href')).not.toContain('from=');
        expect(screen.queryByRole('link', { name: /Скачать альбом/ })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Поделиться' }));
        expect(share).toHaveBeenCalledWith({
            title: 'Вечер — Тюленева 25',
            url: 'https://tuleneva25.ru/music/playlist/pl?from=share',
        });
    });

    it('считает старт, дослушивание и шаринг и зовёт Метрику теми же id', async () => {
        localStorage.removeItem('tuleneva:music-dedupe');
        sessionStorage.clear();
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);
        const ym = vi.fn();
        (window as Window & { ym?: typeof ym }).ym = ym;
        vi.mocked(fetchPublishedTrack).mockResolvedValue(track('a', 'Ночь'));
        const user = userEvent.setup();
        renderMusic('/music/a?from=instagram');
        await user.click(await screen.findByRole('button', { name: 'Слушать: Ночь' }));
        document.querySelector('audio')?.dispatchEvent(new Event('play'));
        const start = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
            type: string;
            trackId: string;
            source: string;
        };
        expect(start.type).toBe('play_start');
        expect(start.trackId).toBe('a');
        expect(start.source).toBe('instagram');
        expect(ym).toHaveBeenCalledWith(98668551, 'reachGoal', 'play_start', {
            trackId: 'a',
            source: 'instagram',
        });

        document.querySelector('audio')?.dispatchEvent(new Event('play'));
        expect(fetchMock).toHaveBeenCalledTimes(1);

        const audio = document.querySelector('audio') as HTMLAudioElement;
        Object.defineProperty(audio, 'duration', { configurable: true, get: () => 100 });
        Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => 91 });
        audio.dispatchEvent(new Event('timeupdate'));
        const complete = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as { type: string };
        expect(complete.type).toBe('play_complete');
        expect(ym).toHaveBeenCalledWith(98668551, 'reachGoal', 'play_complete', {
            trackId: 'a',
            source: 'instagram',
        });

        await user.click(screen.getByRole('button', { name: 'Поделиться' }));
        const shared = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body)) as {
            type: string;
            trackId: string;
            source: string;
        };
        expect(shared.type).toBe('share');
        expect(shared.trackId).toBe('a');
        expect(shared.source).toBe('instagram');
        expect(ym).toHaveBeenCalledWith(98668551, 'reachGoal', 'share', {
            trackId: 'a',
            source: 'instagram',
        });

        delete (window as Window & { ym?: unknown }).ym;
        vi.unstubAllGlobals();
    });

    const albumOf = (type: 'album' | 'playlist' = 'album') => ({
        id: type === 'album' ? 'alb' : 'pl',
        type,
        title: type === 'album' ? 'Север' : 'Вечер',
        description: null,
        hasCover: false,
        coverVersion: 0,
        trackCount: 2,
        publishedAt: '2026-11-01T00:00:00.000Z',
        tracks: [
            track('a', 'Ночь', { albumId: 'alb' }),
            track('b', 'День', { albumId: 'alb' }),
        ],
    });

    const eventBodies = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls.map((call) => (
        JSON.parse(String(call[1]?.body)) as { type: string; trackId: string; albumId: string | null; playlistId: string | null }
    ));

    it('в альбоме конец записи включает следующую и не считает уходящую дважды', async () => {
        localStorage.removeItem('tuleneva:music-dedupe');
        sessionStorage.clear();
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);
        vi.mocked(fetchCollection).mockResolvedValue(albumOf());
        const user = userEvent.setup();
        renderMusic('/music/album/alb');
        await user.click(await screen.findByRole('button', { name: 'Слушать: Ночь' }));
        const audio = document.querySelector('audio') as HTMLAudioElement;
        audio.dispatchEvent(new Event('play'));
        await act(async () => {
            audio.dispatchEvent(new Event('ended'));
            await Promise.resolve();
        });
        expect(screen.getAllByRole('button', { name: 'Пауза: День' })).toHaveLength(3);
        expect(audio.src).toContain('/api/music/tracks/b/audio');
        audio.dispatchEvent(new Event('play'));
        const bodies = eventBodies(fetchMock);
        expect(bodies.map((body) => `${body.type}:${body.trackId}`)).toEqual([
            'play_start:a',
            'play_complete:a',
            'play_start:b',
        ]);
        expect(bodies.filter((body) => body.type === 'play_complete' && body.trackId === 'a')).toHaveLength(1);
        expect(bodies.every((body) => body.albumId === 'alb' && body.playlistId === null)).toBe(true);

        await act(async () => {
            audio.dispatchEvent(new Event('ended'));
            await Promise.resolve();
        });
        expect(screen.getAllByRole('button', { name: 'Слушать: День' })).toHaveLength(3);
        expect(audio.src).toContain('/api/music/tracks/b/audio');
        expect(eventBodies(fetchMock).map((body) => `${body.type}:${body.trackId}`)).toEqual([
            'play_start:a',
            'play_complete:a',
            'play_start:b',
            'play_complete:b',
        ]);
        vi.unstubAllGlobals();
    });

    it('по прямой ссылке на запись не включает следующую', async () => {
        localStorage.removeItem('tuleneva:music-dedupe');
        vi.mocked(fetchPublishedTrack).mockImplementation(async (id: string) => (
            track(id, id === 'b' ? 'День' : 'Ночь', { albumId: 'alb' })
        ));
        vi.mocked(fetchCollection).mockResolvedValue(albumOf());
        const fetchMock = vi.fn().mockResolvedValue({ ok: true });
        vi.stubGlobal('fetch', fetchMock);
        const user = userEvent.setup();
        renderMusic('/music/a');
        await user.click(await screen.findByRole('button', { name: 'Слушать: Ночь' }));
        await waitFor(() => {
            expect(within(screen.getByRole('region', { name: 'Плеер' })).getByRole('button', { name: 'Следующая запись' })).toBeEnabled();
        });
        const audio = document.querySelector('audio') as HTMLAudioElement;
        audio.dispatchEvent(new Event('play'));
        await act(async () => {
            audio.dispatchEvent(new Event('ended'));
            await Promise.resolve();
        });
        expect(screen.getByRole('heading', { name: 'Ночь' })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'День' })).not.toBeInTheDocument();
        expect(eventBodies(fetchMock).map((body) => body.type + body.trackId)).toEqual([
            'play_starta',
            'play_completea',
        ]);
        vi.unstubAllGlobals();
    });

    it('из каталога продолжает порядок альбома, а ?track= останавливается', async () => {
        localStorage.removeItem('tuleneva:music-dedupe');
        vi.mocked(fetchPublishedTrack).mockImplementation(async (id: string) => (
            track(id, id === 'b' ? 'День' : 'Ночь', { albumId: 'alb' })
        ));
        vi.mocked(fetchCollection).mockResolvedValue(albumOf());
        const user = userEvent.setup();
        const { unmount } = renderMusic({ pathname: '/music/a', state: { fromCatalog: true } });
        await user.click(await screen.findByRole('button', { name: 'Слушать: Ночь' }));
        await waitFor(() => {
            expect(within(screen.getByRole('region', { name: 'Плеер' })).getByRole('button', { name: 'Следующая запись' })).toBeEnabled();
        });
        const audio = document.querySelector('audio') as HTMLAudioElement;
        await act(async () => {
            audio.dispatchEvent(new Event('ended'));
            await Promise.resolve();
        });
        expect(await screen.findByRole('heading', { name: 'День' })).toBeInTheDocument();
        unmount();

        renderMusic({ pathname: '/music/a', search: '?track=a', state: { fromCatalog: true } });
        await user.click(await screen.findByRole('button', { name: 'Слушать: Ночь' }));
        await act(async () => {
            document.querySelector('audio')?.dispatchEvent(new Event('ended'));
            await Promise.resolve();
        });
        await waitFor(() => {
            expect(screen.getAllByRole('heading', { name: 'Ночь' }).length).toBeGreaterThan(0);
        });
        expect(screen.queryByRole('heading', { name: 'День' })).not.toBeInTheDocument();
    });

    const albumPage = (
        night: ReturnType<typeof track>,
        day: ReturnType<typeof track>,
    ) => ({
        id: 'alb',
        slug: 'sever',
        type: 'album' as const,
        title: 'Север',
        description: null,
        hasCover: false,
        coverVersion: 0,
        trackCount: 2,
        publishedAt: '2026-11-01T00:00:00.000Z',
        tracks: [night, day],
    });

    /**
     * Открывает запись альбома, отдаёт трек и альбом разными тиками и ждёт плеер.
     * @param entryId Кусок адреса: slug, «7000» или ObjectId
     * @param canonicalSlug Куда страница должна встать
     * @param strict Повтор эффекта как в корневом StrictMode
     */
    const openAlbumTrack = async (
        entryId: string,
        canonicalSlug: string,
        strict = false,
    ) => {
        const night = track(
            entryId === canonicalSlug ? '507f1f77bcf86cd799439011' : entryId,
            'Космос',
            { albumId: 'alb', slug: canonicalSlug },
        );
        const day = track('day-id', 'День', { albumId: 'alb', slug: 'den' });
        const album = albumPage(night, day);
        const trackGate = deferred<ReturnType<typeof track> | null>();
        const albumGate = deferred<typeof album>();
        vi.mocked(fetchPublishedTrack).mockReset();
        vi.mocked(fetchCollection).mockReset();
        vi.mocked(fetchPublishedTrack).mockImplementation(async (id: string) => {
            if (id === entryId) {
                return trackGate.promise;
            }
            if (id === 'den' || id === day.id) {
                return day;
            }
            return null;
        });
        let albumCalls = 0;
        vi.mocked(fetchCollection).mockImplementation(async () => {
            albumCalls += 1;
            return albumCalls === 1 ? albumGate.promise : album;
        });
        const view = renderMusic(`/music/track/${entryId}`, { strict });
        expect(screen.getByLabelText('Загрузка музыки')).toBeInTheDocument();

        await act(async () => {
            trackGate.resolve(night);
            await Promise.resolve();
        });
        expect(screen.queryByRole('heading', { name: 'Космос' })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Скачать «Космос»' })).toBeInTheDocument();

        await act(async () => {
            albumGate.resolve(album);
            await Promise.resolve();
        });
        expect(screen.getByRole('heading', { name: 'Космос' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Альбом «Север»' })).toHaveAttribute('href', '/music/album/sever');
        expect(screen.getByRole('button', { name: 'Слушать: Космос' })).toBeInTheDocument();
        expect(screen.queryByLabelText('Загрузка музыки')).not.toBeInTheDocument();
        expect(screen.getByTestId('music-path')).toHaveTextContent(`/music/track/${canonicalSlug}`);
        expect(vi.mocked(fetchPublishedTrack).mock.calls.every((call) => call[0] === entryId)).toBe(true);
        return view;
    };

    it('догружает запись альбома по slug и не остаётся на скелете', async () => {
        const view = await openAlbumTrack('kosmos', 'kosmos');
        expect(vi.mocked(fetchPublishedTrack)).toHaveBeenCalledTimes(1);
        view.unmount();
    });

    it('канонизирует /music/track/7000 и ObjectId в slug, не запрашивая запись снова', async () => {
        const first = await openAlbumTrack('7000', 'kosmos');
        expect(vi.mocked(fetchPublishedTrack)).toHaveBeenCalledTimes(1);
        expect(vi.mocked(fetchCollection)).toHaveBeenCalledTimes(1);
        first.unmount();

        const objectId = '507f1f77bcf86cd799439011';
        const second = await openAlbumTrack(objectId, 'kosmos');
        expect(vi.mocked(fetchPublishedTrack).mock.calls.map((call) => call[0])).toEqual([objectId]);
        const user = userEvent.setup();
        await user.click(within(screen.getByRole('region', { name: 'Плеер' })).getByRole('button', { name: 'Следующая запись' }));
        expect(await screen.findByRole('heading', { name: 'День' })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Космос' })).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Загрузка музыки')).not.toBeInTheDocument();
        expect(screen.getByTestId('music-path')).toHaveTextContent('/music/track/den');
        expect(screen.getByRole('link', { name: 'Альбом «Север»' })).toBeInTheDocument();

        vi.mocked(fetchMusicCatalog).mockResolvedValue({ collections: [], singles: [] });
        await user.click(screen.getByRole('link', { name: 'Вся музыка' }));
        expect(await screen.findByText(/Пока здесь тихо/)).toBeInTheDocument();
        expect(screen.queryByLabelText('Загрузка музыки')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Слушать: День' })).not.toBeInTheDocument();
        second.unmount();
    });

    it('в StrictMode догружает каталог и запись альбома', async () => {
        const catalogGate = deferred<{ collections: []; singles: [] }>();
        vi.mocked(fetchMusicCatalog).mockImplementation(() => catalogGate.promise);
        const catalog = renderMusic('/music', { strict: true });
        await act(async () => {
            catalogGate.resolve({ collections: [], singles: [] });
            await Promise.resolve();
        });
        expect(await screen.findByText(/Пока здесь тихо/)).toBeInTheDocument();
        expect(screen.queryByLabelText('Загрузка музыки')).not.toBeInTheDocument();
        catalog.unmount();

        const view = await openAlbumTrack('507f1f77bcf86cd799439011', 'kosmos', true);
        view.unmount();
    });

    it('повторяет загрузку записи альбома и убирает скелет', async () => {
        const night = track('7000', 'Космос', { albumId: 'alb', slug: 'kosmos' });
        const album = albumPage(night, track('day-id', 'День', { albumId: 'alb', slug: 'den' }));
        const trackGate = deferred<ReturnType<typeof track> | null>();
        vi.mocked(fetchPublishedTrack).mockReset();
        vi.mocked(fetchCollection).mockReset();
        vi.mocked(fetchPublishedTrack)
            .mockRejectedValueOnce(new Error('Сеть недоступна'))
            .mockImplementationOnce(() => trackGate.promise);
        vi.mocked(fetchCollection).mockResolvedValue(album);
        const user = userEvent.setup();
        renderMusic('/music/track/7000');
        expect(await screen.findByRole('alert')).toHaveTextContent('Сеть недоступна');
        await user.click(screen.getByRole('button', { name: 'Повторить' }));
        await act(async () => {
            trackGate.resolve(night);
            await Promise.resolve();
        });
        expect(await screen.findByRole('heading', { name: 'Космос' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Альбом «Север»' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Слушать: Космос' })).toBeInTheDocument();
        expect(screen.queryByLabelText('Загрузка музыки')).not.toBeInTheDocument();
        expect(screen.getByTestId('music-path')).toHaveTextContent('/music/track/kosmos');
    });

    it('мини-полоса держит звук при переходе с альбома в каталог', async () => {
        vi.mocked(fetchCollection).mockResolvedValue(albumOf());
        vi.mocked(fetchMusicCatalog).mockResolvedValue({ collections: [], singles: [] });
        const user = userEvent.setup();
        renderMusic('/music/album/alb');
        expect(screen.queryByRole('region', { name: 'Мини-плеер' })).not.toBeInTheDocument();
        await user.click(await screen.findByRole('button', { name: 'Слушать: Ночь' }));
        expect(await screen.findByRole('region', { name: 'Мини-плеер' })).toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Мини-плеер' })).toHaveTextContent('Ночь');
        const audio = document.querySelector('audio') as HTMLAudioElement;
        expect(audio.getAttribute('src')).toContain('/api/music/tracks/a/audio');
        await user.click(screen.getByRole('link', { name: 'Вся музыка' }));
        expect(await screen.findByText(/Пока здесь тихо/)).toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Мини-плеер' })).toBeInTheDocument();
        expect(document.querySelector('audio')?.getAttribute('src')).toContain('/api/music/tracks/a/audio');
        expect(screen.getByRole('button', { name: 'Пауза: Ночь' })).toBeInTheDocument();
    });
});
