import { z } from "zod";
import { isValidSlug } from "@/lib/metacritic/api";

export const SORT_KEYS = ["metascore", "userscore", "release", "title"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

export const PAGE_SIZE = 24;
const MAX_PAGE = 1000;
const MAX_QUERY_LENGTH = 100;

export type CatalogQuery = {
  q: string;
  platform: string | null;
  /** null → default: relevance when searching, otherwise metascore. */
  sort: SortKey | null;
  page: number;
};

export type SearchParams = Record<string, string | string[] | undefined>;

/** `?a=1&a=2` arrives as an array — take the first value. */
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

const sortSchema = z.enum(SORT_KEYS);
const pageSchema = z.coerce.number().int().min(1).max(MAX_PAGE);

/** Lenient: anything invalid in the URL silently falls back to the default instead of erroring. */
export function parseCatalogQuery(params: SearchParams): CatalogQuery {
  const q = (first(params.q) ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_QUERY_LENGTH);
  const platform = first(params.platform) ?? "";
  const sort = sortSchema.safeParse(first(params.sort));
  const page = pageSchema.safeParse(first(params.page));
  return {
    q,
    platform: platform && isValidSlug(platform) ? platform : null,
    sort: sort.success ? sort.data : null,
    page: page.success ? page.data : 1,
  };
}

/** Link to the catalog with some filters changed; any change other than the page resets pagination. */
export function catalogHref(query: CatalogQuery, patch: Partial<CatalogQuery> = {}): string {
  const next = { ...query, ...(!("page" in patch) && { page: 1 }), ...patch };
  const params = new URLSearchParams();
  if (next.q) params.set("q", next.q);
  if (next.platform) params.set("platform", next.platform);
  if (next.sort) params.set("sort", next.sort);
  if (next.page > 1) params.set("page", String(next.page));
  const search = params.toString();
  return search ? `/?${search}` : "/";
}
