# Ahabito на Railway

## Перед push

На сервисе Ahabito в production проверены репозиторий проекта и ветка деплоя, Railpack, одна реплика и существующий Persistent Volume на /data. На момент проверки размер тома был 500 МБ. Перед публикацией проверь параметры в настройках сервиса Railway (**Service → Settings**).

| Настройка | Значение |
| --- | --- |
| Source | Репозиторий проекта и ветка, из которой Railway деплоит production |
| Volume и реплики | Сохранить существующий том /data и одну реплику. Оставить место под рабочую БД, пять сохранённых копий и одну создаваемую. |
| DATABASE_PATH | /data/ahabito.sqlite, если это путь к существующему файлу. По умолчанию проект подставляет имя ahabito.sqlite в RAILWAY_VOLUME_MOUNT_PATH. |
| ALLOW_SQLITE_BOOTSTRAP | Для production с существующей БД оставить пустым. true предназначен для первого запуска на новом томе. |
| RAILPACK_NODE_VERSION | 24 |
| Build Command | npm run build |
| Start Command | npm run start:prod, либо оставить npm start, которое вызывает ту же команду. |
| Pre-deploy Command | Пусто. Railway монтирует том при старте сервиса. |
| Healthcheck Path | /healthz, таймаут 300 секунд. Сервис начинает отвечать после подготовки БД. |
| PORT и публичный адрес | Использовать PORT от Railway. Сейчас домен направлен на 8080. Если нужен явный APP_ORIGIN, укажи https://ahabito-production.up.railway.app или фактический основной домен. |

### Пакет контента

Полный курс не хранится в этом репозитории. Railway скачивает его из приватного репозитория при сборке (`prebuild`) и при старте (`prestart:prod`):

| Переменная | Значение |
| --- | --- |
| CONTENT_PACK_REPO | owner/ahabito-content |
| CONTENT_PACK_TOKEN | Fine-grained token GitHub только для этого репозитория, права **Contents: Read-only**. Хранить только в Railway Variables. |
| CONTENT_PACK_REF | Необязательно: ветка, тег или коммит. По умолчанию main. Для воспроизводимого выпуска укажи тег. |

Пакет попадает в `.content-pack/` и перекачивается, только если ref указывает на новый коммит. Если при старте GitHub недоступен, используется копия, скачанная при сборке. Если на Railway не заданы ни `CONTENT_PACK`, ни `CONTENT_PACK_REPO`, сборка останавливается с ошибкой «no content pack configured on Railway»: так production не покажет демо-уроки вместо курса. `CONTENT_PACK=content/demo` разворачивает демо намеренно. В логах сборки ожидается `content pack: downloaded owner/ahabito-content@<коммит>` и `installed, N lessons`.

Сохрани существующие переменные авторизации и парольный pepper. При локальной обработке паролей файл password-pepper хранится рядом с БД, если явно не задан PASSWORD_PEPPER. Перед сменой пути проверь фактическое имя файла SQLite на томе. [Railway Volumes](https://docs.railway.com/volumes) · [Railway Healthchecks](https://docs.railway.com/deployments/healthchecks) · [Railpack Node.js](https://railpack.com/languages/node)

## Что делает старт

1. Проверяет путь к тому и наличие файла SQLite. Валидирует все JSON-пакеты из content/courses/, пропуская course.schema.json.
2. Делает автономную SQLite-копию до миграций. В копию попадают подтверждённые записи из WAL. После проверки quick_check публикует копию в backups/ рядом с БД и оставляет пять последних копий. При ошибке копирования сервис завершает запуск.
3. Применяет непройденные SQL-миграции и их отметки по транзакциям. Сидинг Алгебры и импорт всех JSON-пакетов выполняются одной транзакцией. Если какой-то пакет конфликтует с опубликованным графом, изменения всех пакетов этого запуска откатываются.
4. Запускает веб-сервер. В Railway Logs ожидаются sqlite_backup, sqlite_migrations, course_seed, course_import для ort и sat-math и сообщение о прослушивании порта. Повторный старт импортирует оба неизменившихся пакета без новых версий.

Копии SQLite находятся на том же томе. Для восстановления самого тома используй отдельную резервную копию Railway. При восстановлении SQLite выбери проверенную копию, останови запись приложения и сохрани текущий файл БД с WAL/SHM отдельно. При восстановлении базы с аккаунтами нужен тот же парольный pepper. Затем запусти сервис и проверь /healthz и обычный вход. Откат образа приложения сам по себе не откатывает данные и миграции.

## Локальная проверка

Используй копию существующей БД или отдельный тестовый файл:

```sh
DATABASE_PATH="$PWD/tmp/release.sqlite" npm run db:prepare
npm run typecheck:adaptive
npm run build
npm test
DATABASE_PATH="$PWD/tmp/release.sqlite" npm run start:prod

# Отдельный снимок существующей SQLite
DATABASE_PATH="$PWD/tmp/release.sqlite" npm run db:backup
```
