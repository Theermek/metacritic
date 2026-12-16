/** Calendar day (YYYY-MM-DD) of `now` in the given IANA time zone — "today" for the crawler. */
export function dayInTimeZone(now: Date, timeZone: string): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
