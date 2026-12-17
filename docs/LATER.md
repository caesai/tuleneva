# Не срочно

Для агентов. Эти пункты не начинать, пока пользователь явно не попросил. Продуктовый бэклог — [NEXT.md](NEXT.md). По каждому пункту отдельно план, потом код. Поведение API не менять «заодно».

## Типы сервера дальше strictNullChecks

`strictNullChecks`, `noImplicitAny`, `useUnknownInCatchVariables` и модели (`UserDoc`, `RehearsalDoc`, `InviteCodeDoc`, `RoleChangeLogDoc`) уже включены. В [server/tsconfig.json](../server/tsconfig.json) эти флаги стоят явно, вместе со `strict`.

`as any` остаётся у Telegraf `Markup` (`server/app.ts`, `server/telegram/createBot.ts`) и рядом с Telegram: `server/notifications/telegramNotify.ts` (`err.code`), `server/telegram/createBot.ts` (`ctx.chat.is_forum`), плюс те же коды ошибок в `server/test/unit/telegramNotify.test.ts`. Разбора JWT через `as any` больше нет. Статусы почты идут через `EmailAuthError`. Часть границ (`createApp`, инъекции в тестах) по-прежнему помечена явным `any`. Текст из `catch` читает `server/caughtError.ts`, без сужения к `any`.

Следующий шаг — разобрать один кластер `as any`. Затем `cd server && npm run typecheck` и `npm run test:all`. Поведение API не менять «заодно».
