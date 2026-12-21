import { readFileSync } from "node:fs";
import { parseBlocks } from "../src/engine/blocks";
import { Runtime, type Effect, type RuntimeOptions } from "../src/engine/runtime";
import type { ComponentNode } from "../src/engine/project";

export const gameBytes = () => new Uint8Array(readFileSync("tests/fixtures/MoyaGra_u12.aia"));

const esc = (s: unknown) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
type Parts = { f?: Record<string, unknown>; v?: Record<string, string>; s?: Record<string, string[]>; m?: string };

/** Builds block XML in the same shape App Inventor saves. */
export function b(type: string, { f = {}, v = {}, s = {}, m = "" }: Parts = {}): string {
  const fields = Object.entries(f).map(([k, x]) => `<field name="${k}">${esc(x)}</field>`).join("");
  const values = Object.entries(v).map(([k, x]) => `<value name="${k}">${x}</value>`).join("");
  const stmts = Object.entries(s).map(([k, x]) => `<statement name="${k}">${chain(x)}</statement>`).join("");
  return `<block type="${type}" id="x">${m}${fields}${values}${stmts}</block>`;
}
const chain = (xs: string[]): string =>
  xs.length === 0 ? "" : xs[0]!.replace(/<\/block>$/, xs.length > 1 ? `<next>${chain(xs.slice(1))}</next></block>` : "</block>");

export const num = (n: number) => b("math_number", { f: { NUM: n } });
export const txt = (t: string) => b("text", { f: { TEXT: t } });
export const bool = (x: boolean) => b("logic_boolean", { f: { BOOL: x ? "TRUE" : "FALSE" } });
export const get = (n: string) => b("lexical_variable_get", { f: { VAR: n } });
export const set = (n: string, v: string) => b("lexical_variable_set", { f: { VAR: n }, v: { VALUE: v } });
export const global = (n: string, v: string) => b("global_declaration", { f: { NAME: n }, v: { VALUE: v } });
export const list = (...xs: string[]) =>
  b("lists_create_with", { m: `<mutation items="${xs.length}"></mutation>`, v: Object.fromEntries(xs.map((x, i) => [`ADD${i}`, x])) });
export const on = (type: string, name: string, event: string, body: string[]) =>
  b("component_event", { m: `<mutation component_type="${type}" is_generic="false" instance_name="${name}" event_name="${event}"></mutation>`, s: { DO: body } });
export const setProp = (type: string, name: string, prop: string, v: string) =>
  b("component_set_get", { m: `<mutation component_type="${type}" set_or_get="set" property_name="${prop}" is_generic="false" instance_name="${name}"></mutation>`, v: { VALUE: v } });
export const call = (type: string, name: string, method: string, ...args: string[]) =>
  b("component_method", { m: `<mutation component_type="${type}" method_name="${method}" is_generic="false" instance_name="${name}"></mutation>`, v: Object.fromEntries(args.map((a, i) => [`ARG${i}`, a])) });

export const node = (type: string, name: string, props: Record<string, string> = {}, children: ComponentNode[] = []): ComponentNode =>
  ({ type, name, props, children });

export function run(blocks: string[], components: ComponentNode[] = [], options: RuntimeOptions = {}) {
  const effects: Effect[] = [];
  const screen = { name: "Screen1", root: node("Form", "Screen1", {}, components), blocks: parseBlocks(`<xml>${blocks.join("")}</xml>`) };
  const rt = new Runtime(screen, { ...options, onEffect: (e) => effects.push(e) });
  return { rt, effects, errors: () => effects.filter((e) => e.kind === "error") };
}

/** Evaluates one expression through a global variable. */
export function evaluate(expr: string, options: RuntimeOptions = {}) {
  const { rt, errors } = run([global("r", expr)], [], options);
  rt.start();
  if (errors().length) throw new Error((errors()[0] as { message: string }).message);
  return rt.globals.get("r");
}
