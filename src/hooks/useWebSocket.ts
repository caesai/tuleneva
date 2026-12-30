/**
 * @file Подписка на общий WebSocket из {@link WebSocketProvider}.
 */
import { useEffect, useRef, useContext } from 'react';
import type { IHour } from '@/types/timetable.types';
import { WebSocketContext } from '@/contexts/WebSocketContextDefinition.ts';

/**
 * Типы событий WebSocket
 */
export type WebSocketEventType = 'booking_update' | 'booking_cancel' | 'users_update' | 'studio_day';

/**
 * Интерфейс сообщения WebSocket
 */
export interface WebSocketMessage {
    type: WebSocketEventType;
    data: {
        /** Дата слота (booking_*) */
        date?: string;
        /** Часы слота (booking_*) */
        hours?: IHour[];
        /** Причина users_update (register, invite, role_change, …) */
        reason?: string;
        /** studio_day: день закрыт или снова открыт */
        closed?: boolean;
        /** studio_day: короткий комментарий */
        note?: string;
    };
    timestamp: number;
}

/**
 * Callback функция для обработки сообщений
 */
export type WebSocketCallback = (message: WebSocketMessage) => void;

/**
 * Параметры для useWebSocket хука
 */
interface UseWebSocketOptions {
    /** Callback, вызываемый при получении сообщения */
    onMessage?: WebSocketCallback;
}

/**
 * Возвращаемые значения хука useWebSocket
 */
interface UseWebSocketReturn {
    /** Статус соединения */
    isConnected: boolean;
    /** Последнее полученное сообщение */
    lastMessage: WebSocketMessage | null;
    /** Функция для принудительного переподключения */
    reconnect: () => void;
}

/**
 * Подписка на общее WebSocket-соединение приложения.
 * Сообщения доходят через `onMessage` и не пишутся в state хука:
 * иначе любое событие студии перерисовывает потребителя.
 *
 * @param options - Параметры подписки
 * @returns Состояние соединения и методы
 */
export const useWebSocket = (options: UseWebSocketOptions = {}): UseWebSocketReturn => {
    const { onMessage } = options;
    const ctx = useContext(WebSocketContext);
    const lastMessageRef = useRef<WebSocketMessage | null>(null);
    const onMessageRef = useRef(onMessage);

    useEffect(() => {
        onMessageRef.current = onMessage;
    }, [onMessage]);

    useEffect(() => {
        if (!ctx) {
            return;
        }
        return ctx.subscribe((message) => {
            lastMessageRef.current = message;
            onMessageRef.current?.(message);
        });
    }, [ctx]);

    if (!ctx) {
        throw new Error('useWebSocket must be used within a WebSocketProvider');
    }

    return {
        isConnected: ctx.isConnected,
        lastMessage: lastMessageRef.current,
        reconnect: ctx.reconnect,
    };
};
