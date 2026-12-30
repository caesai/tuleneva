/**
 * @file Тост объявляет текст скринридеру.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ToastContainer } from '@/components/Toast/Toast.tsx';

describe('ToastContainer', () => {
    it('ошибка — alert, успех — status', () => {
        const onRemove = vi.fn();
        const { rerender } = render(
            <ToastContainer
                toasts={[{ id: '1', message: 'Ссылка недействительна', type: 'error' }]}
                onRemove={onRemove}
            />,
        );
        expect(screen.getByRole('alert')).toHaveTextContent('Ссылка недействительна');

        rerender(
            <ToastContainer
                toasts={[{ id: '2', message: 'Готово', type: 'success' }]}
                onRemove={onRemove}
            />,
        );
        expect(screen.getByRole('status')).toHaveTextContent('Готово');
    });
});
