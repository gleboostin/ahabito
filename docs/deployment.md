# Размещение Ahabito

Основной адрес: **https://ahabito-math.pages.dev/**. Проект Cloudflare Pages: `ahabito-math`, production-ветка: `main`, публикация через Direct Upload. Исходники интерфейса находятся в `dist/`, сборка — в `build/`, API — в `functions/` и `server/`. Исходный код открыт в репозитории `gleboostin/ahabito`. Git push сам по себе публикацию не запускает.

## Локальный запуск

Нужен Node.js 24. После клонирования выполните `npm ci`.

| Команда | Адрес | Что запускается |
| --- | --- | --- |
| `npm start` | `http://127.0.0.1:4173` | Интерфейс из `dist/`, без API и D1. |
| `npm run build`, затем `npm run preview` | `http://127.0.0.1:4174` | Сборка и кэш статических файлов, без API. |
| `npm run dev:pages` | `http://localhost:4180` | Сборка, Pages Functions и локальная D1. |

Первый запуск с API:

```sh
cp .env.example .dev.vars
npm run db:migrate:local
npm run dev:pages
```

Миграция и сервер используют локальное состояние `.wrangler/state/`, без доступа к удалённым базам. Не меняйте `--persist-to` только у одной из команд. `.dev.vars` исключён из Git; шаблон оставляет секреты пустыми и парольный вход выключенным. Заполняйте только настройки провайдеров для локального тестирования.

Открывайте именно `http://localhost:4180`: origin должен совпадать с `APP_ORIGIN`, иначе изменения получат `403 origin_rejected`. Для своего HTTPS-сертификата можно передать `--local-protocol=https` и поменять локальный `APP_ORIGIN`. Secure-сессии не следует проверять через произвольный HTTP-адрес локальной сети. После изменений `dist/` повторите `npm run build`; Wrangler наблюдает за серверным кодом. [Локальные Pages Functions](https://developers.cloudflare.com/pages/functions/local-development/), [локальная D1](https://developers.cloudflare.com/d1/best-practices/local-development/)

`npm start` и `npm run preview` возвращают 404 на `/api/*`. Они подходят для гостевого обучения и визуальной проверки, но не проверяют аккаунты, администрирование или синхронизацию.

## Окружения и миграции

Источник настройки — локальный `wrangler.toml`, скопированный из `wrangler.example.toml` (сам `wrangler.toml` не хранится в Git), включая `compatibility_date`, `nodejs_compat`, bindings `ACCOUNTS_DB` и `CHAT_FILES` и отдельные origin:

| Окружение | Конфигурация | База | Origin |
| --- | --- | --- | --- |
| Локальное | Верхний уровень | Локальная копия `.wrangler/state/` | `http://localhost:4180` |
| Preview | `env.preview` | `ahabito-accounts-preview` | `https://accounts-preview.ahabito-math.pages.dev` |
| Production | `env.production` | `ahabito-accounts` | `https://ahabito-math.pages.dev` |

Личные вложения хранятся в приватном R2 bucket `ahabito-chat-files`, подключённом к preview и production. Публичный доступ и custom domain не включаются. Получение файла проходит через авторизованный API, который проверяет, что пользователь участвует в переписке. Локальная разработка использует локальную эмуляцию R2. Форматы и ограничения описаны в [chat-attachments.md](chat-attachments.md).

Не подключайте production-базу к preview. Удалённые миграции выполняются отдельно:

```sh
npm run db:migrate:preview
npm run db:migrate:production
```

Обе команды содержат `--remote` и изменяют выбранную базу. Проверьте имя базы и окружение перед подтверждением. Применённые миграции повторно не исполняются; новую схему оформляйте новой миграцией. Перед production-изменением проверьте миграцию на preview и доступность восстановления D1. Публикация приложения сама миграции не запускает. [Миграции D1](https://developers.cloudflare.com/d1/reference/migrations/)

## Провайдеры и секреты

Полный контракт — в [accounts.md](accounts.md). Настройки разделяются по окружениям:

- Telegram: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME`.
- Никнейм и пароль: `PASSWORD_KDF_URL="https://<project-ref>.supabase.co/functions/v1/ahabito-kdf"`, секреты `PASSWORD_PEPPER` и `KDF_SERVICE_KEY`. Это два разных случайных 32-байтных значения в base64url без padding. Pepper хранится только в Cloudflare, ключ транспорта — в Cloudflare и Supabase. `PASSWORD_AUTH_ENABLED="true"` включает вход после проверки сервиса и CPU.
- Google, почтовые коды и подтверждение через Telegram отключены. Старые аккаунты остаются в D1; никнейм и пароль можно добавить в существующей авторизованной сессии.

`.dev.vars` не загружается как удалённый набор секретов. В панели Pages выбирайте нужное окружение для каждого значения. Не помещайте секреты в `dist/`, Git, параметры команд или журналы. Для production Telegram-секретов доступен интерактивный ввод:

```sh
npx --yes wrangler@4.153.0 pages secret put TELEGRAM_BOT_TOKEN --project-name ahabito-math
npx --yes wrangler@4.153.0 pages secret put TELEGRAM_WEBHOOK_SECRET --project-name ahabito-math
```

У `pages secret put` в закреплённой версии нет `--env`; раздельные preview-секреты задавайте через выбор окружения в панели Pages. Настройки должны попасть в новое развёртывание. Все новые аккаунты — ученики; администратора назначают отдельно по проверенному серверному user ID, как описано в [accounts.md](accounts.md#granting-administrator-access).

## Проверка и публикация

```sh
npm test
npm run db:migrate:preview
npm run deploy:preview
# После проверки preview и необходимых production-миграций:
npm run deploy:pages
```

Команды публикации собирают `build/` и Functions через Wrangler 4.153.0. `deploy:preview` использует ветку `accounts-preview`; `deploy:pages` — `main` и соответствующее окружение `wrangler.toml`. Открывайте preview по стабильному адресу из таблицы: случайный URL развёртывания имеет другой origin и не подходит для изменения данных при фиксированном `APP_ORIGIN`.

Проверьте `/api/auth/session`, регистрацию и вход по никнейму, неправильный пароль, выход, добавление пароля старому аккаунту, сохранение после перезагрузки и на другом устройстве, конфликт версий, редактор администратора и запрет этого API ученику. Примените все ожидающие миграции в целевом окружении перед публикацией новых обработчиков. Политика статического кэша — в [production-performance.md](production-performance.md).

Если Cloudflare-авторизация истекла, используйте `wrangler login --use-keyring` с разрешениями для нужных операций; D1 требует прав на базы помимо Pages. При нескольких аккаунтах задайте `CLOUDFLARE_ACCOUNT_ID`. Команды подготовки не меняют тариф и не покупают домен.

## Квоты и CPU

`dist/_routes.json` направляет в Functions **все `/api/*`**: сессии, прогресс, объяснения и webhook расходуют квоты Workers, а запросы к базе — D1. Статические файлы обслуживаются отдельно. Pages Functions используют те же тарифные включения, что Workers: опубликованный Free-лимит — 10 мс CPU на HTTP-вызов и 100 000 запросов в сутки. [Тарифы Workers и Pages Functions](https://developers.cloudflare.com/workers/platform/pricing/), [квоты D1](https://developers.cloudflare.com/d1/platform/pricing/)

Удалённые проверки scrypt и настоящего входа завершились с `outcome: ok`, но показали **223–247 мс CPU**. Это подтверждает работу алгоритма и API в проверенных вызовах; такая стоимость превышает опубликованные 10 мс. Cloudflare допускает отдельные превышения за счёт запаса изолята и останавливает запросы при устойчивом превышении. Отдельный увеличенный CPU-лимит Pages или исключение для native crypto в официальных документах не подтверждены. Панель аккаунта проверена: действует Workers Free с лимитом 10 мс. Успешные разовые вызовы не доказывают устойчивую работу паролей на этом плане. [CPU time и допуски](https://developers.cloudflare.com/workers/platform/limits/#cpu-time)

Владелец выбрал бесплатное размещение: scrypt вынесен в отдельную Supabase Edge Function, а аккаунты, сессии и данные остаются в D1. Отдельные Free-проекты production и preview созданы; обе размещённые функции прошли проверки известных результатов scrypt и отклонения повреждённых, просроченных и неподписанных запросов. Измерения CPU/памяти и настоящий вход через Pages остаются отдельными проверками перед включением. Протокол шифрует запрос и ответ, передаёт только prehash с солью, не передаёт исходный пароль и не использует слабый или локальный fallback. [Проекты и порядок настройки Supabase](accounts.md#supabase-password-service-setup)

До проверки KDF и фактического CPU оставшихся Cloudflare-обработчиков сохраняйте пароли выключенными; действующие сессии и гостевое обучение от этого флага не зависят. Supabase Free имеет свои квоты и может приостановить малоактивный проект; в этот период парольные операции возвращают ошибку. Параметры scrypt не снижаются, платный тариф не подключается. Длинные журналы учебных действий также могут быть дороже обычного сохранения; ограничения размера и частоты не ограничивают стоимость одного корректного журнала.

## Telegram-бот и данные

Бот: **https://t.me/Ahabito_bot**. Webhook: `https://ahabito-math.pages.dev/api/telegram`. Он принимает POST с JSON и правильным `X-Telegram-Bot-Api-Secret-Token`, обрабатывает личные сообщения и callback-кнопки. Бот открывает Mini App. Создание и подтверждение аккаунтов через сообщения или `initData` отключено; внутри приложения используются никнейм и пароль. Бот не отправляет рассылок или мотивационных напоминаний.

При замене webhook-секрета обновите `setWebhook` с тем же `secret_token`, правильным URL, `allowed_updates: ["message", "callback_query"]` и `max_connections: 1`. Не удаляйте ожидающие обновления без причины. Меню Mini App задаётся через `setChatMenuButton`, Main Mini App — через BotFather. Не направляйте production webhook на локальную копию. Повторная доставка ответов подавляется в памяти тёплого обработчика; долговременная однократность сообщений не обещается.

Гостевые результаты остаются в `localStorage` данного адреса. После подтверждённого входа прогресс принадлежит серверному пользователю, сохраняется в D1 и имеет отдельную локальную копию. Гостевой перенос выполняется явно. Идентификатор Telegram не используется для автоматического входа или связывания аккаунтов.
