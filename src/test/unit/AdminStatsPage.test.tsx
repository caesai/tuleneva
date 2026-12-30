/**
 * @file /admin/stats: период, месяц Москвы, итоги, пустое состояние и повтор после ошибки.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AdminStatsPage } from '@/pages/AdminStatsPage/AdminStatsPage.tsx';
import { fetchMusicStats } from '@/api/music.api.ts';
import type { IMusicStats, TMusicStatsPeriod } from '@/types/music.types.ts';
import { bookingMonthKey, formatBookingMonthTitle, shiftBookingMonth } from '../../../shared/bookingStats.ts';

class ResizeObserverStub {
    observe() {}

    unobserve() {}

    disconnect() {}
}

if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
}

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

vi.mock('@/api/music.api.ts', () => ({
    fetchMusicStats: vi.fn(),
}));

const bucket = (
    label: string,
    plays: number,
    completes = 0,
    downloads = 0,
    shares = 0,
) => ({
    bucket: label,
    label,
    plays,
    completes,
    downloads,
    shares,
});

/**
 * Ответ сводки для подмены fetch.
 * @param period Период
 * @param month Месяц, если период — месяц
 * @param summary Итоги
 * @returns Тело, которое рисует страница
 */
const statsBody = (
    period: TMusicStatsPeriod,
    month?: string,
    summary: IMusicStats['summary'] = { plays: 4, completes: 2, downloads: 1, shares: 1 },
): IMusicStats => ({
    period: {
        kind: period,
        ...(month ? { month } : {}),
        from: period === 'all' ? null : '2026-12-10T21:00:00.000Z',
        to: '2026-12-17T21:00:00.000Z',
        granularity: period === 'all' ? 'month' : 'day',
    },
    summary,
    timeline: period === 'all'
        ? []
        : [bucket('16 дек', 0), bucket('17 дек', summary.plays, summary.completes, summary.downloads, summary.shares)],
    sources: summary.plays > 0
        ? [{ source: '', count: 2 }, { source: 'share', count: 2 }]
        : [],
    tracks: summary.plays > 0
        ? [{
            trackId: 't1',
            title: 'Ночь',
            credits: 'Север',
            albumTitle: 'Тишина',
            published: true,
            plays: summary.plays,
            completes: summary.completes,
            downloads: summary.downloads,
            shares: summary.shares,
        }]
        : [],
});

describe('AdminStatsPage', () => {
    beforeEach(() => {
        auth.isAdmin = true;
        auth.isLoading = false;
        vi.mocked(fetchMusicStats).mockReset();
        vi.mocked(fetchMusicStats).mockImplementation(async (query) => (
            statsBody(query?.period ?? '7d', query?.month)
        ));
    });

    it('участнику не открывает сводку', () => {
        auth.isAdmin = false;
        render(
            <MemoryRouter>
                <AdminStatsPage />
            </MemoryRouter>,
        );
        expect(screen.getByText(/только администратор/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'К разделам' })).toHaveAttribute('href', '/admin');
        expect(fetchMusicStats).not.toHaveBeenCalled();
    });

    it('показывает итоги и переключает период', async () => {
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminStatsPage />
            </MemoryRouter>,
        );
        expect(await screen.findByText('50% от прослушиваний')).toBeInTheDocument();
        expect(screen.getByRole('article', { name: 'Прослушивания' })).toHaveTextContent('4');
        expect(screen.getByRole('article', { name: 'Скачивания' })).toHaveTextContent('1');
        expect(screen.getByRole('article', { name: 'Поделились' })).toHaveTextContent('1');
        expect(screen.getByRole('heading', { name: 'Музыка' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'К разделам' })).toHaveAttribute('href', '/admin');
        expect(fetchMusicStats).toHaveBeenCalledWith({ period: '7d' });
        expect(screen.getByRole('row', { name: /Ночь/ })).toHaveTextContent('4');

        await user.click(screen.getByRole('tab', { name: '30 дней' }));
        await waitFor(() => {
            expect(fetchMusicStats).toHaveBeenCalledWith({ period: '30d' });
        });
        expect(screen.getByRole('tab', { name: '30 дней' })).toHaveAttribute('aria-selected', 'true');

        await user.click(screen.getByRole('tab', { name: 'Всё время' }));
        expect(await screen.findByText('Событий пока нет.')).toBeInTheDocument();
        expect(fetchMusicStats).toHaveBeenCalledWith({ period: 'all' });
    });

    it('при смене периода оставляет уже показанные цифры', async () => {
        const user = userEvent.setup();
        let finish: (value: IMusicStats) => void = () => {};
        vi.mocked(fetchMusicStats)
            .mockImplementationOnce(async () => statsBody('7d'))
            .mockImplementationOnce(() => new Promise<IMusicStats>((resolve) => {
                finish = resolve;
            }));
        render(
            <MemoryRouter>
                <AdminStatsPage />
            </MemoryRouter>,
        );
        expect(await screen.findByRole('article', { name: 'Прослушивания' })).toHaveTextContent('4');
        await user.click(screen.getByRole('tab', { name: '30 дней' }));
        expect(screen.getByRole('article', { name: 'Прослушивания' })).toHaveTextContent('4');
        expect(screen.queryByLabelText('Загрузка статистики')).not.toBeInTheDocument();
        finish(statsBody('30d', undefined, { plays: 9, completes: 3, downloads: 2, shares: 1 }));
        expect(await screen.findByRole('article', { name: 'Прослушивания' })).toHaveTextContent('9');
    });

    it('листает месяцы и не пускает вперёд дальше текущего', async () => {
        const user = userEvent.setup();
        const current = bookingMonthKey();
        const previous = shiftBookingMonth(current, -1);
        render(
            <MemoryRouter>
                <AdminStatsPage />
            </MemoryRouter>,
        );
        await screen.findByText('50% от прослушиваний');
        await user.click(screen.getByRole('tab', { name: 'Месяц' }));
        expect(await screen.findByRole('heading', { name: formatBookingMonthTitle(current) })).toBeInTheDocument();
        await waitFor(() => {
            expect(fetchMusicStats).toHaveBeenCalledWith({ period: 'month', month: current });
        });
        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'Предыдущий месяц' })).toBeEnabled();
            expect(screen.getByRole('button', { name: 'Следующий месяц' })).toBeDisabled();
        });
        expect(previous).toBeTruthy();
        await user.click(screen.getByRole('button', { name: 'Предыдущий месяц' }));
        expect(await screen.findByRole('heading', { name: formatBookingMonthTitle(previous!) })).toBeInTheDocument();
        await waitFor(() => {
            expect(fetchMusicStats).toHaveBeenCalledWith({ period: 'month', month: previous });
        });
        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'Следующий месяц' })).toBeEnabled();
        });
        await user.click(screen.getByRole('button', { name: 'Следующий месяц' }));
        expect(await screen.findByRole('heading', { name: formatBookingMonthTitle(current) })).toBeInTheDocument();
        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'Следующий месяц' })).toBeDisabled();
        });
    });

    it('при нулях не рисует пустые оси записей и источников', async () => {
        vi.mocked(fetchMusicStats).mockResolvedValue(statsBody('7d', undefined, {
            plays: 0,
            completes: 0,
            downloads: 0,
            shares: 0,
        }));
        render(
            <MemoryRouter>
                <AdminStatsPage />
            </MemoryRouter>,
        );
        expect(await screen.findByText('За этот период записей нет.')).toBeInTheDocument();
        expect(screen.getByText('За этот период прослушиваний нет.')).toBeInTheDocument();
        expect(screen.queryByText(/% от прослушиваний/)).not.toBeInTheDocument();
        expect(screen.getByRole('article', { name: 'Дослушивания' })).toHaveTextContent('0');
        expect(screen.queryByRole('row', { name: /Ночь/ })).not.toBeInTheDocument();
    });

    it('после ошибки даёт повторить загрузку', async () => {
        vi.mocked(fetchMusicStats)
            .mockRejectedValueOnce(new Error('Не удалось загрузить статистику.'))
            .mockImplementation(async (query) => statsBody(query?.period ?? '7d', query?.month));
        const user = userEvent.setup();
        render(
            <MemoryRouter>
                <AdminStatsPage />
            </MemoryRouter>,
        );
        expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить статистику.');
        await user.click(screen.getByRole('button', { name: 'Повторить' }));
        expect(await screen.findByText('50% от прослушиваний')).toBeInTheDocument();
    });
});
