import { describe, expect, it } from 'vitest';
import {
    closeSuccessMessage,
    closedDayFailureMessage,
    reopenSuccessMessage,
} from '@/lib/closedDayCopy.ts';

describe('closedDayCopy', () => {
    it('does not claim a Telegram send when the admin did not confirm', () => {
        expect(closeSuccessMessage(false, { affectedUsers: 2, notified: 0 }))
            .toBe('День закрыт. Сообщения не отправлялись.');
    });

    it('reports how many messages actually left', () => {
        expect(closeSuccessMessage(true, { notified: 2, affectedUsers: 3 }))
            .toContain('2');
        expect(closeSuccessMessage(true, { notified: 0, affectedUsers: 1 }))
            .toContain('нет Telegram');
        expect(closeSuccessMessage(true, { notified: 0, affectedUsers: 0 }))
            .toContain('Записавшихся нет');
    });

    it('says reopen does not send messages', () => {
        expect(reopenSuccessMessage()).toContain('не отправлялись');
        expect(closedDayFailureMessage(403)).toContain('администратор');
    });
});
