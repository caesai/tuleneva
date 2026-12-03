/**
 * @file Плашка закрытого дня без кнопок: закрытие и открытие живут в шапке.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ClosedDayNotice } from '@/components/ClosedDayNotice/ClosedDayNotice.tsx';

describe('ClosedDayNotice', () => {
    it('shows a closed day without close or reopen controls', () => {
        render(<ClosedDayNotice isClosed note="ремонт" />);
        expect(screen.getByRole('status', { name: 'Студия закрыта' })).toBeInTheDocument();
        expect(screen.getByText('ремонт')).toBeInTheDocument();
        expect(screen.getByText(/Уже стоящие брони сохраняются/)).toBeInTheDocument();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Открыть день' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Закрыть день' })).not.toBeInTheDocument();
    });

    it('renders nothing on an open day, so the strip between calendar and hours stays empty', () => {
        const view = render(<ClosedDayNotice isClosed={false} note="" />);
        expect(view.container).toBeEmptyDOMElement();
        expect(screen.queryByRole('button', { name: 'Закрыть день' })).not.toBeInTheDocument();
    });
});
