/**
 * @file Раздел «Музыка» на /admin/stats.
 * Графики живут только здесь, чтобы чанк @mui/x-charts не попадал в /music и /app.
 */
import React, { useEffect, useState } from 'react';
import { BarChart } from '@mui/x-charts/BarChart';
import { LineChart } from '@mui/x-charts/LineChart';
import { fetchMusicStats } from '@/api/music.api.ts';
import { Bone } from '@/components/Skeleton/Bone.tsx';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion.ts';
import type { IMusicStats, TMusicStatsPeriod } from '@/types/music.types.ts';
import ui from '@/theme/ui.module.css';
import { bookingMonthKey, formatBookingMonthTitle, shiftBookingMonth } from '../../../shared/bookingStats.ts';
import css from './AdminStatsPage.module.css';

const PERIODS: { id: TMusicStatsPeriod; label: string }[] = [
    { id: '7d', label: '7 дней' },
    { id: '30d', label: '30 дней' },
    { id: 'month', label: 'Месяц' },
    { id: 'all', label: 'Всё время' },
];

const PLAYS = '#111111';
const COMPLETES = '#2f6f4e';
const DOWNLOADS = '#3d5a80';
const SHARES = '#a15c07';

const SERIES = [
    { key: 'plays' as const, label: 'Прослушивания', color: PLAYS },
    { key: 'completes' as const, label: 'Дослушивания', color: COMPLETES },
    { key: 'downloads' as const, label: 'Скачивания', color: DOWNLOADS },
    { key: 'shares' as const, label: 'Поделились', color: SHARES },
];

const TOP_TRACKS = 8;

/**
 * Целая подпись деления оси.
 * @param value Значение шкалы
 * @returns Целое число
 */
const formatTick = (value: number | null): string => {
    if (value == null || !Number.isFinite(value)) {
        return '';
    }
    return String(Math.round(value));
};

/**
 * Доля дослушиваний. Нет прослушиваний — подпись не нужна.
 * @param plays Прослушивания
 * @param completes Дослушивания
 * @returns «50% от прослушиваний» или null
 */
const completionHint = (plays: number, completes: number): string | null => {
    if (plays <= 0) {
        return null;
    }
    return `${Math.round((completes / plays) * 100)}% от прослушиваний`;
};

/**
 * Подпись источника прослушивания.
 * @param source Метка или пустая строка
 * @returns Текст для графика
 */
const sourceLabel = (source: string): string => {
    if (source === '') {
        return 'Без метки';
    }
    if (source === 'share') {
        return 'Поделились';
    }
    return source;
};

/**
 * Короткое имя для оси. Одинаковые обрезки различаются номером.
 * @param titles Названия сверху вниз
 * @returns Подписи той же длины
 */
const axisTitles = (titles: string[]): string[] => {
    const short = titles.map((title) => (title.length > 22 ? `${title.slice(0, 21)}…` : title));
    return short.map((label, index) => (
        short.filter((item) => item === label).length > 1 ? `${label} ${index + 1}` : label
    ));
};

/**
 * Плашки, пока сводка едет.
 * @returns Скелет
 */
const StatsSkeleton: React.FC = () => (
    <div className={css.skeleton} aria-hidden="true">
        <div className={css.kpis}>
            <Bone height={88} />
            <Bone height={88} />
            <Bone height={88} />
            <Bone height={88} />
        </div>
        <Bone height={220} />
        <Bone height={160} />
    </div>
);

/**
 * Цветные точки под графиком времени. Легенда MUI на узком экране не переносится.
 * @returns Список рядов
 */
const SeriesLegend: React.FC = () => (
    <ul className={css.legend}>
        {SERIES.map((series) => (
            <li key={series.key}>
                <span className={css.swatch} style={{ background: series.color }} />
                {series.label}
            </li>
        ))}
    </ul>
);

/**
 * Шкала прослушиваний, дослушиваний, скачиваний и шаринга.
 * Линии, а не стопка: дослушивание не прибавляется к прослушиванию.
 * @param props.stats Ответ за период
 * @param props.reduced Без анимации
 * @returns График или пустое состояние
 */
const ActivityChart: React.FC<{ stats: IMusicStats; reduced: boolean }> = ({ stats, reduced }) => {
    if (stats.timeline.length === 0) {
        return <p className={css.empty}>Событий пока нет.</p>;
    }
    const peak = Math.max(0, ...stats.timeline.flatMap((bucket) => SERIES.map((series) => bucket[series.key])));
    const step = stats.timeline.length > 16 ? Math.ceil(stats.timeline.length / 6) : 1;
    const aria = SERIES.map((series) => `${series.label} ${stats.summary[series.key]}`).join(', ');
    return (
        <div className={css.chartPlot} role="img" aria-label={`По времени: ${aria}`}>
            <SeriesLegend />
            <LineChart
                height={260}
                hideLegend
                skipAnimation={reduced}
                grid={{ horizontal: true }}
                xAxis={[{
                    scaleType: 'point',
                    data: stats.timeline.map((bucket) => bucket.label),
                    tickLabelInterval: (_value, index) => (
                        index % step === 0 || index === stats.timeline.length - 1
                    ),
                    tickLabelStyle: { fill: '#767676', fontSize: 11 },
                }]}
                yAxis={[{
                    min: 0,
                    ...(peak === 0 ? { max: 1 } : {}),
                    tickMinStep: 1,
                    valueFormatter: formatTick,
                    tickLabelStyle: { fill: '#767676', fontSize: 11 },
                }]}
                series={SERIES.map((series) => ({
                    data: stats.timeline.map((bucket) => bucket[series.key]),
                    label: series.label,
                    color: series.color,
                    curve: 'linear' as const,
                    showMark: stats.timeline.length <= 16,
                }))}
                margin={{ top: 16, right: 36, bottom: 32, left: 36 }}
            />
        </div>
    );
};

/**
 * Записи по прослушиваниям и скачиваниям. Ноль событий — текст, не пустые оси.
 * @param props.stats Ответ за период
 * @param props.reduced Без анимации
 * @returns График, таблица или пустое состояние
 */
const TracksBlock: React.FC<{ stats: IMusicStats; reduced: boolean }> = ({ stats, reduced }) => {
    if (stats.tracks.length === 0) {
        return <p className={css.empty}>За этот период записей нет.</p>;
    }
    const chartTracks = stats.tracks
        .filter((track) => track.plays > 0 || track.downloads > 0)
        .slice(0, TOP_TRACKS);
    const labels = axisTitles(chartTracks.map((track) => track.title));
    return (
        <>
            {chartTracks.length === 0 ? (
                <p className={css.empty}>Нет прослушиваний и скачиваний для графика.</p>
            ) : (
                <div
                    className={css.chartPlot}
                    role="img"
                    aria-label="Записи: прослушивания и скачивания"
                >
                    <ul className={css.legend}>
                        <li>
                            <span className={css.swatch} style={{ background: PLAYS }} />
                            Прослушивания
                        </li>
                        <li>
                            <span className={css.swatch} style={{ background: DOWNLOADS }} />
                            Скачивания
                        </li>
                    </ul>
                    {stats.tracks.length > chartTracks.length ? (
                        <p className={css.note}>На графике первые {chartTracks.length} по прослушиваниям.</p>
                    ) : null}
                    <BarChart
                        layout="horizontal"
                        height={Math.max(140, 28 + chartTracks.length * 36)}
                        hideLegend
                        skipAnimation={reduced}
                        yAxis={[{
                            scaleType: 'band',
                            data: labels,
                            width: 120,
                            tickLabelStyle: { fill: '#111111', fontSize: 11 },
                        }]}
                        xAxis={[{
                            min: 0,
                            tickMinStep: 1,
                            valueFormatter: formatTick,
                            tickLabelStyle: { fill: '#767676', fontSize: 11 },
                        }]}
                        series={[
                            {
                                data: chartTracks.map((track) => track.plays),
                                label: 'Прослушивания',
                                color: PLAYS,
                            },
                            {
                                data: chartTracks.map((track) => track.downloads),
                                label: 'Скачивания',
                                color: DOWNLOADS,
                            },
                        ]}
                        margin={{ top: 8, right: 16, bottom: 24, left: 8 }}
                    />
                </div>
            )}
            <div className={css.tableWrap}>
                <table className={css.table}>
                    <caption className={css.srOnly}>Записи за период</caption>
                    <thead>
                        <tr>
                            <th className={css.name} scope="col">Запись</th>
                            <th scope="col">Прослуш.</th>
                            <th scope="col">До конца</th>
                            <th scope="col">Скач.</th>
                            <th scope="col">Шаринг</th>
                        </tr>
                    </thead>
                    <tbody>
                        {stats.tracks.map((track) => {
                            const meta = [
                                track.credits,
                                track.albumTitle,
                                track.published ? null : 'черновик',
                            ].filter(Boolean).join(' · ');
                            return (
                                <tr key={track.trackId}>
                                    <th className={css.name} scope="row">
                                        <span className={css.trackTitle}>{track.title}</span>
                                        {meta ? <span className={css.trackMeta}>{meta}</span> : null}
                                    </th>
                                    <td>{track.plays}</td>
                                    <td>{track.completes}</td>
                                    <td>{track.downloads}</td>
                                    <td>{track.shares}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </>
    );
};

/**
 * Откуда пришли прослушивания. Скачивания и шаринг в этот график не входят.
 * @param props.stats Ответ за период
 * @param props.reduced Без анимации
 * @returns Столбцы или пустое состояние
 */
const SourcesChart: React.FC<{ stats: IMusicStats; reduced: boolean }> = ({ stats, reduced }) => {
    if (stats.sources.length === 0) {
        return <p className={css.empty}>За этот период прослушиваний нет.</p>;
    }
    const labels = stats.sources.map((item) => sourceLabel(item.source));
    return (
        <div className={css.chartPlot} role="img" aria-label="Источники прослушиваний">
            <BarChart
                layout="horizontal"
                height={Math.max(120, 28 + stats.sources.length * 36)}
                hideLegend
                skipAnimation={reduced}
                yAxis={[{
                    scaleType: 'band',
                    data: labels,
                    width: 120,
                    tickLabelStyle: { fill: '#111111', fontSize: 12 },
                }]}
                xAxis={[{
                    min: 0,
                    tickMinStep: 1,
                    valueFormatter: formatTick,
                    tickLabelStyle: { fill: '#767676', fontSize: 11 },
                }]}
                series={[{
                    data: stats.sources.map((item) => item.count),
                    label: 'Прослушивания',
                    color: PLAYS,
                }]}
                margin={{ top: 8, right: 16, bottom: 24, left: 8 }}
            />
        </div>
    );
};

/**
 * Музыка за выбранный период. Брони сюда не входят: у них свой экран.
 * @returns Раздел сводки
 */
export const MusicStatsSection: React.FC = () => {
    const reduced = usePrefersReducedMotion();
    const [kind, setKind] = useState<TMusicStatsPeriod>('7d');
    const [month, setMonth] = useState<string | null>(null);
    const [stats, setStats] = useState<IMusicStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        const query = kind === 'month' && month
            ? { period: kind, month }
            : { period: kind };

        /**
         * Один повтор, если сессия ещё не успела приложить токен.
         */
        const read = async () => {
            try {
                return await fetchMusicStats(query);
            } catch (err) {
                const status = (err as { status?: number }).status;
                if (status === 401 || status === 403) {
                    return fetchMusicStats(query);
                }
                throw err;
            }
        };

        setLoading(true);
        setError(null);
        void read().then((next) => {
            if (!cancelled) {
                setStats(next);
            }
        }).catch((err: unknown) => {
            if (!cancelled) {
                setStats(null);
                setError(err instanceof Error ? err.message : 'Не удалось загрузить статистику.');
            }
        }).finally(() => {
            if (!cancelled) {
                setLoading(false);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [attempt, kind, month]);

    const choose = (next: TMusicStatsPeriod) => {
        if (next === 'month') {
            setMonth((current) => current ?? bookingMonthKey());
        }
        setKind(next);
    };

    const viewedMonth = kind === 'month' ? (month ?? stats?.period.month ?? '') : '';
    const currentMonth = bookingMonthKey();
    const previousMonth = viewedMonth ? shiftBookingMonth(viewedMonth, -1) : null;
    const followingMonth = viewedMonth ? shiftBookingMonth(viewedMonth, 1) : null;
    const canGoNext = Boolean(followingMonth && followingMonth <= currentMonth);
    const hint = stats ? completionHint(stats.summary.plays, stats.summary.completes) : null;

    return (
        <section className={css.section} aria-labelledby="music-stats-title">
            <h2 id="music-stats-title" className={css.sectionTitle}>Музыка</h2>
            <div className={css.periods} role="tablist" aria-label="Период">
                {PERIODS.map((period) => (
                    <button
                        key={period.id}
                        type="button"
                        role="tab"
                        className={css.period}
                        aria-selected={kind === period.id}
                        onClick={() => choose(period.id)}
                    >
                        {period.label}
                    </button>
                ))}
            </div>
            {kind === 'month' ? (
                <div className={css.monthNav}>
                    <button
                        type="button"
                        className={ui.secondary}
                        aria-label="Предыдущий месяц"
                        disabled={loading || !previousMonth}
                        onClick={() => previousMonth && setMonth(previousMonth)}
                    >
                        ‹
                    </button>
                    <h3>{viewedMonth ? formatBookingMonthTitle(viewedMonth) : '…'}</h3>
                    <button
                        type="button"
                        className={ui.secondary}
                        aria-label="Следующий месяц"
                        disabled={loading || !canGoNext}
                        onClick={() => followingMonth && canGoNext && setMonth(followingMonth)}
                    >
                        ›
                    </button>
                </div>
            ) : null}
            {error ? (
                <div className={css.errorRow}>
                    <p className={ui.error} role="alert">{error}</p>
                    <button type="button" className={ui.secondary} onClick={() => setAttempt((value) => value + 1)}>
                        Повторить
                    </button>
                </div>
            ) : null}
            {loading ? (
                <div role="status">
                    <span className={css.srOnly}>Загрузка статистики</span>
                    <StatsSkeleton />
                </div>
            ) : null}
            {stats && !loading && !error ? (
                <>
                    <div className={css.kpis} aria-label="Итоги">
                        <article className={css.kpi} aria-label="Прослушивания">
                            <h3 className={css.kpiLabel}>Прослушивания</h3>
                            <p className={css.kpiValue}>{stats.summary.plays}</p>
                        </article>
                        <article className={css.kpi} aria-label="Дослушивания">
                            <h3 className={css.kpiLabel}>Дослушивания</h3>
                            <p className={css.kpiValue}>{stats.summary.completes}</p>
                            {hint ? <p className={css.kpiHint}>{hint}</p> : null}
                        </article>
                        <article className={css.kpi} aria-label="Скачивания">
                            <h3 className={css.kpiLabel}>Скачивания</h3>
                            <p className={css.kpiValue}>{stats.summary.downloads}</p>
                        </article>
                        <article className={css.kpi} aria-label="Поделились">
                            <h3 className={css.kpiLabel}>Поделились</h3>
                            <p className={css.kpiValue}>{stats.summary.shares}</p>
                        </article>
                    </div>
                    <section className={css.block} aria-labelledby="music-activity-title">
                        <h3 id="music-activity-title">По времени</h3>
                        <ActivityChart stats={stats} reduced={reduced} />
                    </section>
                    <section className={css.block} aria-labelledby="music-tracks-title">
                        <h3 id="music-tracks-title">Записи</h3>
                        <TracksBlock stats={stats} reduced={reduced} />
                    </section>
                    <section className={css.block} aria-labelledby="music-sources-title">
                        <h3 id="music-sources-title">Источники</h3>
                        <p className={css.note}>Метка у прослушиваний. Скачивания и шаринг сюда не входят.</p>
                        <SourcesChart stats={stats} reduced={reduced} />
                    </section>
                </>
            ) : null}
        </section>
    );
};
