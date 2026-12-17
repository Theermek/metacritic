# PLAN.md — Metacritic Games Aggregator

## Контекст
Тестовое задание (TASK.md): сервис раз в час забирает с Metacritic 20 игр, которые сегодня ещё не обрабатывал
(сначала New Releases с https://www.metacritic.com/game/, затем постранично https://www.metacritic.com/browse/game/all/all/all-time/new/),
сохраняет/обновляет их в БД, делает LLM-резюме отзывов (критики и пользователи отдельно), подбирает похожие игры и
показывает всё в веб-интерфейсе. Доп. 1 — разбор самого популярного летсплея с YouTube. Доп. 2 — мониторинг в реальном
времени и кнопка ручного запуска. Сдать также всю переписку с нейросетью (raw JSONL).

Окружение: Node ≥ 22.13 (`.nvmrc`; локальный World Workflow требует `node:sqlite`), npm. Vercel: Hobby.

Источник данных — публичный JSON-API `backend.metacritic.com`, которым пользуется сам сайт; подробности и подводные камни — [docs/metacritic-api.md](docs/metacritic-api.md).

## Принятые решения
| Область | Решение |
|---|---|
| Язык/фреймворк | TypeScript, Next.js 16 (App Router), Tailwind 4 — UI + API routes в одном проекте |
| Хостинг | Vercel |
| БД | Neon Postgres 18, драйвер `@neondatabase/serverless` (HTTP), ORM Drizzle; миграции генерирует drizzle-kit, применяет `scripts/migrate.mts` (HTTP-мигратор — Node 20 без WebSocket); `pg_trgm` для поиска |
| Оркестрация | GitHub Actions cron (ежечасно, т.к. Vercel Hobby разрешает cron только раз в сутки) → `POST /api/cron` с `CRON_SECRET` → запуск durable-пайплайна через Vercel Workflow (шаги с ретраями, каждый шаг — отдельный вызов функции, нет упора в таймаут). Состояние прогона дублируется в БД для мониторинга |
| Парсинг | `fetch` к JSON-API `backend.metacritic.com` + zod-схемы; fallback — `__NUXT_DATA__` из HTML (devalue), cheerio не нужен |
| LLM | Google Gemini через `@google/genai` (решение пользователя вместо Claude): `gemini-3.5-flash-lite` — резюме отзывов, `gemini-3.8-flash` — заключение по летсплею (модели через ENV). JSON-ответ по zod-схеме (`responseJsonSchema`), ретраи SDK на 408/429/5xx |
| YouTube | YouTube Data API v3 (поиск + статистика) + субтитры (manual/auto captions). **Без Whisper-fallback**: нет субтитров → статус `no_transcript` |
| Похожие игры | Гибрид в SQL: эмбеддинг описания (`gemini-embedding-2`, 768, pgvector HNSW; косинус растянут из ~0.55–0.8 в 0..1) 0.45 + жанры (Jaccard) 0.25 + франшиза 0.15 + разработчик 0.10 + платформы 0.05; без эмбеддинга — пересечение лексем описания. Порог 0.2, топ-6, хранится в `similar_games`, пересчёт после каждого прогона для обработанных игр и их соседей |
| Валидация | zod для внешних данных (Metacritic, YouTube, ответы LLM) |
| Тесты | vitest; парсеры тестируются на сохранённых HTML/JSON-фикстурах |
| Язык резюме | Русский (настраивается ENV `SUMMARY_LANG`) |
| «День» | Считаем в таймзоне `APP_TZ` (по умолчанию Europe/Moscow) |

## Модель данных (Drizzle)
- `games`: id, slug (unique), metacritic_id, title, cover_url, developers/publishers/genres/franchises text[], description, release_date, rating,
  video jsonb (JW Player embed/manifest), metascore/userscore (заголовочные значения как на сайте: lead-платформа, иначе максимум — для сортировки), critic_summary jsonb `{summary, likes[], dislikes[], reviewsCount}`, user_summary jsonb, critic_/user_reviews_hash (пропуск LLM, если отзывы не изменились),
  letsplay jsonb `{videoId, url, title, channel, views, conclusion, status}`, search_vector (generated tsvector: title A + description B), first_seen_at, updated_at, last_processed_at.
  Индексы: trigram по title (поиск с опечатками), GIN по search_vector и genres.
- `game_platforms`: (game_id, platform_slug) PK, platform_name, is_lead, release_date, metascore, critic_review_count, userscore (NULL = tbd), user_review_count; CHECK на диапазоны.
- `similar_games`: (game_id, similar_game_id) PK, score.
- `games.embedding` vector(768) + `embedding_hash` (переэмбеддинг только при смене описания/модели).
- `daily_cursor`: day PK, stage (`new_releases` | `browse`), browse_page.
- `crawl_runs`: id, trigger (`cron` | `manual`), status, day, source/page, found, processed, failed, started_at, finished_at, error.
- `crawl_jobs`: id, run_id, day, slug, game_id, status (`queued|running|done|failed`), step (`details|reviews|summaries|letsplay|similar`), attempts, error, timestamps; unique (run_id, slug).
  «Обработано сегодня» = `crawl_jobs` с `status=done` за текущий `day`.

## Логика выборки 20 игр
«Сегодня» = календарный день в `APP_TZ` (`dayInTimeZone`).
1. Взять `daily_cursor` на сегодня; нет строки (новый день) → `{stage: new_releases, browsePage: 1}`.
2. New Releases запрашиваются **в каждом прогоне** (1 запрос): так ловим игры, получившие метаскор в течение дня. Берём не обработанные сегодня; когда все 20 обработаны → stage=`browse`.
3. `browse`: идём по страницам (50 игр, `offset=(page-1)*50`) начиная с `browse_page`, отбрасываем обработанные сегодня, добираем до 20; сохраняем страницу, на которой остановились (страница из 50 игр закрывается за 2–3 прогона).
   Дедуп по slug спасает от сдвига пагинации, когда в течение дня появляются новые релизы. Лимит 5 страниц за прогон.
   «Обработано сегодня» = есть job за день в статусе done/queued/running **или** ≥ 2 неудачных попыток (битая игра не съедает каждый прогон). Небезопасные slug отбрасываются.
4. Защита от параллельных прогонов: partial unique index `crawl_runs_single_running_idx` (не больше одного `running`); ручной запуск при активном прогоне → 409. Зависший прогон (упал, не закрыв статус) старше N минут помечается `failed` перед стартом нового — иначе лок вечный.

## Подводные камни и риски
- **Антибот Metacritic/Cloudflare на IP Vercel** — главный риск; **проверено: с Vercel (fra1) запросы проходят**. Митигируем: браузерные заголовки, лимит параллелизма (2–3), задержки, ретраи с backoff; парсер изолирован (прокси не понадобился, `SCRAPER_PROXY_URL` удалён). Проверяем деплоем рано (этап 6), а не в конце.
- **Хрупкость API**: неофициальный API может поменяться — zod-валидация с понятными ошибками в `crawl_jobs.error`, тесты на фикстурах, fallback на `__NUXT_DATA__`.
- **Нестабильный порядок внутри одной даты релиза** и `score: 0` вместо «tbd» — см. docs/metacritic-api.md.
- **Мультиплатформенность**: метаскор/юзерскор и отзывы — у каждой платформы свои; юзерскор может быть `tbd`; храним NULL.
- **Vercel Cron на Hobby — только раз в сутки** (аккаунт Hobby) → ежечасный триггер через GitHub Actions `schedule` (возможна задержка запуска на несколько минут — для задачи некритично). Vercel Cron раз в сутки — как резервный триггер.
- **Таймауты функций**: обработка 20 игр + LLM не помещается в один вызов → Workflow-шаги по одной игре, батчами по `SCRAPER_CONCURRENCY`. Замер локально: 20 игр с отзывами ≈ 4.5 мин, 20 инди без отзывов ≈ 30 с.
- **Gemini 503 «high demand»** бывает даже после 4 ретраев SDK → job `failed`, данные игры сохранены, игра повторяется следующим прогоном (подтверждено e2e).
- **Vercel: включить «Enable access to System Environment Variables»** — без `VERCEL_DEPLOYMENT_ID` Workflow выбирает локальный World и каждый прогон падает на read-only FS.
- **Neon**: pooled connection string, HTTP-драйвер в функциях; холодный старт после autosuspend.
- **Стоимость LLM**: ≤ 40 отзывов и ≤ 12k символов на резюме (сбалансированно по тональности), обрезка длинных отзывов, пропуск по хешу набора отзывов, LLM не вызывается при отсутствии отзывов; таймаут 60 с.
- **Язык ответа**: модель сползает в язык отзывов (английский) — требование языка в system и в конце prompt + проверка доли кириллицы и один ретрай.
- **Похожие игры: жанры Metacritic слишком общие** (у большинства один жанр вида «Action Adventure») — чистый SQL-скоринг давал «Attack on Titan ≈ игра про белок» и 18/59 игр без похожих; эмбеддинги описаний решили (56/59). Заголовок «Genres: …» в тексте эмбеддинга только сжимал косинусы — эмбеддим одно описание. `gemini-embedding-2` склеивает parts одного Content в один вектор — по Content на текст.
- **Next 16 + `loading.tsx`**: страница стримится, поэтому `notFound()` отдаёт not-found UI с `noindex`, но HTTP 200, а не 404. Для каталога это приемлемо. `next/image` `priority` устарел — используем `loading="eager"` + `fetchPriority`.
- **YouTube-субтитры с сервера**: Data API отдаёт субтитры только владельцу (OAuth). Страница просмотра и WEB-плеер отвечают `LOGIN_REQUIRED` даже с домашнего IP, timedtext из WEB возвращает пустой 200 без PO-токена; работает только клиент ANDROID, и то не всегда → fallback на Gemini по ссылке (видео скачивает Google, не мы).
- **Gemini по YouTube-ссылке**: ~2.3k токенов на минуту видео (low resolution, 0.2 fps). Задержка у `gemini-3.8-flash` скачет от ~1 мин до 504 Deadline, `flash-lite` отвечает за 4–40 с, поэтому для видео он первый. Модель не знает новых игр и считает «Attack on Titan 3» несуществующей: в промпте явно сказано судить по видео, а не по своим знаниям.
- **Поиск по просмотрам** у новых игр поднимает ролики про прошлые части серии: из 50 результатов подходят единицы, поэтому фильтр строгий, а финальную проверку делает модель.
- **Модели Gemini быстро устаревают** (`gemini-2.5-flash` уже недоступна новым ключам) — имена только в ENV.
- **Квота YouTube API**: search = 100 единиц из 10 000/день → ~100 поисков в сутки, а игр до 480/день. Ищем летсплей только один раз на игру (или раз в N дней), отдельная очередь с бюджетом.
- **Субтитры YouTube с серверных IP** часто блокируются («confirm you're not a bot»). Без Whisper — честный статус `no_transcript`, пробуем следующий популярный ролик (топ-3).
- **«Самый популярный летсплей»**: `order=viewCount` + фильтр длительности (>10 мин) и ключевых слов, иначе попадают трейлеры.
- **Таймзона «дня»** — явно фиксируем.

## Безопасность
- Эндпоинт крона защищён `CRON_SECRET` (Bearer, как требует Vercel). Кнопка ручного запуска и админ-API — за `ADMIN_TOKEN`/Basic Auth, иначе любой посетитель сожжёт бюджет LLM; rate-limit на ручной запуск.
- XSS: всё, что пришло с Metacritic/YouTube/LLM, рендерим только как текст (React-экранирование, без `dangerouslySetInnerHTML`); URL картинок/видео — валидация схемы `https:` и whitelist доменов в `next.config` images.
- Prompt injection в отзывах/транскриптах: у LLM нет инструментов и доступа к данным, ответ — строго по схеме, отзывы обёрнуты как данные в промпте.
- SQL-инъекции: только параметризованные запросы Drizzle (поиск, фильтры, сортировка через whitelist).
- Секреты (`DATABASE_URL`, `GEMINI_API_KEY`, `YOUTUBE_API_KEY`, `CRON_SECRET`, `ADMIN_TOKEN`) — только в Vercel env / `.env.local`, `.env*` в `.gitignore`, `.env.example` в репо.
- Этичный скрейпинг: учитываем robots.txt, низкий параллелизм, кэширование; упоминание ToS в README.

## Структура проекта
```
src/app/            — страницы: / (список), /games/[slug] (карточка), /admin (мониторинг, доп. 2)
src/app/api/        — cron/route.ts, runs/route.ts (POST ручной запуск, GET статус), games/route.ts
src/lib/db/         — schema.ts, client.ts, queries.ts
src/lib/metacritic/ — client.ts (fetch+ретраи+throttle), api.ts (эндпоинты), schemas.ts (zod), mappers.ts
src/lib/pipeline/   — selection.ts (курсор дня), workflow.ts (шаги), similar.ts
src/lib/llm/        — summarize-reviews.ts, letsplay-conclusion.ts, prompts.ts
src/lib/youtube/    — search.ts, transcript.ts
tests/fixtures/     — сохранённые страницы/ответы Metacritic
```

## Этапы
## Статус
- [x] Этап 0 — окружение
- [x] Этап 1 — разведка источника (docs/metacritic-api.md, фикстуры в tests/fixtures/metacritic)
- [x] Этап 2 — схема БД (src/lib/db/schema.ts, миграции drizzle/, применены в Neon)
- [x] Этап 3 — Metacritic-клиент (троттлинг, ретраи), zod-схемы, мапперы, `fetchGame` с балансом отзывов по тональности; тесты на фикстурах
- [x] Этап 4 — логика выборки (`src/lib/pipeline/selection.ts` — чистая функция, `selection-store.ts` — курсор и «обработано сегодня» в БД)
- [x] Этап 5 — LLM-резюме отзывов (`src/lib/llm/`: сбалансированная выборка по тональности, бюджет 40 отзывов / 12k символов, хеш набора, защита от prompt injection, проверка языка ответа с одним ретраем)
- [x] Этап 6 (локально) — пайплайн на Vercel Workflow, статусы в БД, лок + истечение зависших прогонов, `/api/cron`, `/api/runs`, GitHub Actions; e2e-прогон 2×20 игр
- [x] Этап 6 (деплой) — https://metacritic-nu.vercel.app (fra1, рядом с Neon eu-central-1); Cloudflare пропускает запросы с Vercel (прогон 20 игр — без 403)
- [x] Этап 6 (GitHub Actions) — ежечасный запуск работает (прогон #94: 20/20). Грабли: значения сначала были заведены в Environment `APP_URL`, а не на уровне репозитория — job без `environment:` их не видит
- [x] Этап 7 — похожие игры (`src/lib/pipeline/similar.ts`; бэкфилл `scripts/refresh-similar.mts`): 56/59 игр получили похожие
- [x] Этап 8 — веб-UI: Server Components, фильтры в URL (`?q=&platform=&sort=&page=`, zod-валидация с фолбэком на дефолты), GET-форма работает без JS; поиск — ILIKE по названию (trgm) или слово из описания (tsvector), релевантность через `similarity`; при фильтре по платформе сортировка по её оценкам; карточка — платформы, описание, трейлер (превью-ссылка на JW Player, без iframe), сводки критиков/игроков, похожие игры
- [x] Доп. 2 — мониторинг `/admin`: снимок из `GET /api/admin/status` (текущий прогон и его задачи, этап прогона, счётчики, ошибки за сутки, история), поллинг 2 с во время прогона / 10 с в простое, пауза в скрытой вкладке; кнопка «Запустить сейчас» — Server Action за сессией администратора (вход по ADMIN_TOKEN → httpOnly-cookie `<exp>.<HMAC>`, 12 ч, SameSite=Strict, path=/admin; токен в браузере не хранится). Сам мониторинг открыт на чтение
- [x] Доп. 1 — летсплей с YouTube (`src/lib/youtube/`, `src/lib/pipeline/letsplay.ts`, отдельный шаг workflow на игру): поиск через Data API (public data, ключ; `order=viewCount`, 50 результатов за 100 единиц) → строгий фильтр (название и номер части, ключевые слова летсплея, ≥10 мин, без «no commentary») → самый просматриваемый. Текст: субтитры через innertube-плеер ANDROID у топ-3, иначе Gemini смотрит первые `LETSPLAY_VIDEO_MINUTES` минут по ссылке (сначала flash-lite, затем основная модель, по 110 с). Модель отмечает `relevant=false`, если видео не про эту игру. Бюджет `YOUTUBE_DAILY_SEARCHES` за скользящие 24 ч; повторная проверка: ok — 30 дней, not_found/no_transcript — 7, error — 1
- [x] Финал — README (архитектура, решения, ENV, деплой, ограничения), `scripts/export-chat.mts` → `chat-logs/` (raw JSONL + проверка на секреты; в `.gitignore`, передаётся отдельным файлом)

**Основная часть**
0. Окружение: `git init`, Next.js + TS + ESLint, Drizzle, vitest, `.env.example`, CLAUDE.md, PLAN.md (этот файл), подключение Neon, `vercel link`.
1. Разведка источника: эндпоинты backend API vs Nuxt-payload для /game/, /browse, страницы игры, отзывов критиков/пользователей; сохранить фикстуры.
2. Схема БД + миграции в Neon.
3. Metacritic-клиент и парсеры (список New Releases, страница browse, детали игры по платформам, отзывы) + тесты на фикстурах.
4. Логика выборки (курсор дня, «не обработано сегодня», переход на browse) + юнит-тесты.
5. LLM-резюме отзывов (критики/пользователи отдельно) со structured output и `reviews_hash`.
6. Пайплайн: Workflow (select → по игре: details → reviews → summaries → upsert → similar), запись статусов в `crawl_runs/jobs`, лок, cron-эндпоинт. **Ранний деплой на Vercel**, проверка доступности Metacritic с серверных IP.
7. Похожие игры (SQL-скоринг, пересчёт для новых/обновлённых игр).
8. Веб-UI: список (обложка, название, платформы, скоры), поиск по названию, фильтр по платформам, сортировка по метаскору/юзерскору, карточка игры со всеми полями, видео, резюме, похожими играми (ссылки на карточки). Состояние фильтров — в URL query.

**Доп. часть 1** — YouTube: поиск летсплея → самый популярный подходящий → субтитры → заключение Claude → сохранение со ссылкой; бюджет квоты; вывод в карточке.

**Доп. часть 2** — Мониторинг: страница /admin с текущим прогоном, статусами воркеров/джобов, счётчиками (найдено/обработано/ошибки), историей прогонов, логом ошибок; обновление поллингом раз в 2 с (SSE на serverless ненадёжен); кнопка «Запустить сейчас» (за admin-авторизацией).

**Финал** — README (архитектура, запуск, ENV, ограничения), выгрузка переписки: JSONL из `~/.claude/projects/-Users-theermek-WebstormProjects-metacritic/` в `chat-logs/`.

## Ограничения сессии
- Работаем поэтапно, каждый этап завершается проверкой (тесты/запуск) и коммитом; к следующему этапу — после подтверждения.
- Не долбим Metacritic в тестах — только фикстуры; живые запросы — вручную и в пайплайне.
- Внешние действия (деплой, создание ресурсов в Neon/Vercel) — с подтверждением.

## Проверка (end-to-end)
- `npm test` — парсеры на фикстурах, логика выборки (смена дня, переход на browse, пропуск обработанных).
- Локально: `npm run dev` + ручной вызов `POST /api/runs` → в БД 20 игр, в `crawl_jobs` статусы done; второй вызов берёт следующие 20 без повторов.
- UI: поиск/фильтр/сортировка/переход по похожим играм — через браузер (Claude in Chrome).
- Прод: Vercel cron срабатывает раз в час (логи Vercel), /admin показывает прогон в реальном времени.

## Открытые вопросы
- YOUTUBE_API_KEY — понадобится к доп. 1.
