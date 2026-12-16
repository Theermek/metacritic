import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  buildUrl,
  createLimiter,
  createMetacriticClient,
  MetacriticError,
  MetacriticNotFoundError,
} from "@/lib/metacritic/client";
import { jsonResponse } from "../helpers/fixtures";

const noSleep = async () => {};
const schema = z.object({ ok: z.boolean() });

function sequenceFetch(responses: Array<Response | Error>) {
  let i = 0;
  const fetchImpl = (async () => {
    const next = responses[Math.min(i++, responses.length - 1)];
    if (next instanceof Error) throw next;
    return next.clone();
  }) as unknown as typeof fetch;
  return { fetch: fetchImpl, count: () => i };
}

const client = (fetchImpl: typeof fetch, retries = 3) =>
  createMetacriticClient({ fetch: fetchImpl, sleep: noSleep, minIntervalMs: 0, retries });

describe("createMetacriticClient", () => {
  it("retries 5xx, 429 and network errors, then succeeds", async () => {
    const f = sequenceFetch([
      jsonResponse({}, 503),
      jsonResponse({}, 429, { "retry-after": "1" }),
      new TypeError("socket hang up"),
      jsonResponse({ ok: true }),
    ]);
    await expect(client(f.fetch).getJson("/x", {}, schema)).resolves.toEqual({ ok: true });
    expect(f.count()).toBe(4);
  });

  it("gives up after the retry budget", async () => {
    const f = sequenceFetch([jsonResponse({}, 500)]);
    await expect(client(f.fetch, 2).getJson("/x", {}, schema)).rejects.toMatchObject({ status: 500 });
    expect(f.count()).toBe(3);
  });

  it("treats an HTML page (bot challenge) as retryable", async () => {
    const html = new Response("<html>Just a moment...</html>", { headers: { "content-type": "text/html" } });
    const f = sequenceFetch([html, jsonResponse({ ok: true })]);
    await expect(client(f.fetch).getJson("/x", {}, schema)).resolves.toEqual({ ok: true });
  });

  it("does not retry 404 and 400", async () => {
    const notFound = sequenceFetch([jsonResponse({}, 404)]);
    await expect(client(notFound.fetch).getJson("/x", {}, schema)).rejects.toBeInstanceOf(MetacriticNotFoundError);
    expect(notFound.count()).toBe(1);

    const badRequest = sequenceFetch([jsonResponse({}, 400)]);
    await expect(client(badRequest.fetch).getJson("/x", {}, schema)).rejects.toMatchObject({ status: 400 });
    expect(badRequest.count()).toBe(1);
  });

  it("reports where the response shape broke", async () => {
    const f = sequenceFetch([jsonResponse({ ok: "yes" })]);
    const error = await client(f.fetch)
      .getJson("/x", {}, schema)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MetacriticError);
    expect((error as Error).message).toMatch(/at ok:/);
  });
});

describe("buildUrl", () => {
  it("encodes query params and skips undefined", () => {
    expect(buildUrl("https://api.test", "/a/b", { q: "x y", n: 2, skip: undefined })).toBe(
      "https://api.test/a/b?q=x+y&n=2",
    );
  });
});

describe("createLimiter", () => {
  it("never runs more than `concurrency` tasks at once", async () => {
    const schedule = createLimiter(2, 0, noSleep);
    let active = 0;
    let peak = 0;
    const task = async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    };
    await Promise.all(Array.from({ length: 6 }, () => schedule(task)));
    expect(peak).toBe(2);
  });

  it("spaces task starts by the minimum interval", async () => {
    const waits: number[] = [];
    const schedule = createLimiter(5, 100, async (ms) => {
      waits.push(ms);
    });
    await Promise.all([schedule(async () => {}), schedule(async () => {}), schedule(async () => {})]);
    expect(waits).toHaveLength(2);
    expect(waits[1]).toBeGreaterThan(waits[0]);
  });
});
