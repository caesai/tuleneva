import { createContext } from 'react';
import type { WebSocketCallback } from '@/hooks/useWebSocket.ts';

/**
 * Общий WebSocket: одно соединение, подписчики по сообщениям.
 * Сообщения не кладутся в state контекста: иначе любое событие
 * перерисовывает всех потребителей {@link useWebSocket}.
 */
export interface IWebSocketContext {
    /** Статус соединения */
    isConnected: boolean;
    /**
     * Подписка на сообщения.
     * @param callback - Обработчик
     * @returns Отписка
     */
    subscribe: (callback: WebSocketCallback) => () => void;
    /** Принудительное переподключение */
    reconnect: () => void;
}

export const WebSocketContext = createContext<IWebSocketContext | null>(null);
