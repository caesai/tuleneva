/**
 * @file Диалог держит фокус, закрывается с возвратом фокуса и не пускает Tab на фон.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ModalPopup } from '@/components/ModalPopup/ModalPopup.tsx';

/**
 * Кнопка снаружи и диалог с двумя действиями.
 */
const Harness = () => {
    const [open, setOpen] = useState(false);
    return (
        <div>
            <button type="button" onClick={() => setOpen(true)}>Написать</button>
            <a href="/music">Музыка</a>
            <ModalPopup isOpen={open} onClose={() => setOpen(false)} title="Написать">
                <button type="button">Отправить</button>
            </ModalPopup>
        </div>
    );
};

describe('ModalPopup', () => {
    it('переносит фокус в диалог и запирает Tab внутри', async () => {
        const user = userEvent.setup();
        render(<Harness />);
        const opener = screen.getByRole('button', { name: 'Написать' });
        await user.click(opener);

        const dialog = screen.getByRole('dialog');
        expect(dialog.contains(document.activeElement)).toBe(true);
        expect(opener).not.toHaveFocus();

        await user.tab();
        expect(dialog.contains(document.activeElement)).toBe(true);
        await user.tab();
        expect(dialog.contains(document.activeElement)).toBe(true);
        expect(screen.getByRole('link', { name: 'Музыка' })).not.toHaveFocus();
    });

    it('не срывает фокус с поля, пока диалог открыт и родитель перерисовался', async () => {
        const user = userEvent.setup();
        /**
         * Поле внутри диалога: набор текста не должен уводить фокус на крестик.
         */
        const FieldHarness = () => {
            const [open, setOpen] = useState(false);
            const [value, setValue] = useState('');
            return (
                <div>
                    <button type="button" onClick={() => setOpen(true)}>Открыть</button>
                    <ModalPopup isOpen={open} onClose={() => setOpen(false)} title="Форма">
                        <input
                            aria-label="Имя"
                            value={value}
                            onChange={(event) => setValue(event.target.value)}
                        />
                    </ModalPopup>
                </div>
            );
        };
        render(<FieldHarness />);
        await user.click(screen.getByRole('button', { name: 'Открыть' }));
        const field = screen.getByRole('textbox', { name: 'Имя' });
        await user.click(field);
        await user.type(field, 'Alice');
        expect(field).toHaveValue('Alice');
        expect(field).toHaveFocus();
    });

    it('возвращает фокус на кнопку после Esc и после крестика', async () => {
        const user = userEvent.setup();
        render(<Harness />);
        const opener = screen.getByRole('button', { name: 'Написать' });

        await user.click(opener);
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(opener).toHaveFocus();

        await user.click(opener);
        await user.click(screen.getByRole('button', { name: 'Закрыть' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(opener).toHaveFocus();
    });
});
