/**
 * Deterministic centavo math. All money is integer centavos (100 = ₱1.00).
 * Never store or compute pesos as floats.
 */

export type Centavos = number;

function assertCentavos(value: number, label = "amount"): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a whole number of centavos, got ${value}`);
  }
}

const pesoFormatter = new Intl.NumberFormat("en-PH", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** 74950 → "₱749.50", -150000 → "-₱1,500.00" */
export function formatPeso(centavos: Centavos, opts: { sign?: boolean } = {}): string {
  assertCentavos(centavos);
  const abs = Math.abs(centavos);
  const whole = Math.trunc(abs / 100);
  const frac = abs % 100;
  // Format the integer part with grouping, then append exact centavos (no float division).
  const grouped = pesoFormatter.format(whole).replace(/\.00$/, "");
  const body = `₱${grouped}.${String(frac).padStart(2, "0")}`;
  if (centavos < 0) return `-${body}`;
  if (opts.sign && centavos > 0) return `+${body}`;
  return body;
}

/**
 * Parse a user-typed peso string into centavos without floating-point math.
 * Accepts "1,499", "749.5", "₱ 1,500.00". Returns null when invalid.
 */
export function parsePeso(input: string): Centavos | null {
  const cleaned = input.replace(/[₱,\s]/g, "").replace(/^PHP/i, "");
  if (cleaned === "") return null;
  const match = /^(-)?(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!match) return null;
  const [, neg, whole, frac = ""] = match;
  const value = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(value)) return null;
  return neg ? -value : value;
}

/** Centavos → editable string with thousands commas, e.g. 125075 → "1,250.75" */
export function centavosToInput(centavos: Centavos): string {
  assertCentavos(centavos);
  const sign = centavos < 0 ? "-" : "";
  const abs = Math.abs(centavos);
  const whole = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${whole}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * Live-format a user-typed peso input with thousands commas while preserving
 * trailing decimal points and at most 2 decimal places.
 * "4000" → "4,000", "12500.5" → "12,500.5", "4000." → "4,000."
 */
export function formatPesoInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (cleaned === "") return "";
  const dotIdx = cleaned.indexOf(".");
  let intPart = dotIdx === -1 ? cleaned : cleaned.slice(0, dotIdx);
  const fracPart = dotIdx === -1 ? null : cleaned.slice(dotIdx + 1).replace(/\./g, "").slice(0, 2);
  if (intPart === "" && fracPart !== null) intPart = "0";
  else if (intPart.length > 1) intPart = intPart.replace(/^0+(?=\d)/, "");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fracPart === null ? grouped : `${grouped}.${fracPart}`;
}

/**
 * Split a total evenly across ids. Leftover centavos go one-by-one to the
 * first ids in the given order, so the result always sums to the total.
 * splitEvenly(100, [a, b, c]) → { a: 34, b: 33, c: 33 }
 */
export function splitEvenly<T extends string>(totalCentavos: Centavos, ids: readonly T[]): Record<T, Centavos> {
  assertCentavos(totalCentavos, "total");
  if (ids.length === 0) throw new Error("splitEvenly needs at least one member");
  if (new Set(ids).size !== ids.length) throw new Error("splitEvenly ids must be unique");
  const base = Math.trunc(totalCentavos / ids.length);
  let remainder = totalCentavos - base * ids.length;
  const step = remainder < 0 ? -1 : 1;
  const out = {} as Record<T, Centavos>;
  for (const id of ids) {
    out[id] = base;
    if (remainder !== 0) {
      out[id] += step;
      remainder -= step;
    }
  }
  return out;
}

/**
 * Allocate a total by integer weights (e.g. percentages in basis points)
 * using the largest-remainder method. Ties go to the earliest id.
 */
export function allocateByWeights<T extends string>(
  totalCentavos: Centavos,
  weights: readonly { id: T; weight: number }[],
): Record<T, Centavos> {
  assertCentavos(totalCentavos, "total");
  if (totalCentavos < 0) throw new Error("allocateByWeights needs a non-negative total");
  const sum = weights.reduce((acc, w) => acc + w.weight, 0);
  if (weights.length === 0 || sum <= 0) throw new Error("weights must sum to more than zero");
  for (const w of weights) {
    if (!Number.isSafeInteger(w.weight) || w.weight < 0) throw new Error("weights must be non-negative integers");
  }
  const rows = weights.map((w, index) => {
    const product = BigInt(totalCentavos) * BigInt(w.weight);
    const floor = product / BigInt(sum);
    const rem = product - floor * BigInt(sum);
    return { id: w.id, index, amount: Number(floor), rem };
  });
  let leftover = totalCentavos - rows.reduce((acc, r) => acc + r.amount, 0);
  const order = [...rows].sort((a, b) => (a.rem === b.rem ? a.index - b.index : a.rem > b.rem ? -1 : 1));
  for (const row of order) {
    if (leftover === 0) break;
    row.amount += 1;
    leftover -= 1;
  }
  const out = {} as Record<T, Centavos>;
  for (const r of rows) out[r.id] = r.amount;
  return out;
}

/**
 * Slice an installment purchase into `term` monthly amounts that always sum
 * to the exact total. Leftover centavos go to the first installment.
 */
export function sliceInstallments(totalCentavos: Centavos, term: number): Centavos[] {
  assertCentavos(totalCentavos, "total");
  if (!Number.isInteger(term) || term < 1) throw new Error("term must be a positive integer");
  const base = Math.trunc(totalCentavos / term);
  const slices = Array.from({ length: term }, () => base);
  slices[0] += totalCentavos - base * term;
  return slices;
}

export function sumCentavos(values: readonly Centavos[]): Centavos {
  return values.reduce((acc, v) => acc + v, 0);
}
