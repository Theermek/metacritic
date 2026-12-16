# Metacritic: источник данных (разведка, этап 1)

Сайт — Nuxt 4 SSR. Все данные страницы лежат в `<script id="__NUXT_DATA__">` (формат devalue), но сам фронтенд
получает их из публичного JSON-API `https://backend.metacritic.com`. **Используем API напрямую**: ответы 2–75 КБ
против 250–880 КБ HTML, стабильная схема, пагинация через `offset/limit`. Ключ/авторизация не нужны.
HTML-страницы (`__NUXT_DATA__`) — запасной источник с теми же объектами, если API закроют.

Заголовки запроса: браузерный `User-Agent`, `Accept: application/json`, `Referer: https://www.metacritic.com/`.
Ответы идут через Cloudflare + Google CDN (`age`), явных rate-limit заголовков нет.

## Эндпоинты

| Назначение | URL (относительно `backend.metacritic.com`) | Заметки |
|---|---|---|
| New Releases (страница /game/) | `/finder/metacritic/web?sortBy=-releaseDate&metaScoreMin=1&mcoTypeId=13&offset=0&limit=20` | ровно то, что рендерит карусель «New Releases»: только игры с метаскором |
| See All, сортировка «New» | `/finder/metacritic/web?sortBy=-releaseDate&mcoTypeId=13&offset={(page-1)*50}&limit=50` | 50 на страницу, `totalResults` ≈ 190 000 |
| Карточка игры | `/games/metacritic/{slug}/web` | `data.item`; 404 → `{errors:[{code:404}]}` |
| Critic stats по платформе | `/reviews/metacritic/critic/games/{slug}/platform/{platformSlug}/stats/web` | дублирует `platforms[].criticScoreSummary` из карточки |
| User stats по платформе | `/reviews/metacritic/user/games/{slug}/platform/{platformSlug}/stats/web` | **единственный источник user score по платформам** |
| Critic reviews | `/reviews/metacritic/critic/games/{slug}/platform/{platformSlug}/web?offset=&limit=10&filterBySentiment=all&sort=score` | `limit` режется до 10 |
| User reviews | `/reviews/metacritic/user/games/{slug}/platform/{platformSlug}/web?offset=&limit=50&filterBySentiment=all&sort=score` | `limit` до 50 |

`mcoTypeId=13` — игры. Без `/platform/{slug}` отзывы и stats возвращаются только для lead-платформы;
query-параметр `?platform=` **игнорируется**.

## Маппинг полей (карточка `data.item`)

| Требование | Поле |
|---|---|
| Название | `title`, `slug` |
| Обложка | `images[typeName=cardImage].bucketPath` → `https://www.metacritic.com/a/img/catalog{bucketPath}`; fallback `mainImage` |
| Платформы + Metascore | `platforms[]`: `name`, `slug`, `isLeadPlatform`, `criticScoreSummary.{score,reviewCount}` |
| Userscore | отдельный запрос user stats на каждую платформу: `item.score` (0–10), `item.reviewCount` |
| Разработчик | `production.companies[typeName=Developer].name` (издатель — `Publisher`) |
| Описание | `description` (с `\r\n`) |
| Видео | `video.embedUrl` / `video.manifestUrl` (JW Player), часто `null` |
| Доп. | `genres[].name`, `releaseDate`, `rating`, `gameTaxonomy.franchises` (полезно для похожих игр) |

Отзыв критика: `quote, score (0–100), publicationName, url, date, platform`.
Отзыв пользователя: `id, quote, score (0–10), author, date, spoiler, platform`.

## Подводные камни (подтверждено)
- **Нет оценок ≠ 0**: у игры без отзывов user stats отдаёт `score: 0, reviewCount: 0` → храним `NULL` («tbd»). Metascore в этом случае `null`.
- **Порядок нестабилен внутри одной даты релиза**: два запроса одной и той же страницы browse вернули разный порядок игр с одинаковой `releaseDate`. При постраничном обходе игры могут сдвигаться между страницами → дедуп по slug обязателен, редкие пропуски/повторы возможны (повтор в рамках дня отсекается проверкой «обработано сегодня»).
- **Browse «New» — это в основном свежие PC-инди без оценок и отзывов** (сотни релизов в день). Для них резюме отзывов = «отзывов пока нет», LLM не вызываем.
- **Карусель на /game/ и finder отличаются только порядком при равных датах** — набор тот же.
- **Платформенные ID в отзывах расходятся с карточкой** (PS5: `1500000128` в карточке, `1500000062` в отзыве) → сопоставляем по имени/slug, не по id.
- **Бюджет запросов на игру**: 1 (карточка) + N платформ × (1 user stats + ≤2 стр. критиков + 1 стр. пользователей) ≈ 9–17 запросов; 20 игр ≈ 200–350 запросов в час. При параллелизме 2 и паузе ~1 с — несколько минут на прогон.
- **robots.txt**: полностью закрыт только для конкретных ботов (GPTBot, CCBot, AhrefsBot и т.п.); для `*` разрешены `/game` и `/browse`. Ходим умеренно, своим UA, без обхода защиты.
- **Cloudflare** перед API — с IP Vercel возможны челленджи/403; проверяем на этапе 6.
