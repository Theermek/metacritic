# Metacritic Games Aggregator

Сервис раз в час забирает с Metacritic 20 новых игр, сохраняет их в Postgres, делает AI-резюме (Gemini) отзывов
критиков и пользователей, подбирает похожие игры и показывает всё в веб-интерфейсе.

Задание — [TASK.md](TASK.md), план и статус работ — [PLAN.md](PLAN.md).

## Стек
Next.js 16 · TypeScript · Drizzle ORM · Neon Postgres · Google Gemini · Vercel · GitHub Actions (ежечасный триггер)

## Локальный запуск
```bash
npm install
cp .env.example .env.local   # заполнить DATABASE_URL, CRON_SECRET, ADMIN_TOKEN, GEMINI_API_KEY
npm run db:migrate
npm run dev
```

## Скрипты
| Команда | Назначение |
|---|---|
| `npm run dev` | dev-сервер |
| `npm test` | юнит-тесты (vitest, на фикстурах); `RUN_DB_TESTS=1 npm test` — плюс интеграционные с БД |
| `npm run lint` / `npm run typecheck` | статические проверки |
| `npm run db:generate` / `npm run db:migrate` | миграции Drizzle |
