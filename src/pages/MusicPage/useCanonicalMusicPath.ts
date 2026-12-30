/**
 * @file Подмена старого hex-адреса на канонический slug в уже открытом SPA.
 * Полная загрузка страницы редиректится сервером. Здесь — переход внутри приложения.
 */
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * Заменяет адрес на канонический путь, сохраняя query, hash и state.
 * @param canonicalPath Путь slug или null, пока страница не загружена
 */
export const useCanonicalMusicPath = (canonicalPath: string | null): void => {
    const location = useLocation();
    const navigate = useNavigate();
    useEffect(() => {
        if (!canonicalPath || location.pathname === canonicalPath) {
            return;
        }
        navigate(
            { pathname: canonicalPath, search: location.search, hash: location.hash },
            { replace: true, state: location.state },
        );
    }, [canonicalPath, location.hash, location.pathname, location.search, location.state, navigate]);
};
