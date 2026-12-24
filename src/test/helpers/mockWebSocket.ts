/**
 * @file Подмена браузерного WebSocket в клиентских тестах.
 */

/** Экземпляры, созданные с момента последней установки мока. */
export const mockWebSocketInstances: MockWebSocket[] = [];

/**
 * Минимальный WebSocket для jsdom: open/message/close без сети.
 */
export class MockWebSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;

    readonly url: string;
    readyState = MockWebSocket.CONNECTING;
    onopen: ((event: Event) => void) | null = null;
    onmessage: ((event: MessageEvent<string>) => void) | null = null;
    onclose: ((event: CloseEvent) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;
    readonly sent: string[] = [];

    /**
     * @param url Адрес, который запросил провайдер
     */
    constructor(url: string) {
        this.url = url;
        mockWebSocketInstances.push(this);
        queueMicrotask(() => {
            if (this.readyState !== MockWebSocket.CONNECTING) {
                return;
            }
            this.readyState = MockWebSocket.OPEN;
            this.onopen?.(new Event('open'));
        });
    }

    /**
     * Запоминает исходящий кадр (auth и прочее).
     * @param data Текст кадра
     */
    send(data: string): void {
        this.sent.push(data);
    }

    /**
     * Закрывает сокет и вызывает onclose, как браузер.
     */
    close(): void {
        if (this.readyState === MockWebSocket.CLOSED) {
            return;
        }
        this.readyState = MockWebSocket.CLOSED;
        this.onclose?.(new CloseEvent('close'));
    }

    /**
     * Доставляет JSON-сообщение подписчикам провайдера.
     * @param payload Объект события студии
     */
    emitJson(payload: object): void {
        this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent<string>);
    }
}

/**
 * Ставит {@link MockWebSocket} вместо глобального WebSocket.
 * @returns Функция восстановления исходного конструктора
 */
export const installMockWebSocket = (): (() => void) => {
    mockWebSocketInstances.length = 0;
    const original = globalThis.WebSocket;
    globalThis.WebSocket = MockWebSocket as unknown as typeof WebSocket;
    return () => {
        globalThis.WebSocket = original;
        mockWebSocketInstances.length = 0;
    };
};

/**
 * Последний сокет, который открыл {@link WebSocketProvider}.
 * @returns Экземпляр мока
 */
export const latestMockWebSocket = (): MockWebSocket => {
    const socket = mockWebSocketInstances.at(-1);
    if (!socket) {
        throw new Error('Mock WebSocket was not created');
    }
    return socket;
};
