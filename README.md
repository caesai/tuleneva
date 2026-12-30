# Tuleneva Rehearsal Studio Booking App

Telegram Mini App и веб-клиент для бронирования времени в репетиционной студии «Тюленева 25».

## Технологический стек

**Frontend:** React, TypeScript, Vite, MUI (тема в `src/theme`), Telegram Apps SDK, React Router, CSS Modules

**Backend:** Node.js, Express, MongoDB, Mongoose, Telegraf, JWT, WebSocket (`/ws`)

**Тесты:** Vitest (клиент и сервер), Zod-контракты в `shared/contracts/`, integration через supertest + mongodb-memory-server. E2E на Playwright есть (`npm run test:e2e`), но CI его не запускает.

## Функционал

- Просмотр расписания, бронирование и отмена слотов. При `STEALTH_MODE` (по умолчанию включён) календарь `/app` только у людей из списка пользователей. Саморегистрация Telegram закрыта; инвайт администратора по-прежнему создаёт пользователя
- Авторизация: Telegram Mini App и **web invite** (`?invite=CODE`)
- Одноразовые инвайты с настраиваемыми `allowedProviders`
- WebSocket: события `booking_update`, `booking_cancel`, `users_update` (админка)
- Публичная музыка `/music`: слушать без входа. Публикуют `admin` и `super_admin`
- Письмо с главной (`/` → конверт): гость пишет без входа, текст хранится в MongoDB, Telegram — best-effort. После отправки можно получить ответ в боте. Ящик `/admin/messages` только у `super_admin`. Контакты владельца на странице не показываются

## Роли и права

| Роль | Описание |
|------|----------|
| `guest` | Только просмотр; бронирование после подтверждения |
| `user` | Свои брони |
| `admin` | Управление пользователями (кроме `super_admin`), любые отмены, музыка и статистика прослушиваний |
| `super_admin` | Полные права, назначение любых ролей, письма с главной |

**Матрица (кратко):** `admin` не назначает `super_admin` и не меняет роли `admin` / `super_admin`; не удаляет `admin` / `super_admin`. `super_admin` — без этих ограничений.

## Установка и запуск

### Требования

- Node.js 20 (линия из `.node-version`; sharp 0.35 ставится на 20.9 и новее)
- MongoDB (локально или облако)

### Сервер

```bash
cd server
npm install
```

`.env` в `server/` или корне проекта:

```env
TELEGRAM_TOKEN=ваш_токен_бота
JWT_SECRET=секретный_ключ
WEB_APP_BASE_URL=https://tuleneva25.ru
MONGO_URI=mongodb://127.0.0.1:27017/test
PORT=3000
# Один локальный Nginx. Пусто — loopback: X-Forwarded-For учитывается только с 127.0.0.1/::1.
# Число — сколько хопов доверять (строка "1" тоже число). false — не доверять заголовку.
# TRUST_PROXY=loopback
# Календарь /app только для пользователей из базы. По умолчанию включено, переменную можно не задавать.
# Выключить позже: STEALTH_MODE=0
# STEALTH_MODE=1
# Опционально: таймаут одного Telegram-сообщения (мс), по умолчанию 8000
# TELEGRAM_NOTIFY_TIMEOUT_MS=8000
# Если api.telegram.org с VPS недоступен — Cloudflare Worker (см. docs/VPS.md):
# TELEGRAM_API_ROOT=https://<worker>.workers.dev/<секретный-префикс>/
# Webhook вместо long polling (нужен на VPS без исходящего доступа к Telegram):
# TELEGRAM_WEBHOOK_SECRET=длинная_случайная_строка
# Если Telegram не достучится до VPS (getWebhookInfo: Connection timed out):
# TELEGRAM_WEBHOOK_URL=https://<worker>.workers.dev/<префикс>/hook
# Чат студии: бот отвечает только на команды (/today и др.). Брони и отмены — админам в личку.
# STUDIO_CHAT_ID=-100...
# Личка для писем с главной. Пусто — telegram_id пользователей super_admin.
# Общий STUDIO_CHAT_ID сюда не подставляется. Одинаковые id не дублируются.
# CONTACT_CHAT_ID=123456789
# Имя бота для ссылки «Получить ответ в Telegram». Пусто — берётся tuleneva25_bot.
# TELEGRAM_BOT_USERNAME=tuleneva25_bot
# SMTP для подтверждения почты и сброса пароля (без SMTP_HOST привязка отвечает 503)
# Медиа музыки. В production без драйвера загрузка и отдача файлов отвечают 503.
# Вне production пустое значение — временный каталог ОС, не бакет студии.
# OBJECT_STORAGE_DRIVER=local
# OBJECT_STORAGE_LOCAL_DIR=/var/lib/tuleneva/media
# OBJECT_STORAGE_DRIVER=s3
# S3_ENDPOINT=https://s3.example.com
# S3_REGION=us-east-1
# S3_BUCKET=tuleneva-media
# S3_ACCESS_KEY_ID=
# S3_SECRET_ACCESS_KEY=
# S3_FORCE_PATH_STYLE=true
# SMTP_HOST=smtp.example.com
# SMTP_PORT=587
# SMTP_USER=...
# SMTP_PASS=...
# MAIL_FROM=noreply@tuleneva25.ru
```

Деплой на новый VPS (Nginx, systemd, пользователь `deploy`, CD из Actions, первый `super_admin`, бэкапы): [docs/VPS.md](docs/VPS.md).

```bash
npm start      # production (node dist/index.cjs)
npm run dev    # tsx watch
```

### Клиент

```bash
npm install --legacy-peer-deps
npm run dev
```

Кнопка «Войти по почте» и форма привязки у обычных пользователей по умолчанию скрыты. Админ и супер-админ видят форму привязки своей почты в Mini App без флага (нужен SMTP на VPS).

Локальный Vite проксирует `/api` и `/ws` на `http://127.0.0.1:3000`. Другой стенд задаётся явно: `VITE_API_PROXY_TARGET=http://127.0.0.1:3000`. Проверка TLS включена. `VITE_API_PROXY_INSECURE=true` имеет смысл только для своего сертификата, не для боевого API.

Для Telegram SDK локально приложение эмулирует среду Mini App в браузере.

**SEO / Open Graph:** `index.html` собирается автоматически из `index.template.html` и `src/config/siteMeta.ts` при `npm run dev` и `npm run build`. Метатеги главной править в `siteMeta.ts`. Краулеры не исполняют JS: Nginx отдаёт `/` из этого файла, а `/music` и `/music/*` проксирует на Express. Express подставляет title и og:* из Mongo и отдаёт тот же SPA. Если чтение базы не удалось, отдаётся собранный `index.html` без подстановки. Превью подборки — `GET /api/music/collections/:id/og.jpg`, записи — `GET /api/music/tracks/:id/og.jpg` (JPEG 1200×630). Черновик в meta не попадает.

## Тестирование

```bash
# Полный quality gate (lint + typecheck:all + клиент + сервер)
npm run check

# Клиент (unit + UI)
npm test
npm run test:watch
npm run test:coverage

# Playwright smoke (расписание + вход по почте; поднимает Vite на :5173). CI этот шаг не запускает.
npx playwright install chromium
npm run test:e2e

# Сервер (unit + contracts + integration)
cd server && npm run typecheck
cd server && npm run test:all
```

Node 20 (см. `.node-version`). Integration-тесты используют in-memory MongoDB и память вместо бакета; внешний Mongo и S3 не нужны. Локальный Vite по умолчанию ходит на `http://127.0.0.1:3000`.

## API

### Auth (`/api/auth/*`)

| Method | Path | Назначение |
|--------|------|------------|
| GET | `/api/auth/session` | Сессия по JWT. Нет токена, битый или просроченный — `200 { valid: false }`, не 401/403 |
| POST | `/api/auth/providers/telegram/login` | Вход Telegram |
| POST | `/api/auth/providers/telegram/register` | Запрос доступа |
| POST | `/api/auth/providers/email/login` | Вход по почте (API есть; кнопка и привязка скрыты, пока не задан `VITE_EMAIL_AUTH_UI=true`) |
| POST | `/api/auth/providers/email/link` | Привязка почты (JWT); письмо со ссылкой; `currentPassword` при смене |
| POST | `/api/auth/providers/email/confirm` | Подтверждение почты по токену из письма |
| POST | `/api/auth/providers/email/forgot` | Запрос сброса пароля (всегда 200; письмо только если почта подтверждена) |
| POST | `/api/auth/providers/email/reset` | Новый пароль по токену из письма (`?passwordReset=`) |
| POST | `/api/auth/invite/use` | Регистрация по инвайту (`provider`, `telegram?`, `web?`); rate limit по IP |
| POST | `/api/auth/invite/generate` | Админ: код и ссылки. `multiUse: true` — общая ссылка на 7 дней |
| POST | `/api/auth/invite/revoke` | Админ: закрыть инвайт по `{ code }` |
| GET | `/api/auth/invite/history` | Админ: живые инвайты и история (пока TTL не стёр) |
| GET | `/api/auth/invite/validate/:code` | Проверка кода |
| POST | `/api/auth/migrate/telegram-identities` | Админ (JWT): дописать telegram identity тем, у кого есть только legacy `telegram_id`. Ответ `{ migrated }`. При старте API тот же проход идёт сам |

Лимиты по IP живут в памяти одного процесса (окно — минута). Ответ при превышении: `429` и JSON `{ "message": "..." }`. За Nginx клиент берётся из `X-Forwarded-For`, если `TRUST_PROXY` доверяет этот хоп (по умолчанию `loopback`). Шаблон Nginx должен слать и `X-Forwarded-For`, и `X-Real-IP`; CD этот файл не выкладывает.

| Маршрут | В минуту с одного IP |
|---------|----------------------|
| POST `/api/auth/providers/email/login`, `/link`, `/confirm` | 10 |
| POST `/api/auth/providers/telegram/register` и legacy POST `/api/users/register` | 10 на оба пути вместе |
| POST `/api/auth/providers/email/forgot`, `/reset` | 5 |
| POST `/api/auth/providers/telegram/login`, `/api/auth/invite/use` | 40 |
| POST `/api/book`, DELETE `/api/cancel` | по 30 |
| POST `/api/closed-days`, DELETE `/api/closed-days` | по 30, отдельные счётчики |
| POST `/api/music/events` | 60 |
| POST `/api/contact` | 5 |

### Пользователи и расписание

| Method | Path | Назначение |
|--------|------|------------|
| GET | `/api/config` | Публичный `{ stealthMode }`. Слотов и броней нет |
| GET | `/api/users` | Список пользователей (admin+) |
| PUT | `/api/users/:id/role` | Смена роли (admin+) |
| GET | `/api/users/:id/role-log` | Журнал смен ролей (admin+) |
| PUT | `/api/users/:id/email-login` | Админ: почта и пароль (письмо с подтверждением) |
| DELETE | `/api/users/:id` | Удаление (admin+) |
| GET | `/api/health` | Liveness CD: 200 при живой Mongo, иначе 503 |
| GET | `/api/timetable?date=DD/MM/YYYY` | Занятые даты месяца (`result`) и закрытые дни (`closed`) |
| GET | `/api/hours?date=DD/MM/YYYY` | Слоты на день и флаг `closed` (PII только с JWT участника, `role !== guest`) |
| POST | `/api/book` | Бронирование (часы 12:00–23:00, без прошедших слотов и без закрытого дня) |
| DELETE | `/api/cancel` | Отмена. Последняя бронь не снимает закрытие дня |
| POST | `/api/closed-days` | Админ: закрыть день `{ date, note?, notify? }`. Telegram только при `notify: true` |
| DELETE | `/api/closed-days` | Админ: открыть день `{ date }`. Без Telegram |
| GET | `/api/bookings/stats` | Часы и сессии за месяц `?month=YYYY-MM`. Без параметра — текущий месяц Москвы. admin / super_admin |
| GET | `/api/rent/me` | Свои переводы и, если человек в списке, прогресс целей без чужих имён. Не участник: `{ contributor: false }` |
| GET | `/api/rent/admin` | Цели, общий котёл месяца, доход и журнал платежей. admin / super_admin |
| POST | `/api/rent/admin/goals` | Новая цель `{ title, amountRubles, kind: permanent\|oneoff, openedMonth, main? }`. Прошлый месяц не меняется |
| PATCH | `/api/rent/admin/goals/:goalId` | Сумма, название или остановка. Аренду остановить нельзя |
| DELETE | `/api/rent/admin/goals/:goalId` | Удалить цель, которая ещё не вошла в прошлый месяц. Аренду не удаляет |
| POST | `/api/rent/admin/contributors` | Добавить участника `{ userId }`. Месячная сумма не назначается |
| DELETE | `/api/rent/admin/contributors/:userId` | Убрать из списка. `{ eraseHistory: true }` стирает его старые начисления, платежи котла не трогает |
| POST | `/api/rent/admin/payments` | Платёж в общий котёл: `{ month, amountRubles }` и либо `userId`, либо `payerName`. К цели не привязан. admin / super_admin |
| DELETE | `/api/rent/admin/income/:paymentId` | Удалить платёж котла. admin / super_admin |
| DELETE | `/api/rent/admin/charges/:userId/:month/payments/:paymentId` | Удалить старую отметку в начислении. Котёл пересчитывается |
| POST | `/api/rent/admin/reset` | Очистить журнал `{ confirm: true }`: платежи и участники. Цели остаются |
| POST | `/api/contact` | Письмо с главной без входа: `{ message, contact?, website? }`. Заполненное `website` — 201 без записи и без Telegram. Сначала MongoDB. При известном имени бота в ответе есть `telegramReplyUrl` |
| GET | `/api/contact/unread-count` | Только `{ unreadCount }`. Только `super_admin`. Для точки на `/app` и числа на плитке `/admin`, без тел писем |
| GET | `/api/contact` | Письма, новые сверху, и `unreadCount`. Только `super_admin` |
| POST | `/api/contact/:id/reply` | `{ text }`. Ответ гостю в Telegram через бота. Только `super_admin`. Без привязки Telegram — 409 |
| PATCH | `/api/contact/:id/read` | `{ read: true\|false }`. Только `super_admin` |
| DELETE | `/api/contact/:id` | Удалить письмо. Только `super_admin` |
| POST | `/api/telegram/webhook` | Обновления бота (если задан `TELEGRAM_WEBHOOK_SECRET`) |

Письмо с главной (`/` , кнопка «Написать») не показывает контакты владельца. Гость отправляет текст до 2000 символов и по желанию свой контакт до 200 (Telegram, почта или телефон). Скрытое поле `website`, если его заполнил бот, отвечает 201 и ничего не сохраняет. Лимит — 5 запросов в минуту с одного IP, счётчик в памяти процесса. Запись `ContactMessage` появляется в MongoDB до пинга. На письме хранится случайный `replyToken`; внутренний id в ссылку не попадает. Если имя бота известно, ответ `POST /api/contact` содержит `telegramReplyUrl` вида `https://t.me/<bot>?start=msg_<token>`. После «Сообщение отправлено» гость может открыть бота и нажать Start: чат привязывается к письму, чужой чат ту же ссылку не перехватывает. Пинг в Telegram идёт после сохранения и не задерживает ответ: ошибка, таймаут или пустой список получателей оставляют `telegramNotified: false` и HTTP 201. `telegramNotified: true` ставится только если хотя бы одна отправка прошла. Получатели — `telegram_id` пользователей `super_admin` и, если задан, `CONTACT_CHAT_ID`. Общий чат `STUDIO_CHAT_ID` эти письма не получает. `super_admin` отвечает из `/admin/messages` или свайпом по уведомлению бота: гость видит сообщение от бота, не личный аккаунт владельца. Продолжение гостя в том же чате снова делает письмо непрочитанным. Список, ответ, отметка прочитанного и удаление — только `super_admin`. Обычный `admin` получает 403. На `/admin` плитка «Сообщения» с числом непрочитанных есть только у `super_admin` и ведёт на `/admin/messages`. Точка на кнопке админки в `/app` берёт `GET /api/contact/unread-count`: в ответе только число, без текстов. Запрос делает только `super_admin`. Если он не удался, расписание всё равно открывается и точки нет.

Статистика броней (`/admin/bookings`) считает уже сохранённые слоты `Rehearsal`: час — один слот, сессия — подряд идущие часы одного типа в один день у одного человека. Месяц — календарь Москвы, та же дата, что у закрытого дня (полночь UTC календарного числа, не московская полночь и не сутки VPS). Типы, которые уже есть у слота (репетиция, запись, съёмка), входят в итог и в разбивку. Отменённый слот в документ не входит и в сводку тоже. Закрытый день сам по себе не бронь. Это не явка и не аренда: часы не меняют взнос. Новой коллекции, переменных окружения и миграции нет. Участник страницу не открывает, на `/app/rent` кнопки сводки нет. Админ открывает её с главной админки (`/admin`).

Аренда — цели студии и общий котёл платежей, не роль и не часы репетиций. Аренда — основная постоянная цель. Кроме неё можно завести другие: постоянные повторяются каждый месяц, разовые (например оборудование) держатся, пока котёл их не закроет, и незакрытый остаток переносится. Все платежи общие и к цели не привязаны: за месяц сначала закрывается аренда, потом остальные цели в порядке добавления. Что осталось — доход. Пока целей нет, пришедшие деньги доходом не называются. Список людей — участники, а не месячные доли: новое начисление при чтении не создаётся. Старая цель `RentTarget` при первом чтении копируется в цель «Аренда», сами документы не удаляются. Старые платежи в `RentCharge` остаются в журнале и входят в котёл своего месяца. Прошлый месяц свою сумму цели хранит. На `/admin/rent` видны полоски целей, доход и участники. Можно записать платёж, удалить его, добавить или остановить цель, убрать человека из списка и очистить журнал: платежи и участники удаляются, цели остаются. Коллекция `RentGoal` появляется при первом обращении, отдельный запуск миграции и новые переменные окружения не нужны. `RentRate` больше не читается. Оплаты онлайн и напоминаний в Telegram нет. Участник открывает `/app/rent` с расписания и видит прогресс целей без чужих имён и платежей. Админ открывает журнал с главной админки (`/admin` → `/admin/rent`). Список людей — `/admin/users`.

### Музыка

Гости слушают опубликованное без входа: каталог `/music`, альбом `/music/album/:slug`, плейлист `/music/playlist/:slug` и запись `/music/track/:slug`. Пока открыт любой из этих адресов, играет один общий плеер: переход между каталогом, подборкой и записью звук не останавливает, внизу держится мини-полоса. Та же полоса стоит на `/admin/music`: черновик качается с токеном и в публичный счётчик не пишется. Уход с `/music` или с `/admin/music` (главная, расписание, другие разделы админки) останавливает воспроизведение. Переход между гостевой музыкой и библиотекой админа тоже начинает новую сессию. Старый hex-адрес (`/music/album/:id`, `/music/playlist/:id`, `/music/:id`) отвечает 301 на slug и сохраняет query, в том числе `?from=share`. Slug — латиница из названия, один раз при публикации; правка названия его не меняет. Одинаковые имена внутри одного типа получают суффикс `-2`. Альбом и плейлист могут делить одну и ту же строку. Уже опубликованное без slug дописывается при старте API и при чтении каталога: отдельный запуск на VPS и новые переменные окружения не нужны. `GET /music/sitemap.xml` перечисляет главную, каталог и опубликованные страницы. `robots.txt` указывает на эту карту и закрывает `/admin`, `/app` и `/api`. Nginx уже проксирует весь префикс `/music`, новый location не нужен. Черновики, загрузка, правка, публикация и снятие — `admin` и `super_admin` (роли из `shared/roleLattice.ts`). Участник и гость получают 403 на запись и не видят черновик (404). В Mongo лежат название, авторы, описание, ключи объектов, slug и номер версии байтов. MP3 и обложка — в объектном хранилище.

Альбом или плейлист — отдельная коллекция с названием, описанием, обложкой, статусом и упорядоченным списком id. Запись может быть в одном альбоме и в нескольких плейлистах. Старые записи без подборки остаются как есть и на `/music` попадают в «Синглы», пока их не включат в опубликованный альбом или плейлист. Отдельная миграция базы не нужна.

Прослушивания считаются своим счётчиком, без рекламного блокатора. Браузер шлёт `POST /api/music/events`: `play_start` (звук реально пошёл), `play_complete` (около 90% или конец) и `share`. Скачивание (`download`) туда не принимается: его пишет сервер, когда `GET /api/music/tracks/:id/download` успешно отдал опубликованную запись или когда `GET /api/music/collections/:id/download` успешно отдал ZIP альбома (по событию на каждую запись в архиве). Черновик, 404 и ошибка сборки в счётчик не попадают. Если запись события не удалась, файл всё равно отдаётся. Повтор скачивания не схлопывается. В документе коллекции `music_events` лежат тип, id записи и контекст альбома или плейлиста, время, метка источника и случайный id сессии. У скачивания сессия случайная на каждый запрос, альбома и метки нет. Если участник студии в этот момент вошёл, пишется ещё его `userId`. IP и user-agent не сохраняются. Повтор того же прослушивания в ту же сессию в течение 30 минут схлопывается. Частота ограничена по IP в памяти процесса (60 запросов в минуту). `STEALTH_MODE` этот маршрут не закрывает. Сводка `GET /api/music/admin/stats` — `admin` и `super_admin`. Экран — `/admin/stats`, его открывают те же роли. Период: `7d` (по умолчанию, семь календарных суток Москвы, включая сегодня), `30d`, `month` с `month=YYYY-MM` (календарный месяц Москвы; без `month` — текущий) или `all`. В ответе итог, шкала по дням или месяцам, источники прослушиваний (`play_start`; пустая метка — заход без `from`) и строки записей. Индексы объявлены на модели и создаются Mongoose при старте API, руками их строить не нужно. Новых переменных окружения и миграции нет. Те же три имени прослушивания уходят в счётчик Яндекс Метрики `98668551` вызовом `reachGoal` (JavaScript-события). Цели `play_start`, `play_complete` и `share` нужно завести в консоли Метрики, иначе вызовы не появятся в отчёте целей. Скачивание в Метрику не отправляется.

| Method | Path | Назначение |
|--------|------|------------|
| POST | `/api/music/events` | Анонимное событие `play_start`, `play_complete` или `share`. Без входа. Черновик — 404. `download` — 400 |
| GET | `/api/music/admin/stats` | Сводка музыки за `7d`, `30d`, `month` или `all`. admin / super_admin |
| GET | `/api/music/catalog` | Опубликованные альбомы и плейлисты и синглы без подборки |
| GET | `/api/music/collections/:id` | Подборка по id или slug. Для slug — `?type=album` или `?type=playlist`. Черновик — 404, кроме admin и super_admin |
| GET | `/api/music/collections/:id/cover` | Обложка подборки. `?v=` — кэш на год, без `v` — перепроверка |
| GET | `/api/music/collections/:id/thumb` | Квадрат 128px для списка. Собирается из сохранённой обложки, в том числе старой. Кэш как у обложки |
| GET | `/api/music/collections/:id/display` | WebP героя страницы. `w=960` или `w=1200`, без `w` — 960. Чужой `w` — 400. Кэш как у обложки |
| GET | `/api/music/collections/:id/og.jpg` | JPEG 1200×630 для og:image. Только опубликованная подборка с обложкой. Кэш как у обложки |
| GET | `/api/music/collections/:id/download` | ZIP опубликованного альбома (id или slug). Только опубликованные записи с файлом, в порядке альбома, метод store. Черновик, плейлист и пустой альбом — 404. Кэш `private, no-store`. Успех пишет `download` на каждую запись |
| GET | `/api/music/admin/collections` | Все подборки, включая черновики |
| POST | `/api/music/admin/collections` | Черновик: JSON `type` (`album` или `playlist`), `title`, `description` |
| PATCH | `/api/music/admin/collections/:id` | Название, описание, файл `cover` |
| PUT | `/api/music/admin/collections/:id/tracks` | JSON `{ trackIds }` — состав и порядок |
| POST | `/api/music/admin/collections/:id/publish` | Публикация подборки |
| POST | `/api/music/admin/collections/:id/unpublish` | Снова черновик |
| DELETE | `/api/music/admin/collections/:id` | Удалить подборку и обложку, записи остаются |
| GET | `/api/music/tracks` | Опубликованные записи |
| GET | `/api/music/tracks/:id` | Одна опубликованная по id или slug; черновик — admin и super_admin |
| GET | `/api/music/tracks/:id/audio` | MP3, заголовок `Range`. `?v=` — кэш на год, без `v` — перепроверка |
| GET | `/api/music/tracks/:id/download` | MP3 вложением с ID3v2 по текущим полям. Кэш `private, no-store`. Черновик — 404, кроме admin и super_admin. Успех опубликованной записи пишет `download` |
| GET | `/api/music/tracks/:id/cover` | Обложка, если есть. Кэш как у MP3 |
| GET | `/api/music/tracks/:id/thumb` | Квадрат 128px для списка. Собирается из сохранённой обложки, в том числе старой. Кэш как у обложки |
| GET | `/api/music/tracks/:id/display` | WebP для плеера, когда у записи свой кадр. `w` как у подборки. Кэш как у обложки |
| GET | `/api/music/tracks/:id/og.jpg` | JPEG 1200×630 для og:image записи. Только опубликованная запись с обложкой. Кэш как у обложки |
| GET | `/api/music/admin/tracks` | Все записи, включая черновики |
| POST | `/api/music/tracks` | Черновик: поля `title`, `credits`, `description`, необязательный `albumId`, файл `audio`, необязательный `cover` |
| PATCH | `/api/music/tracks/:id` | Правка текста, файлов и, если передано поле `albumId`, альбома |
| POST | `/api/music/tracks/:id/publish` | Публикация |
| POST | `/api/music/tracks/:id/unpublish` | Снова черновик |
| DELETE | `/api/music/tracks/:id` | Удалить запись и файлы |

Лимиты: MP3 до 30 МБ, обложка JPEG/PNG/WebP до 2 МБ. Имя файла пользователя в ключ не попадает. Первая загрузка лежит в `audio.mp3` и `cover.jpg|png|webp`. Замена пишет новые байты в отдельный ключ (`audio.{версия}.mp3`, `cover.{версия}.jpg|png|webp`) и в тот же документ: id записи и подборки не меняются, статистика прослушиваний остаётся. Предыдущий объект удаляется только после успешного сохранения номера версии. Если база не сохранилась, прежний ключ и прежний `?v=` продолжают отдавать прежний файл. В ответе карточки есть `audioVersion` и `coverVersion` (у подборки только `coverVersion`). Старый документ без поля читается как 0, отдельная миграция не нужна. Клиент добавляет `?v=` к URL обложки, кадра страницы, превью списка, MP3 и `og.jpg`. Опубликованный ответ с `?v=` кэшируется на год. Без `v` — `max-age=0, must-revalidate`. Черновик по-прежнему `private, no-store`.

Скачивание — `GET /api/music/tracks/:id/download`. Гость получает опубликованную запись, admin и super_admin — ещё и черновик. В файл вписывается ID3v2.3 без флага unsynchronisation (UTF-16, размер кадра равен телу в файле): название, строка «кто играет», обложка и, если запись в видимом альбоме, его название и номер дорожки среди опубликованных. Своя обложка важнее. Если своей нет, берётся кадр подборки из `?from=` — той, что стоит в строке списка, — но только когда запись в неё входит и гостю её можно видеть. Иначе берётся обложка альбома. WebP для плееров переводится в JPEG. Нет кадра или он не читается — теги без картинки, ответ всё равно 200. Старый ID3v2 в начале и ID3v1 в конце исходного MP3 снимаются, кадры MPEG после тега не переписываются. Поток `/audio` не меняется и прослушивание не пишет. Успешная отдача опубликованной записи добавляет в `music_events` событие `download`: черновик админа, отсутствующий файл и ошибка сборки не считаются, а сбой записи события не отменяет файл. Ответ не кэшируется (`private, no-store`), теги собираются при отдаче, отдельного объекта в хранилище нет. Имя в `Content-Disposition` — ASCII `filename` и `filename*` по RFC 5987, чтобы кириллица не потерялась. Новых переменных окружения нет. На `/music` кнопка есть у сингла и в шапке записи, на альбоме и плейлисте — в каждой строке. У альбома в шапке, рядом с «Поделиться», есть ещё «Скачать альбом», если в нём есть опубликованные записи. У плейлиста этой кнопки нет.

Альбом целиком — `GET /api/music/collections/:id/download`. Гость получает ZIP только опубликованного альбома; черновик, снятый с публикации альбом, плейлист и неизвестный id отвечают 404 и админу тоже. В архив входят опубликованные записи в порядке альбома, у которых в хранилище есть MP3. Если таких нет — 404. Каждый файл собирает тот же код, что одиночное скачивание без `?from=`: ID3v2.3 UTF-16, название, исполнитель, альбом, номер среди опубликованных и обложка (своя, иначе обложка альбома). Сжатие не используется (метод store): MP3 уже сжат. Имена внутри — `01 - Название.mp3`. Ответ `application/zip`, `Content-Disposition` как у записи, но с `.zip`. Временные MP3 удаляются, когда ответ дописан, клиент отключился или сборка упала. Одновременно собирается один архив; с одного IP — не больше 6 запросов в минуту. Оба предела в памяти процесса. Успешная отдача пишет по событию `download` на каждую запись в архиве, с теми же полями, что одиночное скачивание (`albumId` и метки нет), поэтому `/admin/stats` считает их вместе. Обрыв и ошибка сборки событие не пишут. Новых пакетов, переменных окружения и действий на VPS нет: `ffmpeg` для архива не нужен, теги пишет тот же код, что и для одного MP3.

При загрузке и замене обложка, которую удалось открыть, сохраняется JPEG с длинной стороной не больше 1200px и качеством 80. Мелкий файл, который от этого только тяжелеет, и файл с битой сигнатурой остаются как пришли. Ключ по-прежнему `cover.jpg` или `cover.{версия}.jpg`, если результат — JPEG. Строки списка (44px на публичной странице и в админке) берут `/thumb`: квадрат до 128px, JPEG качества 70, собранный из уже лежащего объекта. Старую полную обложку переписывать не нужно. Превью кэшируется в памяти процесса по ключу и `coverVersion`; отдельного объекта в хранилище и новых переменных окружения нет. Карточка альбома в каталоге и предпросмотр в админке по-прежнему берут полный `/cover`. Крупный кадр на странице альбома или плейлиста и обложка плеера на публичных страницах (она же картинка на экране блокировки) берут `/display`: WebP качества 75. Сторона 960px, если колонке страницы хватает её на текущей плотности, и 1200px, если нет — это потолок сохранённого JPEG. Кадр собирается при отдаче из уже лежащего файла и кэшируется в памяти процесса, отдельного объекта и переменных окружения нет. `GET /api/music/collections/:id` добавляет `coverDigest` (sha256 сохранённых байтов или null) подборке и каждой записи. Если digest записи совпал с подборкой, плеер использует тот же URL, что герой, и браузер не качает копию. Полный `/cover`, `/thumb`, `/og.jpg` и `/og-share.jpg` остаются как были: превью шаринга по-прежнему JPEG 1200×630. У `GET /api/music/tracks/:id/cover` имя файла в Content-Disposition — `cover.jpg` (png или webp по типу), а не `audio.mp3`.

| Переменная | Смысл |
|------------|--------|
| `OBJECT_STORAGE_DRIVER` | `s3`, `local` или `none`. В `NODE_ENV=production` пустое значение значит «не настроено». Вне production пустое значение — временный локальный каталог. |
| `OBJECT_STORAGE_LOCAL_DIR` | Каталог для `local`. Иначе системный temp. |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Обязательны для `s3`. Без них драйвер не включается. |
| `S3_ENDPOINT` | Адрес совместимого API, если это не AWS. |
| `S3_REGION` | По умолчанию `us-east-1`. |
| `S3_FORCE_PATH_STYLE` | `true` для MinIO и части совместимых сервисов. |

Бакет остаётся приватным: файлы отдаёт API после проверки, опубликована запись или нет.

### Deprecated (совместимость)

- `POST /api/users/register` → `POST /api/auth/providers/telegram/register`
- `GET /api/users/info` → `GET /api/auth/session`

## Telegram-бот

На VPS в РФ исходящий доступ к `api.telegram.org` часто таймаутится. Тогда:

1. Cloudflare Worker из [deploy/cloudflare-telegram-proxy.js](deploy/cloudflare-telegram-proxy.js) → `TELEGRAM_API_ROOT`
2. `TELEGRAM_WEBHOOK_SECRET` — Telegram шлёт обновления на `POST /api/telegram/webhook`
3. Команды в чате студии (`STUDIO_CHAT_ID`): `/today`, `/tomorrow`, `/free`, `/help`. В общем чате слоты без имени того, кто забронировал. В личке ещё `/my` (только свои брони) и `/start`. Админ: `/chatid`. О брони и отмене бот пишет только админам в личный чат, в общий чат эти сообщения не дублирует.

Подробности: [docs/VPS.md](docs/VPS.md).

## WebSocket

- Путь: `/ws`
- События: `booking_update`, `booking_cancel` (payload: `date`, `hours`, `timestamp`); `users_update` (payload: `reason` — регистрация/инвайт/роль/удаление, админка перезагружает список)

## Сборка и деплой

**Сервер (локально):**

```bash
cd server && npm run build
node dist/index.cjs
```

**Клиент (локально):**

```bash
npm run build
```

Статика из `dist/` раздаётся веб-сервером. Папка `dist/` в `.gitignore`.

**Продакшен:** на push в `main` / `master` после зелёных тестов GitHub Actions выкладывает клиент и API на VPS (symlink `current`, systemd `tuleneva-api`). Секреты только в `/etc/tuleneva/api.env` на сервере и в GitHub Secrets (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`). Шаблоны и скрипт релиза — каталог `deploy/`. Конфиг Nginx CD не копирует: `X-Forwarded-For` и `location /music` правят на сервере вручную.

Шаг CI **Check production requires** (job `server` в `.github/workflows/test.yml`) после сборки `server/dist/index.cjs` делает `npm ci --omit=dev` во временный каталог и проверяет, что каждый `require` бандла оттуда резолвится. Пакет, который сервер или `shared/` импортирует в рантайме, должен лежать в `dependencies` файла `server/package.json`, не только в devDependencies и не только в корневом `package.json`. Встроенный модуль Node в npm-зависимости не добавляют.

Полный чеклист нового сервера и CD: [docs/VPS.md](docs/VPS.md). Бэкап Mongo: `server/scripts/backup-mongo.sh`.

Открытые задачи: [docs/NEXT.md](docs/NEXT.md). Чеклист VPS: [docs/VPS.md](docs/VPS.md).

## Структура проекта

```
tuleneva/
├── server/
│   ├── app.ts              # createApp() — Express без listen/bot.launch
│   ├── index.ts            # bootstrap: Mongo, Telegraf, WebSocket
│   ├── auth/               # authRoutes, providers, inviteService, rateLimit
│   ├── booking/            # createBooking — book/cancel/day/month
│   ├── music/              # каталог, события, публикация
│   ├── notifications/      # личные уведомления админам в Telegram
│   ├── contact/            # письма с главной и пинг super_admin
│   ├── rent/               # журнал целей и общий котёл
│   ├── users/              # админские маршруты /api/users
│   ├── storage/            # local / S3, ключи объектов
│   ├── seo/                # HTML /music и JPEG Open Graph
│   ├── realtime/           # createBroadcast — publish /ws
│   ├── scripts/            # дамп Mongo, архив медиа, проверка prod-require
│   ├── telegram/           # createBot, команды расписания
│   ├── models/
│   ├── dist/index.cjs      # esbuild-бандл для VPS
│   └── test/               # unit, contracts, integration
├── src/
│   ├── api/
│   ├── auth/
│   ├── contexts/
│   ├── pages/              # расписание, админка, публичная музыка
│   ├── music/              # события плеера и обложки
│   ├── theme/              # тема MUI
│   ├── telegram/
│   └── utils/              # rolePermissions
├── shared/
│   ├── contracts/          # Zod-схемы API
│   ├── roleLattice.ts      # решётка ролей (server + client)
│   ├── studioHours.ts      # часы студии и «слот в прошлом»
│   ├── bookingStats.ts     # сводка броней за месяц Москвы
│   ├── rentLedger.ts       # цели студии и общий котёл
│   ├── musicSlug.ts        # публичные адреса музыки
│   ├── musicListen.ts      # события прослушивания
│   ├── musicDownload.ts    # имя и query скачиваемого MP3
│   ├── coverPage.ts        # ширины кадра обложки
│   ├── pageMetaHtml.ts     # title, meta и Open Graph
│   └── test/               # roleMatrix для server + client
├── deploy/                 # remote-release.sh, systemd, nginx, cloudflare-telegram-proxy.js
├── e2e/                    # Playwright (CI этот шаг не запускает)
├── scripts/
│   └── generate-qr.mjs     # макет QR и логотипа
├── docs/
├── AGENTS.md               # правила для агентов
└── README.md
```
