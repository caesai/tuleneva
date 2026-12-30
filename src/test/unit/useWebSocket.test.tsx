/**
 * @file Подписка {@link useWebSocket}: чужое событие не перерисовывает потребителя,
 * `onMessage` по-прежнему получает кадры, статус соединения и reconnect живы.
 */
import { Profiler, useRef, type ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { WebSocketProvider } from '@/contexts/WebSocketContext.tsx';
import { useWebSocket, type WebSocketMessage } from '@/hooks/useWebSocket.ts';
import {
    installMockWebSocket,
    latestMockWebSocket,
    mockWebSocketInstances,
} from '@/test/helpers/mockWebSocket.ts';

/**
 * Считает коммиты поддерева.
 * @param props.onCommit Колбэк после commit
 * @param props.children Дерево
 * @returns Profiler
 */
const CommitCounter = ({
    onCommit,
    children,
}: {
    onCommit: () => void;
    children: ReactNode;
}) => (
    <Profiler id="ws-consumer" onRender={onCommit}>
        {children}
    </Profiler>
);

/**
 * Потребитель, который только слушает сообщения и показывает isConnected.
 * @param props.onMessage Обработчик кадра
 * @returns Разметка статуса
 */
const SocketProbe = ({
    onMessage,
}: {
    onMessage: (message: WebSocketMessage) => void;
}) => {
    const { isConnected } = useWebSocket({ onMessage });
    const renders = useRef(0);
    renders.current += 1;
    return (
        <div>
            <span data-testid="connected">{String(isConnected)}</span>
            <span data-testid="renders">{String(renders.current)}</span>
        </div>
    );
};

describe('useWebSocket subscription', () => {
    let restoreWebSocket: () => void;

    beforeEach(() => {
        restoreWebSocket = installMockWebSocket();
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        restoreWebSocket();
        vi.restoreAllMocks();
    });

    it('delivers messages to onMessage without re-rendering a silent consumer', async () => {
        const onMessage = vi.fn();
        let commits = 0;

        render(
            <WebSocketProvider>
                <CommitCounter onCommit={() => {
                    commits += 1;
                }}
                >
                    <SocketProbe onMessage={onMessage} />
                </CommitCounter>
            </WebSocketProvider>,
        );

        await waitFor(() => {
            expect(screen.getByTestId('connected')).toHaveTextContent('true');
        });

        const commitsAfterConnect = commits;
        const rendersAfterConnect = Number(screen.getByTestId('renders').textContent);

        const booking: WebSocketMessage = {
            type: 'booking_update',
            data: { date: '15/06/2030', hours: [] },
            timestamp: 1,
        };

        await act(async () => {
            latestMockWebSocket().emitJson(booking);
        });

        expect(onMessage).toHaveBeenCalledWith(booking);
        expect(commits).toBe(commitsAfterConnect);
        expect(screen.getByTestId('renders')).toHaveTextContent(String(rendersAfterConnect));
    });

    it('still updates isConnected and reconnects after the socket closes', async () => {
        render(
            <WebSocketProvider reconnectInterval={20} maxReconnectAttempts={3}>
                <SocketProbe onMessage={() => {}} />
            </WebSocketProvider>,
        );

        await waitFor(() => {
            expect(screen.getByTestId('connected')).toHaveTextContent('true');
        });
        expect(mockWebSocketInstances).toHaveLength(1);

        await act(async () => {
            latestMockWebSocket().close();
        });

        await waitFor(() => {
            expect(screen.getByTestId('connected')).toHaveTextContent('false');
        });

        await waitFor(() => {
            expect(mockWebSocketInstances.length).toBeGreaterThan(1);
            expect(screen.getByTestId('connected')).toHaveTextContent('true');
        });
    });
});
