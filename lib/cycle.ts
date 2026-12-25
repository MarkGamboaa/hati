/** Billing-cycle helpers. A cycle is a calendar month string 'YYYY-MM'. */

export const CYCLE_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const APP_TIME_ZONE = "Asia/Manila";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Today's date parts in Manila time. */
export function todayParts(now = new Date()): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

export function todayISO(now = new Date()): string {
  const { year, month, day } = todayParts(now);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function currentCycle(now = new Date()): string {
  const { year, month } = todayParts(now);
  return `${year}-${pad(month)}`;
}

export function isCycle(value: unknown): value is string {
  return typeof value === "string" && CYCLE_RE.test(value);
}

export function addMonths(cycle: string, delta: number): string {
  const [y, m] = cycle.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

export function compareCycles(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function daysInMonth(cycle: string): number {
  const [y, m] = cycle.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 'YYYY-MM' + day → 'YYYY-MM-DD', clamped to the month's last day. */
export function dateInCycle(cycle: string, day: number): string {
  return `${cycle}-${pad(Math.min(Math.max(1, day), daysInMonth(cycle)))}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** '2026-12' → 'Dec 2026' */
export function formatCycle(cycle: string): string {
  const [y, m] = cycle.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** '2026-12-27' → 'Dec 27' */
export function formatShortDate(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

/**
 * First statement cycle for a purchase made today: purchases on or before
 * the cut-off day land in this month's statement, later ones roll to next.
 */
export function firstCycleForPurchase(cutoffDay: number | null, now = new Date()): string {
  const { day } = todayParts(now);
  const cycle = currentCycle(now);
  return cutoffDay && day > cutoffDay ? addMonths(cycle, 1) : cycle;
}

/** Resolve a `?m=YYYY-MM` search param, falling back to the current cycle. */
export function resolveCycleParam(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  return isCycle(v) ? v : currentCycle();
}
