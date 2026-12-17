/**
 * @file Поле message у пойманного значения и запасной текст лога.
 */
import { describe, expect, it } from 'vitest';
import { caughtLog, caughtMessage } from '../../caughtError';

describe('caughtMessage', () => {
    it('читает строку message у Error и обычного объекта', () => {
        expect(caughtMessage(new Error('нет файла'))).toBe('нет файла');
        expect(caughtMessage({ message: 'field is required' })).toBe('field is required');
        expect(caughtMessage(new Error(''))).toBe('');
    });

    it('не подставляет чужой тип вместо текста', () => {
        expect(caughtMessage({ code: 11000 })).toBeUndefined();
        expect(caughtMessage({ message: 11000 })).toBeUndefined();
        expect(caughtMessage('boom')).toBeUndefined();
        expect(caughtMessage(null)).toBeUndefined();
        expect(caughtMessage(undefined)).toBeUndefined();
    });
});

describe('caughtLog', () => {
    it('предпочитает непустой message, иначе оставляет значение', () => {
        expect(caughtLog(new Error('mongo'))).toBe('mongo');
        const empty = { message: '', code: 1 };
        expect(caughtLog(empty)).toBe(empty);
        expect(caughtLog('boom')).toBe('boom');
        expect(caughtLog(null)).toBeNull();
    });
});
