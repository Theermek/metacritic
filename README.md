# Metacritic Games Aggregator

Сервис раз в час забирает с Metacritic 20 новых игр, сохраняет их в Postgres, делает AI-резюме (Gemini) отзывов
критиков и пользователей, подбирает похожие игры и показывает всё в веб-интерфейсе.

Задание — [TASK.md](TASK.md), план и статус работ — [PLAN.md](PLAN.md).

Прод: https://metacritic-nu.vercel.app

## Стек
Next.js 16 · TypeScript · Drizzle ORM · Neon Postgres · Google Gemini · Vercel · GitHub Actions (ежечасный триггер)

## Локальный запуск
```bash
nvm use            # Node >= 22.13
npm install
cp .env.example .env.local   # заполнить DATABASE_URL, CRON_SECRET, ADMIN_TOKEN, GEMINI_API_KEY
npm run db:migrate
npm run dev
```

## Как это работает
- Раз в час GitHub Actions (`.github/workflows/hourly-crawl.yml`) вызывает `POST /api/cron` с `Authorization: Bearer $CRON_SECRET`; Vercel Cron раз в сутки — резервный триггер (Hobby).
- `/admin` — мониторинг в реальном времени (текущий прогон, статусы игр, ошибки, история) и кнопка «Запустить сейчас» после входа по `ADMIN_TOKEN`.
- `POST /api/runs` с `Authorization: Bearer $ADMIN_TOKEN` — ручной запуск через API; `GET /api/runs` — последние прогоны; `GET /api/admin/status` — снимок для мониторинга.
- Прогон — Vercel Workflow: выбор 20 игр → по шагу на игру (Metacritic API → резюме Gemini → Postgres) → итоговый статус.
- Для каждой игры отдельным шагом ищется самый популярный летсплей на YouTube (Data API). Заключение пишется по субтитрам, а если их не дают — Gemini смотрит первые минуты ролика по ссылке. Квота YouTube ограничена `YOUTUBE_DAILY_SEARCHES` поисками в сутки, результат перепроверяется раз в 7–30 дней.
- Одновременно идёт не больше одного прогона (уникальный индекс в БД); зависший прогон снимается через 45 минут.

## Деплой
1. Переменные окружения из `.env.example` → Vercel (Production).
2. В Vercel включено «Enable access to System Environment Variables» (нужно Workflow).
3. GitHub: секрет `CRON_SECRET`, переменная `APP_URL` (Settings → Secrets and variables → Actions).

## Скрипты
| Команда | Назначение |
|---|---|
| `npm run dev` | dev-сервер |
| `npm test` | юнит-тесты (vitest, на фикстурах); `RUN_DB_TESTS=1 npm test` — плюс интеграционные с БД |
| `npm run lint` / `npm run typecheck` | статические проверки |
| `npm run db:generate` / `npm run db:migrate` | миграции Drizzle |
