import type { z } from "zod";

export const METACRITIC_API = "https://backend.metacritic.com";

const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://www.metacritic.com/",
};

export class MetacriticError extends Error {
  constructor(
    message: string,
    readonly url: string,
    readonly status?: number,
    readonly retryable = false,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "MetacriticError";
  }
}

export class MetacriticNotFoundError extends MetacriticError {
  constructor(url: string) {
    super(`Not found: ${url}`, url, 404);
    this.name = "MetacriticNotFoundError";
  }
}

export type QueryParams = Record<string, string | number | undefined>;

export interface MetacriticClient {
  getJson<S extends z.ZodType>(path: string, query: QueryParams, schema: S): Promise<z.output<S>>;
}

export interface ClientOptions {
  fetch?: typeof fetch;
  baseUrl?: string;
  /** Max requests in flight. */
  concurrency?: number;
  /** Minimum gap between request starts, to stay polite. */
  minIntervalMs?: number;
  retries?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Concurrency cap plus a minimum interval between task starts. */
export function createLimiter(concurrency: number, minIntervalMs: number, sleep = defaultSleep) {
  let active = 0;
  let nextStartAt = 0;
  const waiting: Array<() => void> = [];

  const release = () => {
    active--;
    waiting.shift()?.();
  };

  return async function schedule<T>(task: () => Promise<T>): Promise<T> {
    if (active >= concurrency) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
    try {
      const now = Date.now();
      const startAt = Math.max(now, nextStartAt);
      nextStartAt = startAt + minIntervalMs;
      if (startAt > now) await sleep(startAt - now);
      return await task();
    } finally {
      release();
    }
  };
}

export function buildUrl(baseUrl: string, path: string, query: QueryParams): string {
  const url = new URL(path, baseUrl);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

function retryAfterMs(res: Response): number | undefined {
  const header = res.headers.get("retry-after");
  if (!header) return undefined;
  const seconds = Number(header);
  return Number.isFinite(seconds) ? Math.min(seconds * 1000, 60_000) : undefined;
}

export function createMetacriticClient(options: ClientOptions = {}): MetacriticClient {
  const {
    fetch: fetchImpl = fetch,
    baseUrl = METACRITIC_API,
    concurrency = 2,
    minIntervalMs = 500,
    retries = 3,
    timeoutMs = 15_000,
    sleep = defaultSleep,
  } = options;
  const schedule = createLimiter(concurrency, minIntervalMs, sleep);

  async function requestOnce(url: string): Promise<unknown> {
    let res: Response;
    try {
      res = await fetchImpl(url, { headers: DEFAULT_HEADERS, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new MetacriticError(`Network error: ${(error as Error).message}`, url, undefined, true);
    }

    if (res.status === 404) throw new MetacriticNotFoundError(url);
    if (!res.ok) {
      // 403 is what a Cloudflare challenge looks like; worth one more try after a pause.
      const retryable = res.status === 403 || res.status === 429 || res.status >= 500;
      throw new MetacriticError(`HTTP ${res.status}`, url, res.status, retryable, retryAfterMs(res));
    }

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("json")) {
      throw new MetacriticError(`Expected JSON, got "${contentType}" (bot challenge?)`, url, res.status, true);
    }
    return res.json();
  }

  async function request(url: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await schedule(() => requestOnce(url));
      } catch (error) {
        if (!(error instanceof MetacriticError) || !error.retryable || attempt >= retries) throw error;
        await sleep(error.retryAfterMs ?? 1000 * 2 ** attempt + Math.random() * 250);
      }
    }
  }

  return {
    async getJson(path, query, schema) {
      const url = buildUrl(baseUrl, path, query);
      const body = await request(url);
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new MetacriticError(
          `Unexpected response shape at ${issue?.path.join(".") || "<root>"}: ${issue?.message}`,
          url,
        );
      }
      return parsed.data;
    },
  };
}
