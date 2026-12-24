/**
 * @file Инвайты админки: загрузка живых ссылок и истории, генерация, отзыв и копирование.
 * Страница рисует раздел; запросы, pending и alert-сообщения живут здесь.
 */
import { useCallback, useEffect, useState } from 'react';
import {
    APIGenerateInvite,
    APIGetInviteHistory,
    APIRevokeInvite,
} from '@/api/user.api.ts';
import { requestJson } from '@/api/requestJson.ts';
import { useAuth } from '@/hooks/useAuth.ts';
import type { TAuthProvider } from '@/types/auth.types.ts';
import { isAdminLike } from '@/utils/rolePermissions.ts';

/** Краткая запись инвайта из GET /api/auth/invite/history. */
export interface IInviteHistoryItem {
    code: string;
    multiUse: boolean;
    useCount: number;
    expiresAt: string;
    usedAt: string | null;
    revokedAt: string | null;
    allowedProviders?: string[];
}

/** Начальная роль, которую можно выдать по новой ссылке. */
export type TInviteInitialRole = 'guest' | 'user';

/** Ответ POST /api/auth/invite/generate. */
interface IGenerateInviteResponse {
    code?: string;
    inviteLink?: string;
    telegramInviteLink?: string;
    webInviteLink?: string;
    allowedProviders?: TAuthProvider[];
}

/**
 * Состояние раздела инвайтов и действия админа.
 */
export interface IUseInvitesResult {
    /** Живые ссылки, которые ещё можно использовать */
    live: IInviteHistoryItem[];
    /** Использованные и отозванные ссылки */
    history: IInviteHistoryItem[];
    /** Окно настроек новой ссылки открыто */
    optionsOpen: boolean;
    /** Окно со сгенерированной ссылкой открыто */
    resultOpen: boolean;
    /** Telegram-ссылка текущей генерации */
    inviteLink: string | null;
    /** Веб-ссылка текущей генерации */
    webInviteLink: string | null;
    /** Провайдеры, которые вернул сервер для текущей ссылки */
    allowedProviders: TAuthProvider[];
    /** Идёт генерация */
    generating: boolean;
    /** Telegram-ссылка только что скопирована */
    copied: boolean;
    /** Роль, которую получит приглашённый */
    initialRole: TInviteInitialRole;
    /** В ссылке разрешён Telegram Mini App */
    allowTelegram: boolean;
    /** В ссылке разрешён веб-вход */
    allowWeb: boolean;
    /** Ссылка для общего чата, пока админ её не закроет */
    multiUse: boolean;
    /** Код текущей ссылки, нужен для отзыва */
    code: string | null;
    /** Текущая многоразовая ссылка уже закрыта */
    revoked: boolean;
    /** Идёт закрытие ссылки */
    revoking: boolean;
    /** История ещё не пришла: место под карточку держит скелет */
    historyLoading: boolean;
    /** Открыть настройки и сбросить форму к значениям по умолчанию */
    openOptions: () => void;
    /** Закрыть окно настроек без генерации */
    closeOptions: () => void;
    /** Закрыть окно со ссылкой */
    closeResult: () => void;
    /**
     * Сменить начальную роль.
     * @param role Гость или пользователь
     */
    setInitialRole: (role: TInviteInitialRole) => void;
    /**
     * Разрешить или запретить Telegram Mini App.
     * @param allowed Включён ли провайдер
     */
    setAllowTelegram: (allowed: boolean) => void;
    /**
     * Разрешить или запретить веб-вход.
     * @param allowed Включён ли провайдер
     */
    setAllowWeb: (allowed: boolean) => void;
    /**
     * Включить ссылку для общего чата. При включении роль становится «пользователь».
     * @param enabled Многоразовая ли ссылка
     */
    setMultiUse: (enabled: boolean) => void;
    /** Создать ссылку по текущим настройкам */
    generate: () => Promise<void>;
    /** Закрыть текущую многоразовую ссылку */
    revoke: () => Promise<void>;
    /** Скопировать Telegram-ссылку, при отказе clipboard — через textarea */
    copyLink: () => Promise<void>;
}

/**
 * Показывает alert и пишет сетевой сбой в консоль, как прежняя страница.
 * @param result Отказ requestJson
 * @param fallback Фраза при HTTP-ошибке
 */
const alertInviteFailure = (
    result: { cause?: unknown },
    fallback: string,
): void => {
    if (result.cause !== undefined) {
        console.error(result.cause);
        alert('Произошла ошибка');
        return;
    }
    alert(fallback);
};

/**
 * Инвайты для admin и super_admin: история, генерация, отзыв и копирование.
 * Живые ссылки грузятся после сессии. 401/403 на истории повторяются один раз.
 * Ошибки генерации и отзыва по-прежнему показываются через `alert`.
 *
 * @returns Списки, окна, форма и действия раздела
 */
export const useInvites = (): IUseInvitesResult => {
    const [live, setLive] = useState<IInviteHistoryItem[]>([]);
    const [history, setHistory] = useState<IInviteHistoryItem[]>([]);
    const [optionsOpen, setOptionsOpen] = useState(false);
    const [resultOpen, setResultOpen] = useState(false);
    const [inviteLink, setInviteLink] = useState<string | null>(null);
    const [webInviteLink, setWebInviteLink] = useState<string | null>(null);
    const [allowedProviders, setAllowedProviders] = useState<TAuthProvider[]>([]);
    const [generating, setGenerating] = useState(false);
    const [copied, setCopied] = useState(false);
    const [initialRole, setInitialRole] = useState<TInviteInitialRole>('guest');
    const [allowTelegram, setAllowTelegram] = useState(true);
    const [allowWeb, setAllowWeb] = useState(true);
    const [multiUse, setMultiUseState] = useState(false);
    const [code, setCode] = useState<string | null>(null);
    const [revoked, setRevoked] = useState(false);
    const [revoking, setRevoking] = useState(false);
    const [historyLoading, setHistoryLoading] = useState(true);
    const { user, authStatus } = useAuth();
    const userId = user?._id;
    const userRole = user?.role;

    /**
     * Загружает живые инвайты и историю. Отказ сервера экран не меняет.
     * @returns {Promise<void>}
     */
    const loadHistory = useCallback(async () => {
        try {
            const result = await requestJson<{
                live?: IInviteHistoryItem[];
                history?: IInviteHistoryItem[];
            }>(
                () => APIGetInviteHistory(),
                '',
                { retryUnauthorized: true, ignoreErrorBody: true },
            );
            if (!result.ok) {
                if (result.cause !== undefined) {
                    console.error(result.cause);
                }
                return;
            }
            setLive(result.data.live ?? []);
            setHistory(result.data.history ?? []);
        } catch (err) {
            console.error(err);
        } finally {
            setHistoryLoading(false);
        }
    }, []);

    useEffect(() => {
        if (authStatus === 'loading') {
            return;
        }
        if (authStatus !== 'authenticated' || !userRole || !isAdminLike(userRole)) {
            setHistoryLoading(false);
            return;
        }
        void loadHistory();
    }, [authStatus, userId, userRole, loadHistory]);

    const openOptions = () => {
        setAllowTelegram(true);
        setAllowWeb(true);
        setInitialRole('guest');
        setMultiUseState(false);
        setOptionsOpen(true);
    };

    const closeOptions = () => {
        setOptionsOpen(false);
    };

    const closeResult = () => {
        setResultOpen(false);
    };

    const setMultiUse = (enabled: boolean) => {
        setMultiUseState(enabled);
        if (enabled) {
            setInitialRole('user');
        }
    };

    const generate = async () => {
        const nextProviders: TAuthProvider[] = [];
        if (allowTelegram) nextProviders.push('telegram');
        if (allowWeb) nextProviders.push('web');

        if (nextProviders.length === 0) {
            alert('Выберите хотя бы один способ входа');
            return;
        }

        setGenerating(true);
        setCopied(false);
        setInviteLink(null);
        setWebInviteLink(null);
        setAllowedProviders([]);
        setCode(null);
        setRevoked(false);

        try {
            const result = await requestJson<IGenerateInviteResponse>(
                () => APIGenerateInvite({
                    initialRole,
                    allowedProviders: nextProviders,
                    multiUse,
                }),
                'Не удалось сгенерировать ссылку',
                { ignoreErrorBody: true },
            );
            if (result.ok) {
                const data = result.data;
                const providers: TAuthProvider[] = data.allowedProviders ?? nextProviders;
                setCode(data.code ?? null);
                setAllowedProviders(providers);
                setInviteLink(
                    providers.includes('telegram')
                        ? (data.telegramInviteLink || data.inviteLink || null)
                        : null,
                );
                setWebInviteLink(
                    providers.includes('web') ? (data.webInviteLink || null) : null,
                );
                setOptionsOpen(false);
                setResultOpen(true);
                void loadHistory();
            } else {
                alertInviteFailure(result, 'Не удалось сгенерировать ссылку');
            }
        } catch (err) {
            console.error(err);
            alert('Произошла ошибка');
        } finally {
            setGenerating(false);
        }
    };

    /**
     * Закрывает текущую многоразовую ссылку, чтобы по ней больше нельзя было войти.
     */
    const revoke = async () => {
        if (!code) return;
        setRevoking(true);
        try {
            const result = await requestJson<void>(
                () => APIRevokeInvite(code),
                'Не удалось закрыть ссылку',
                { emptySuccess: true, ignoreErrorBody: true },
            );
            if (result.ok) {
                setRevoked(true);
                void loadHistory();
            } else {
                alertInviteFailure(result, 'Не удалось закрыть ссылку');
            }
        } catch (err) {
            console.error(err);
            alert('Произошла ошибка');
        } finally {
            setRevoking(false);
        }
    };

    const copyLink = async () => {
        if (!inviteLink) return;
        try {
            await navigator.clipboard.writeText(inviteLink);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            const textArea = document.createElement('textarea');
            textArea.value = inviteLink;
            document.body.appendChild(textArea);
            textArea.select();
            document.execCommand('copy');
            document.body.removeChild(textArea);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    return {
        live,
        history,
        optionsOpen,
        resultOpen,
        inviteLink,
        webInviteLink,
        allowedProviders,
        generating,
        copied,
        initialRole,
        allowTelegram,
        allowWeb,
        multiUse,
        code,
        revoked,
        revoking,
        historyLoading,
        openOptions,
        closeOptions,
        closeResult,
        setInitialRole,
        setAllowTelegram,
        setAllowWeb,
        setMultiUse,
        generate,
        revoke,
        copyLink,
    };
};
