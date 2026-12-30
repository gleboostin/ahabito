# Ahabito

Учебное веб-приложение по алгебре и геометрии для 7–11 классов на русском языке: уроки из шести этапов, генераторы вариантов задач, входная диагностика, персональный маршрут по необходимым основам, интервальные повторения и учебный чат. Работает в браузере и как Telegram Mini App.

*An open-source Russian-language math tutor for grades 7–11: six-stage lessons, generated exercise variants, adaptive diagnostics, spaced review and an AI study chat.*

[![Application checks](https://github.com/gleboostin/ahabito/actions/workflows/checks.yml/badge.svg)](https://github.com/gleboostin/ahabito/actions/workflows/checks.yml)

## Возможности

- **Уроки из шести этапов:** теория → 4 простых упражнения → разбор ошибок → 4 самостоятельных задания с вводом ответа → 3 вопроса по памяти → итог.
- **Генераторы вариантов:** у каждой темы не меньше 20 разных условий. Ответы проверяет ограниченный математический модуль, введённый код он не исполняет.
- **Чертежи:** у геометрических задач собственные SVG-схемы, включая стереометрию.
- **Диагностика и маршрут:** короткий входной тест (до 6 вопросов) и граф из 39 навыков. Пробелы ведут к конкретным урокам-основам из младших классов.
- **Повторение:** проверка прошлой темы перед новым уроком и интервалы 1, 3, 7, 14, 30, 60, 120 дней.
- **Аккаунты:** гостевой режим и синхронизация прогресса. Есть личные сообщения с приватными вложениями и административный раздел.
- **Учебный чат** на любой OpenAI-совместимой модели, с материалами текущего урока в запросе.
- **Доступность:** клавиатура, reduced-motion, тёмная тема, мобильная навигация.

Подробное поведение и границы версии описаны в [docs/features.md](docs/features.md).

## Быстрый старт

Нужен Node.js 24: версия указана в `.nvmrc`, сервер использует встроенный `node:sqlite`.

```sh
git clone https://github.com/gleboostin/ahabito.git && cd ahabito
npm ci
npm run dev
```

Откройте http://127.0.0.1:4173. `npm run dev` устанавливает демо-пакет контента, собирает фронтенд и запускает сервер с API. При первом запуске создаётся локальная база `tmp/ahabito.sqlite`, применяются миграции и загружаются базовые данные. Переменные окружения не обязательны. Чтобы включить чат, вход через Google и другие функции, скопируйте `.env.example` в `.env` и раскомментируйте нужное.

Другие режимы:

| Команда | Что делает |
|---|---|
| `npm run preview` | статическая сборка без API на http://127.0.0.1:4174 |
| `npm run dev:pages` | приложение с Cloudflare Pages Functions и локальной D1 на http://localhost:4180 (см. [deployment.md](docs/deployment.md)) |
| `npm start` | продакшен-сервер (Railway) |

## Архитектура

```mermaid
flowchart LR
  subgraph Content["Пакет контента"]
    demo["content/demo<br/>(публичный, 12 уроков)"]
    local["CONTENT_PACK<br/>(локальная папка)"]
    repo["CONTENT_PACK_REPO<br/>(приватный GitHub)"]
  end
  loader["scripts/content-pack.mjs<br/>проверка через zod"]
  demo --> loader
  local --> loader
  repo -->|fetch-content-pack.mjs| loader
  loader --> pack["dist/pack/"]

  subgraph Client["Браузер / Telegram Mini App"]
    ui["dist/*.js<br/>ES-модули, острова React"]
  end
  pack --> ui
  ui -->|esbuild| build["build/"]

  build --> node["server.mjs<br/>Node 24"]
  node --> api["server/<br/>API, аккаунты, маршрут, чат"]
  api --> sqlite[("SQLite<br/>node:sqlite")]
  api --> ai["OpenAI-совместимый API"]
  build --> pages["functions/<br/>Cloudflare Pages"]
  pages --> api
  pages --> d1[("Cloudflare D1")]
  bot["bot/<br/>Telegram webhook"] --> api
```

| Папка | Назначение |
|---|---|
| `dist/` | исходники фронтенда: ES-модули без сборщика в разработке; `dist/pack/` создаётся загрузчиком |
| `server/`, `server.mjs` | API, аккаунты, синхронизация, адаптивный движок, учебный чат, администрирование |
| `functions/`, `migrations/` | Cloudflare Pages Functions и миграции D1/SQLite |
| `bot/` | Telegram-бот и проверка webhook |
| `content/demo/` | публичный демо-пакет контента |
| `scripts/` | сборка, загрузка пакета контента, локальный запуск, импорт курсов |
| `tests/`, `tests-visual/` | модульные тесты (`node --test`) и визуальные проверки Playwright |
| `docs/` | архитектура, развёртывание, методика уроков |

## Пакет контента (`CONTENT_PACK`)

Код приложения и учебные материалы разделены. Уроки, повторения, объяснения, вводные тексты, вопросы для повторения и примеры приходят из пакета контента. Перед `test`, `build`, `preview`, `start:prod` и `test:visual` загрузчик проверяет пакет и копирует его в `dist/pack/`. Эта папка не попадает в Git.

Источник выбирается по первому совпадению:

1. `CONTENT_PACK`: локальная папка, например `CONTENT_PACK=../ahabito-content npm test`.
2. `CONTENT_PACK_REPO` + `CONTENT_PACK_TOKEN` (+ необязательный `CONTENT_PACK_REF`): репозиторий GitHub. Он скачивается в `.content-pack/` при сборке и запуске и обновляется, только если сменился коммит. Если GitHub недоступен, используется последняя скачанная копия.
3. Иначе `content/demo/`. На Railway без настроенного пакета сборка останавливается, чтобы продакшен случайно не показал демо. Явный `CONTENT_PACK=content/demo` разрешает демо.

Пакет — это папка с `manifest.json` (`name`, `version`, `schemaVersion: 1`) и `modules/index.js`. Модуль экспортирует `lessons`, `reviews`, `guides`, `copy`, `introductions`, `recapSelections`, `notebookExamples`, `textbooks`. Необязательные `tests/` и `docs/` запускаются командой `npm run test:pack`. Формат и проверки описаны в [scripts/content-pack.mjs](scripts/content-pack.mjs) и [docs/directions.md](docs/directions.md). Публичный демо-пакет содержит 12 авторских уроков, написанных с нуля, под лицензией CC BY-SA 4.0. Полный курс подключается отдельным приватным пакетом того же формата.

## Тесты

```sh
npm test                     # модульные тесты на активном пакете (по умолчанию демо)
npm run typecheck:adaptive   # проверка типов адаптивного движка
npm run build                # продакшен-сборка в build/
npm run test:visual          # Playwright: страницы в светлой и тёмной теме, три размера экрана
```

Для `test:visual` нужен браузер: `npx playwright install chromium`. Можно указать уже установленный Chromium через `PW_EXECUTABLE_PATH`. С полным пакетом: `CONTENT_PACK=../ahabito-content npm test`, затем `npm run test:pack`. CI гоняет `npm test`, сборку и визуальные проверки на каждом pull request.

## Развёртывание

- **Railway:** [инструкция по выпуску](docs/railway-release.md): Persistent Volume, резервные копии, импорт курсов, переменные `CONTENT_PACK_*`.
- **Cloudflare Pages + D1:** [публикация и обновления](docs/deployment.md), [аккаунты и вход](docs/accounts.md).
- **Эксплуатация:** [границы бэкенда](docs/backend.md), [безопасность и восстановление](docs/security-operations.md), [производительность сборки](docs/production-performance.md).

Все переменные окружения с пояснениями собраны в [.env.example](.env.example).

## Документация

[Методика уроков](docs/learning-method.md) · [Устройство урока](docs/learning-flow-v2.md) · [Диагностика и маршрут](docs/adaptive-learning.md) · [Адаптивный движок](docs/adaptive-engine.md) · [Учебный чат](docs/tutor.md) · [Основа учебной платформы](docs/learning-platform-foundation.md) · [UX/UI-бриф](docs/design/uxui-brief.md)

## Команда

- [@gleboostin](https://github.com/gleboostin) — автор и разработчик
- [@Imranqsl212](https://github.com/Imranqsl212) — разработчик

## Участие

Мы рады issue и pull request. Перед началом прочитайте [CONTRIBUTING.md](CONTRIBUTING.md) и [правила сообщества](CODE_OF_CONDUCT.md). Об уязвимостях сообщайте приватно, порядок описан в [SECURITY.md](SECURITY.md).

## Лицензия

- Код: [MIT](LICENSE).
- Демо-контент в `content/demo/`: [CC BY-SA 4.0](content/demo/LICENSE.md).
- Шрифт Manrope: SIL Open Font License, текст лицензии в `dist/assets/OFL-Manrope.txt`.
