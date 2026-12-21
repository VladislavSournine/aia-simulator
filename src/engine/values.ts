export interface ComponentRef {
  component: string;
}
export type Value = number | string | boolean | Value[] | ComponentRef | undefined;

export class BlockError extends Error {}

export const isRef = (v: Value): v is ComponentRef => typeof v === "object" && !Array.isArray(v);

export function parseNumber(v: Value): number | undefined {
  if (typeof v === "number") return v;
  if (typeof v !== "string" || !/^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(v)) return undefined;
  return Number(v);
}

export function toNumber(v: Value): number {
  const n = parseNumber(v);
  if (n === undefined) throw new BlockError(`Потрібне число, а отримано: ${show(v)}`);
  return n;
}

export function toBoolean(v: Value): boolean {
  if (typeof v === "boolean") return v;
  throw new BlockError(`Потрібне значення «так» або «ні», а отримано: ${show(v)}`);
}

export function toList(v: Value): Value[] {
  if (Array.isArray(v)) return v;
  throw new BlockError(`Потрібен список, а отримано: ${show(v)}`);
}

export function toText(v: Value): string {
  if (typeof v === "number") return String(Number.isInteger(v) ? v : Number(v.toFixed(5)));
  if (Array.isArray(v)) return `[${v.map((x) => (typeof x === "string" ? JSON.stringify(x) : toText(x))).join(", ")}]`;
  if (v === undefined) return "";
  return isRef(v) ? v.component : String(v);
}

const show = (v: Value) => (v === undefined ? "порожній слот" : `«${toText(v)}»`);

export function equal(a: Value, b: Value): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  if (isRef(a) && isRef(b) && a && b) return a.component === b.component;
  if (a === b) return true;
  const x = parseNumber(a);
  return x !== undefined && x === parseNumber(b);
}

/** Colours are signed 32-bit ARGB numbers, as on Android. */
export const parseColor = (hex: string): number => parseInt(hex.replace(/^(&H|#)/, "").padStart(8, "F"), 16) | 0;
