/**
 * @file Публикация музыки открыта админу и закрыта от участника.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { MiniPlayer } from '@/components/MiniPlayer/MiniPlayer.tsx';
import { MusicPlayerProvider } from '@/contexts/MusicPlayerContext.tsx';
import { AdminMusicPage } from '@/pages/AdminMusicPage/AdminMusicPage.tsx';
import { recordMusicEvent } from '@/music/listenStats.ts';
import {
    createMusicDraft,
    fetchManageCollections,
    fetchManageTracks,
    fetchTrackBlob,
    setCollectionTracks,
} from '@/api/music.api.ts';
import { prepareCoverFile } from '@/music/prepareCover.ts';
import { clearDraftCoverThumbCache } from '@/pages/AdminMusicPage/draftCoverThumb.ts';

vi.mock('@/music/listenStats.ts', () => ({
    recordMusicEvent: vi.fn(),
}));

/**
 * Админка внутри общего плеера, как на /admin/music.
 * @returns Разметка
 */
const renderAdmin = () => render(
    <MemoryRouter>
        <MusicPlayerProvider>
            <AdminMusicPage />
            <MiniPlayer />
        </MusicPlayerProvider>
    </MemoryRouter>,
);

const auth = vi.hoisted(() => ({
    isAdmin: true,
    isLoading: false,
}));

vi.mock('@/hooks/useAuth.ts', () => ({
    useAuth: () => ({
        capabilities: {
            isSuperAdmin: false,
            isAdmin: auth.isAdmin,
            isGuest: false,
            canManageBookings: true,
            canViewUserDetails: true,
        },
        isLoading: auth.isLoading,
        authStatus: auth.isLoading ? 'loading' : 'authenticated',
    }),
}));

vi.mock('@/music/prepareCover.ts', () => ({
    prepareCoverFile: vi.fn(async (file: File) => new File([file], 'cover.jpg', { type: 'image/jpeg' })),
}));

vi.mock('@/api/music.api.ts', () => ({
    fetchManageTracks: vi.fn().mockResolvedValue([]),
    fetchManageCollections: vi.fn().mockResolvedValue([]),
    createMusicDraft: vi.fn(),
    updateMusicTrack: vi.fn(),
    publishMusicTrack: vi.fn(),
    unpublishMusicTrack: vi.fn(),
    deleteMusicTrack: vi.fn(),
    createCollection: vi.fn(),
    updateCollection: vi.fn(),
    setCollectionTracks: vi.fn(),
    publishCollection: vi.fn(),
    unpublishCollection: vi.fn(),
    deleteCollection: vi.fn(),
    fetchTrackBlob: vi.fn(),
    trackAudioUrl: (id: string, version?: number) => `/api/music/tracks/${id}/audio?v=${version ?? 0}`,
    trackCoverUrl: (id: string, version?: number) => `/api/music/tracks/${id}/cover?v=${version ?? 0}`,
    trackCoverThumbUrl: (id: string, version?: number) => `/api/music/tracks/${id}/thumb?v=${version ?? 0}`,
    collectionCoverUrl: (id: string, version?: number) => `/api/music/collections/${id}/cover?v=${version ?? 0}`,
    collectionCoverThumbUrl: (id: string, version?: number) => `/api/music/collections/${id}/thumb?v=${version ?? 0}`,
}));

describe('AdminMusicPage', () => {
    beforeEach(() => {
        auth.isAdmin = true;
        auth.isLoading = false;
        clearDraftCoverThumbCache();
        vi.mocked(recordMusicEvent).mockClear();
        vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
        vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
        vi.mocked(fetchTrackBlob).mockReset();
        vi.mocked(fetchManageTracks).mockReset();
        vi.mocked(fetchManageTracks).mockResolvedValue([]);
        vi.mocked(fetchManageCollections).mockReset();
        vi.mocked(fetchManageCollections).mockResolvedValue([]);
    });

    afterEach(() => {
        clearDraftCoverThumbCache();
    });

    it('участнику не показывает форму', () => {
        auth.isAdmin = false;
        renderAdmin();
        expect(screen.getByText(/только администратор/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'К разделам' })).toHaveAttribute('href', '/admin');
        expect(screen.queryByLabelText('Файл MP3')).not.toBeInTheDocument();
    });

    it('админ сохраняет черновик отдельной кнопкой, не публикацией', async () => {
        const user = userEvent.setup();
        renderAdmin();
        await user.click(await screen.findByRole('button', { name: 'Новая запись' }));
        expect(screen.getByRole('button', { name: 'Сохранить черновик' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Опубликовать' })).not.toBeInTheDocument();
    });

    it('пустой список плейлистов открывает создание плейлиста', async () => {
        const user = userEvent.setup();
        renderAdmin();
        await user.click(await screen.findByRole('tab', { name: 'Плейлисты' }));
        expect(await screen.findByText('Пока нет плейлистов.')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Новый плейлист' }));
        expect(screen.getByRole('heading', { name: 'Новый плейлист' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Создать плейлист' })).toBeInTheDocument();
    });

    it('берёт из галереи любое фото и кладёт в форму уже сжатый JPEG', async () => {
        const user = userEvent.setup();
        renderAdmin();
        await user.click(await screen.findByRole('button', { name: 'Новая запись' }));
        const input = await screen.findByLabelText('Обложка');
        expect(input).toHaveAttribute('accept', 'image/*,.heic,.heif');
        await user.upload(input, new File(['heic'], 'IMG_0001.HEIC', { type: '' }));
        expect(await screen.findByText('cover.jpg')).toBeInTheDocument();
        expect(prepareCoverFile).toHaveBeenCalled();
    });

    it('показывает действия записи значками и спрашивает перед удалением', async () => {
        vi.mocked(fetchManageTracks).mockResolvedValueOnce([
            {
                id: 't1',
                title: 'Ночь',
                credits: 'Север',
                description: null,
                hasCover: false,
                publishedAt: null,
                status: 'draft',
            },
        ]);
        const user = userEvent.setup();
        renderAdmin();
        expect(await screen.findByRole('button', { name: 'Слушать Ночь' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Опубликовать «Ночь»' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Изменить «Ночь»' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Действия Ночь' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Удалить «Ночь»' }));
        expect(await screen.findByRole('heading', { name: 'Удалить «Ночь»?' })).toBeInTheDocument();
    });

    it('черновик качает обложку с токеном, опубликованная берёт URL с версией', async () => {
        vi.mocked(fetchTrackBlob).mockResolvedValue('blob:draft-cover');
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
        vi.mocked(fetchManageTracks).mockResolvedValueOnce([
            {
                id: 't1',
                title: 'Ночь',
                credits: 'Север',
                description: null,
                hasCover: true,
                coverVersion: 2,
                audioVersion: 1,
                publishedAt: null,
                status: 'draft',
            },
        ]);
        const draft = renderAdmin();
        await waitFor(() => {
            expect(document.querySelector('img')?.getAttribute('src')).toBe('blob:draft-cover');
        });
        expect(fetchTrackBlob).toHaveBeenCalledWith('/api/music/tracks/t1/thumb?v=2');
        draft.unmount();
        expect(revoke).not.toHaveBeenCalledWith('blob:draft-cover');

        vi.mocked(fetchTrackBlob).mockClear();
        vi.mocked(fetchManageTracks).mockResolvedValueOnce([
            {
                id: 't2',
                title: 'День',
                credits: 'Север',
                description: null,
                hasCover: true,
                coverVersion: 4,
                audioVersion: 3,
                publishedAt: '2026-11-01T00:00:00.000Z',
                status: 'published',
            },
        ]);
        renderAdmin();
        expect(await screen.findByText('День')).toBeInTheDocument();
        expect(document.querySelector('img')?.getAttribute('src')).toBe('/api/music/tracks/t2/thumb?v=4');
        expect(fetchTrackBlob).not.toHaveBeenCalled();
        revoke.mockRestore();
    });

    it('повторно не качает ту же обложку черновика и качает новую версию', async () => {
        vi.mocked(fetchTrackBlob).mockImplementation(async (path: string) => `blob:${path}`);
        const draftTrack = {
            id: 't1',
            title: 'Ночь',
            credits: 'Север',
            description: null,
            hasCover: true,
            coverVersion: 2,
            audioVersion: 1,
            publishedAt: null,
            status: 'draft' as const,
        };
        vi.mocked(fetchManageTracks).mockResolvedValue([draftTrack]);
        const user = userEvent.setup();
        const first = renderAdmin();
        await waitFor(() => {
            expect(document.querySelector('img')?.getAttribute('src')).toBe('blob:/api/music/tracks/t1/thumb?v=2');
        });
        expect(fetchTrackBlob).toHaveBeenCalledTimes(1);

        await user.click(screen.getByRole('tab', { name: 'Альбомы' }));
        expect(await screen.findByText('Пока нет альбомов.')).toBeInTheDocument();
        await user.click(screen.getByRole('tab', { name: 'Треки' }));
        await waitFor(() => {
            expect(document.querySelector('img')?.getAttribute('src')).toBe('blob:/api/music/tracks/t1/thumb?v=2');
        });
        expect(fetchTrackBlob).toHaveBeenCalledTimes(1);

        first.unmount();
        const second = renderAdmin();
        await waitFor(() => {
            expect(document.querySelector('img')?.getAttribute('src')).toBe('blob:/api/music/tracks/t1/thumb?v=2');
        });
        expect(fetchTrackBlob).toHaveBeenCalledTimes(1);

        vi.mocked(fetchManageTracks).mockResolvedValue([{ ...draftTrack, coverVersion: 3 }]);
        second.unmount();
        renderAdmin();
        await waitFor(() => {
            expect(document.querySelector('img')?.getAttribute('src')).toBe('blob:/api/music/tracks/t1/thumb?v=3');
        });
        expect(fetchTrackBlob).toHaveBeenCalledTimes(2);
        expect(fetchTrackBlob).toHaveBeenLastCalledWith('/api/music/tracks/t1/thumb?v=3');
        expect(document.querySelector('img')?.getAttribute('src')).not.toBe('blob:/api/music/tracks/t1/thumb?v=2');
    });

    it('показывает русскую ошибку, если фото не открылось', async () => {
        vi.mocked(prepareCoverFile).mockRejectedValueOnce(
            new Error('Это фото не открылось. Выберите снимок из галереи ещё раз — страница сожмёт его сама.'),
        );
        const user = userEvent.setup();
        renderAdmin();
        await user.click(await screen.findByRole('button', { name: 'Новая запись' }));
        await user.upload(
            await screen.findByLabelText('Обложка'),
            new File(['heic'], 'IMG.HEIC', { type: 'image/heic' }),
        );
        expect(await screen.findByRole('alert')).toHaveTextContent('Это фото не открылось');
    });

    it('показывает отказ сервера по обложке', async () => {
        vi.mocked(createMusicDraft).mockRejectedValueOnce(
            new Error('Обложка больше 2 МБ. Выберите фото ещё раз — страница сожмёт его, если браузер его откроет.'),
        );
        const user = userEvent.setup();
        renderAdmin();
        await user.click(await screen.findByRole('button', { name: 'Новая запись' }));
        await user.type(await screen.findByLabelText('Название'), 'Ночь');
        await user.type(screen.getByLabelText('Кто играет'), 'Север');
        await user.upload(
            screen.getByLabelText('Файл MP3'),
            new File([new Uint8Array([0x49, 0x44, 0x33])], 'night.mp3', { type: 'audio/mpeg' }),
        );
        await user.click(screen.getByRole('button', { name: 'Сохранить черновик' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('Обложка больше 2 МБ');
    });

    it('поднимает запись в альбоме кнопкой', async () => {
        vi.mocked(fetchManageCollections).mockResolvedValueOnce([
            {
                id: 'c',
                type: 'album',
                title: 'Север',
                description: null,
                hasCover: false,
                trackCount: 2,
                publishedAt: null,
                status: 'draft',
                tracks: [
                    {
                        id: 'a',
                        title: 'Ночь',
                        credits: 'Студия',
                        description: null,
                        hasCover: false,
                        publishedAt: null,
                        status: 'published',
                    },
                    {
                        id: 'b',
                        title: 'День',
                        credits: 'Студия',
                        description: null,
                        hasCover: false,
                        publishedAt: null,
                        status: 'published',
                    },
                ],
            },
        ]);
        vi.mocked(setCollectionTracks).mockResolvedValue({
            id: 'c',
            type: 'album',
            title: 'Север',
            description: null,
            hasCover: false,
            trackCount: 2,
            publishedAt: null,
        });
        const user = userEvent.setup();
        renderAdmin();
        expect(await screen.findByRole('tab', { name: 'Альбомы' })).toBeInTheDocument();
        await user.click(screen.getByRole('tab', { name: 'Альбомы' }));
        await user.click(await screen.findByRole('button', { name: 'Состав: Север' }));
        await user.click(screen.getByRole('button', { name: 'Выше: День' }));
        expect(setCollectionTracks).toHaveBeenCalledWith('c', ['b', 'a']);
    });

    it('ведёт в статистику и не пишет счётчики на карточках', async () => {
        vi.mocked(fetchManageTracks).mockResolvedValueOnce([
            {
                id: 't1',
                title: 'Ночь',
                credits: 'Север',
                description: null,
                hasCover: false,
                publishedAt: '2026-11-01T00:00:00.000Z',
                status: 'published',
                albumTitle: 'Север',
            },
        ]);
        vi.mocked(fetchManageCollections).mockResolvedValueOnce([
            {
                id: 'c',
                type: 'album',
                title: 'Север',
                description: null,
                hasCover: false,
                trackCount: 1,
                publishedAt: '2026-11-01T00:00:00.000Z',
                status: 'published',
            },
        ]);
        const user = userEvent.setup();
        renderAdmin();
        expect(await screen.findByRole('link', { name: 'Статистика' })).toHaveAttribute('href', '/admin/stats');
        expect(await screen.findByText('Ночь')).toBeInTheDocument();
        expect(screen.queryByText(/7 дней:/)).not.toBeInTheDocument();
        expect(screen.queryByText(/Всего:/)).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Сводка за 7 дней')).not.toBeInTheDocument();
        await user.click(screen.getByRole('tab', { name: 'Альбомы' }));
        expect(screen.getByText('Север')).toBeInTheDocument();
        expect(screen.queryByText(/7 дней:/)).not.toBeInTheDocument();
    });

    it('слушает запись через общий плеер и не пишет публичную статистику', async () => {
        vi.mocked(fetchManageTracks).mockResolvedValue([
            {
                id: 't1',
                title: 'Ночь',
                credits: 'Север',
                description: null,
                hasCover: false,
                audioVersion: 1,
                publishedAt: '2026-11-01T00:00:00.000Z',
                status: 'published',
            },
            {
                id: 't2',
                title: 'День',
                credits: 'Север',
                description: null,
                hasCover: false,
                audioVersion: 1,
                publishedAt: null,
                status: 'draft',
            },
        ]);
        vi.mocked(fetchTrackBlob).mockResolvedValue('blob:draft-audio');
        const user = userEvent.setup();
        renderAdmin();
        await user.click(await screen.findByRole('button', { name: 'Слушать Ночь' }));
        expect(await screen.findByRole('region', { name: 'Мини-плеер' })).toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Мини-плеер' })).toHaveTextContent('Ночь');
        expect(document.querySelectorAll('audio')).toHaveLength(1);
        expect(document.querySelector('audio')?.getAttribute('src')).toContain('/api/music/tracks/t1/audio');
        document.querySelector('audio')?.dispatchEvent(new Event('play'));
        expect(recordMusicEvent).not.toHaveBeenCalled();

        await user.click(screen.getByRole('tab', { name: 'Альбомы' }));
        expect(await screen.findByText('Пока нет альбомов.')).toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Мини-плеер' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Пауза: Ночь' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Следующая запись' }));
        expect(await screen.findByRole('button', { name: 'Пауза: День' })).toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Мини-плеер' })).toHaveTextContent('День');
        expect(fetchTrackBlob).toHaveBeenCalledWith('/api/music/tracks/t2/audio?v=1');
        expect(document.querySelector('audio')?.getAttribute('src')).toBe('blob:draft-audio');
        document.querySelector('audio')?.dispatchEvent(new Event('play'));
        expect(recordMusicEvent).not.toHaveBeenCalled();
    });
});
