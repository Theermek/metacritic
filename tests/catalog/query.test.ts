import { describe, expect, it } from "vitest";
import { catalogHref, parseCatalogQuery } from "@/lib/catalog/query";

describe("parseCatalogQuery", () => {
  it("defaults", () => {
    expect(parseCatalogQuery({})).toEqual({ q: "", platform: null, sort: null, page: 1 });
  });

  it("accepts valid values", () => {
    expect(parseCatalogQuery({ q: "  elden   ring ", platform: "playstation-5", sort: "userscore", page: "3" })).toEqual({
      q: "elden ring",
      platform: "playstation-5",
      sort: "userscore",
      page: 3,
    });
  });

  it("falls back on garbage instead of failing", () => {
    expect(
      parseCatalogQuery({ platform: "../etc", sort: "random()", page: "-1" }),
    ).toEqual({ q: "", platform: null, sort: null, page: 1 });
    expect(parseCatalogQuery({ page: "1e9" }).page).toBe(1);
    expect(parseCatalogQuery({ page: "2.5" }).page).toBe(1);
  });

  it("takes the first of repeated params and caps the search length", () => {
    const query = parseCatalogQuery({ sort: ["title", "metascore"], q: "x".repeat(500) });
    expect(query.sort).toBe("title");
    expect(query.q).toHaveLength(100);
  });
});

describe("catalogHref", () => {
  const query = { q: "titan", platform: "pc", sort: "metascore" as const, page: 3 };

  it("keeps filters and resets the page on filter change", () => {
    expect(catalogHref(query, { sort: "title" })).toBe("/?q=titan&platform=pc&sort=title");
  });

  it("changes only the page", () => {
    expect(catalogHref(query, { page: 4 })).toBe("/?q=titan&platform=pc&sort=metascore&page=4");
  });

  it("encodes user input and drops defaults", () => {
    expect(catalogHref({ q: "a&b c", platform: null, sort: null, page: 1 })).toBe("/?q=a%26b+c");
    expect(catalogHref({ q: "", platform: null, sort: null, page: 1 })).toBe("/");
  });
});
