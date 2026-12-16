import { readFileSync } from "node:fs";
import { join } from "node:path";

const FIXTURES = join(import.meta.dirname, "..", "fixtures");

export function loadFixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as T;
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

type Route = [pattern: RegExp, respond: (url: URL) => Response];

/** Fake fetch that answers from fixtures by URL pattern and records every requested URL. */
export function fakeFetch(routes: Route[]) {
  const calls: URL[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input : input.url);
    calls.push(url);
    const route = routes.find(([pattern]) => pattern.test(url.pathname));
    if (!route) throw new Error(`No fake route for ${url}`);
    return route[1](url);
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}
