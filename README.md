# MrochkoDent

Сайт стоматології з онлайн-записом, CRM для персоналу та CMS для контенту.
Зараз у репозиторії backend бронювання (послуги, лікарі, розклад, заявки), публічна сторінка запису `/booking` і перший екран адмінки `/admin` зі списком заявок. Послуги, лікарів і розклад поки що заводять через `/admin/*` у Swagger.

- `apps/web`: Next.js (App Router, TypeScript, Tailwind), публічний сайт та адмінка.
- `apps/api`: NestJS (REST, Swagger, Prisma), бізнес-логіка і доступ до БД.
- `docs/mvp.md`: правила запису, їх реалізація та відкриті рішення.

## Вимоги

Node.js 22.12+, pnpm 10, Docker з Compose.

## Запуск

```bash
cp .env.example .env   # один .env у корені для Docker Compose та API
pnpm install           # також генерує Prisma Client
pnpm db:up             # PostgreSQL у Docker, чекає на healthy
pnpm --filter api exec prisma migrate deploy   # застосувати міграції
pnpm dev               # web і API у режимі watch
```

| Що | Адреса |
| --- | --- |
| Сайт | http://localhost:3000 |
| Запис на прийом | http://localhost:3000/booking |
| Адмінка: заявки | http://localhost:3000/admin |
| API | http://localhost:4000 |
| Swagger UI | http://localhost:4000/docs |
| OpenAPI JSON | http://localhost:4000/docs-json |
| Health | http://localhost:4000/health |

`GET /health` повертає `200 {"status":"ok","database":"up"}`, а коли БД недоступна, `503 {"status":"error","database":"down"}`.

Адміністративні endpoint (`/admin/*`) потребують заголовка `Authorization: Bearer <ADMIN_API_KEY>`. Згенеруй ключ командою `openssl rand -hex 32` і запиши в `.env`; без нього вони відповідають 401. Налаштування бронювання (`BOOKING_*`) описані в `.env.example`.

Адмінка сайту `/admin` показує заявки з контактами пацієнтів і дає їх підтвердити чи відхилити. Вхід за паролем персоналу `ADMIN_PANEL_PASSWORD` з `.env` (мінімум 12 символів). Сайту потрібен і `ADMIN_API_KEY`, той самий, що в API: з ним сервер сайту звертається до адміністративних endpoint, у браузер ключ не потрапляє. Поки пароль або ключ не задані, вхід закритий для всіх. Сесія живе 12 годин у HttpOnly cookie, а зміна пароля чи ключа завершує всі сесії. Після п'яти невдалих спроб вхід блокується до 15 хвилин.

Якщо порт 3000 зайнятий, Next.js сам візьме наступний вільний. Порт API задає `API_PORT`, порт БД задає `POSTGRES_PORT` (тоді онови і `DATABASE_URL`).

## Перевірки

```bash
pnpm lint        # oxlint (api), eslint (web)
pnpm typecheck
pnpm test        # vitest (api), БД не потрібна
pnpm test:db     # бронювання на справжній PostgreSQL, потрібен pnpm db:up
pnpm build
```

`pnpm test:db` працює в окремій базі з суфіксом `_test` (створює і мігрує її сам), робочі дані не зачіпає.

## Інше

```bash
pnpm db:down                        # зупинити БД, дані лишаються у volume
docker compose down -v              # зупинити БД і видалити дані
pnpm --filter api prisma:migrate    # створити і застосувати міграцію після зміни schema.prisma
pnpm --filter api start             # запустити зібраний API
pnpm --filter web start             # запустити зібраний сайт
```
