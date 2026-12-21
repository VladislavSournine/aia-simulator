import type { Block } from "./blocks";
import { BlockError, equal, isRef, parseColor, parseNumber, toBoolean, toList, toNumber, toText, type Value } from "./values";

/** What blocks may do to the outside world. */
export interface Host {
  random(): number;
  getProperty(component: string, property: string): Value;
  setProperty(component: string, property: string, value: Value): void;
  callMethod(component: string, method: string, args: Value[]): Value;
}

class BreakSignal extends Error {}
const MAX_STEPS = 1_000_000;

/** The program would never end by itself. */
export class EndlessError extends BlockError {}

export class Scope {
  private vars = new Map<string, Value>();
  constructor(private parent?: Scope) {}
  declare(name: string, value: Value) {
    this.vars.set(name, value);
    return this;
  }
  find(name: string): Map<string, Value> | undefined {
    return this.vars.has(name) ? this.vars : this.parent?.find(name);
  }
}

type Handler = (b: Block, s: Scope, i: Interpreter) => Value;

export class Interpreter {
  readonly globals = new Map<string, Value>();
  readonly procedures = new Map<string, Block>();
  private steps = 0;

  constructor(readonly host: Host) {}

  resetSteps() {
    this.steps = 0;
  }

  /** Runs a whole handler body; a stray "break" is reported instead of escaping. */
  runBody(blocks: Block[] | undefined, scope: Scope) {
    try {
      this.run(blocks, scope);
    } catch (e) {
      if (e instanceof BreakSignal) throw new BlockError("Блок «break» стоїть поза циклом.");
      throw e;
    }
  }

  run(blocks: Block[] | undefined, scope: Scope) {
    for (const block of blocks ?? []) this.exec(block, scope);
  }

  /** Counts blocks and loop turns, so even an empty endless loop is stopped. */
  private tick() {
    if (++this.steps > MAX_STEPS) throw new EndlessError("Схоже на нескінченний цикл. Таймери зупинено, виправте блоки й перезапустіть.");
  }

  exec(block: Block, scope: Scope): Value {
    this.tick();
    const handler = Object.hasOwn(HANDLERS, block.type) ? HANDLERS[block.type] : undefined;
    if (!handler) throw new BlockError(`Блок «${block.type}» поки не підтримується.`);
    return handler(block, scope, this);
  }

  value(block: Block, input: string, scope: Scope): Value {
    const inner = block.values[input];
    if (!inner) throw new BlockError(`У блоці «${block.type}» порожній слот ${input}.`);
    return this.exec(inner, scope);
  }

  num = (b: Block, input: string, s: Scope) => toNumber(this.value(b, input, s));
  text = (b: Block, input: string, s: Scope) => toText(this.value(b, input, s));
  bool = (b: Block, input: string, s: Scope) => toBoolean(this.value(b, input, s));
  list = (b: Block, input: string, s: Scope) => toList(this.value(b, input, s));

  /** Inputs of a growing block: ADD0, ADD1... */
  many(block: Block, prefix: string, scope: Scope): Value[] {
    const count = Number(block.mutation.items ?? Object.keys(block.values).filter((k) => k.startsWith(prefix)).length);
    return Array.from({ length: count }, (_, i) => this.value(block, prefix + i, scope));
  }

  loop(body: () => void): boolean {
    this.tick();
    try {
      body();
      return true;
    } catch (e) {
      if (e instanceof BreakSignal) return false;
      throw e;
    }
  }

  variable(name: string, scope: Scope): [Map<string, Value>, string] {
    const isGlobal = name.startsWith("global ");
    const key = isGlobal ? name.slice("global ".length) : name;
    const vars = isGlobal ? (this.globals.has(key) ? this.globals : undefined) : scope.find(key);
    if (!vars) throw new BlockError(`Змінної «${name}» тут не існує.`);
    return [vars, key];
  }

  callProcedure(block: Block, scope: Scope): Value {
    const name = block.fields.PROCNAME ?? block.mutation.name ?? "";
    const definition = this.procedures.get(name);
    if (!definition) throw new BlockError(`Процедури «${name}» не існує.`);
    const inner = new Scope();
    definition.names.forEach((arg, i) => inner.declare(arg, this.value(block, `ARG${i}`, scope)));
    if (definition.type === "procedures_defreturn") return this.value(definition, "RETURN", inner);
    this.runBody(definition.statements.STACK, inner);
    return undefined;
  }

  target(block: Block, scope: Scope): string {
    if (block.mutation.is_generic !== "true") return block.mutation.instance_name ?? block.fields.COMPONENT_SELECTOR ?? "";
    const ref = this.value(block, "COMPONENT", scope);
    if (!isRef(ref) || !ref) throw new BlockError("Потрібен компонент.");
    return ref.component;
  }
}

const divide = (a: number, b: number) => {
  if (b === 0) throw new BlockError("Ділення на нуль.");
  return a / b;
};
const roundEven = (n: number) => (Math.abs(n % 1) === 0.5 ? 2 * Math.round(n / 2) : Math.round(n));
const rad = (deg: number) => (deg * Math.PI) / 180;
/** Hides floating point noise such as sin(180) = 1.2e-16. */
const tidy = (n: number) => Number(n.toFixed(12));

const SINGLE: Record<string, (n: number) => number> = {
  ROOT: (n) => {
    if (n < 0) throw new BlockError("Корінь з від'ємного числа.");
    return Math.sqrt(n);
  },
  ABS: Math.abs, NEG: (n) => -n, LN: Math.log, EXP: Math.exp, ROUND: roundEven, CEILING: Math.ceil, FLOOR: Math.floor,
};
const TRIG: Record<string, (n: number) => number> = {
  SIN: (n) => Math.sin(rad(n)), COS: (n) => Math.cos(rad(n)), TAN: (n) => Math.tan(rad(n)),
  ASIN: (n) => Math.asin(n) / rad(1), ACOS: (n) => Math.acos(n) / rad(1), ATAN: (n) => Math.atan(n) / rad(1),
};
const COMPARE: Record<string, (a: number, b: number) => boolean> = {
  LT: (a, b) => a < b, LTE: (a, b) => a <= b, GT: (a, b) => a > b, GTE: (a, b) => a >= b,
};

const pick = <T>(table: Record<string, T>, b: Block): T => {
  const found = table[b.fields.OP ?? ""];
  if (!found) throw new BlockError(`Операція «${b.fields.OP}» у блоці «${b.type}» поки не підтримується.`);
  return found;
};
const single: Handler = (b, s, i) => pick(SINGLE, b)(i.num(b, "NUM", s));
const trig: Handler = (b, s, i) => tidy(pick(TRIG, b)(i.num(b, "NUM", s)));
const constant = (b: Block) => b.fields.BOOL === "TRUE";
const color: Handler = (b) => parseColor(b.fields.COLOR ?? "#000000");
const compareEqual: Handler = (b, s, i) => equal(i.value(b, "A", s), i.value(b, "B", s)) === (b.fields.OP !== "NEQ");
const logic: Handler = (b, s, i) => {
  const inputs = ["A", "B", ...Object.keys(b.values).filter((k) => k.startsWith("BOOL"))];
  const isAnd = b.fields.OP === "AND";
  for (const input of inputs) if (i.bool(b, input, s) !== isAnd) return !isAnd;
  return isAnd;
};
/** Checks a 1-based list index and returns it 0-based. */
const at = (list: Value[], index: number, max = list.length) => {
  if (!Number.isInteger(index) || index < 1 || index > max)
    throw new BlockError(`У списку немає елемента номер ${toText(index)}, довжина списку ${list.length}.`);
  return index - 1;
};
const copy = (v: Value): Value => (Array.isArray(v) ? v.map(copy) : v);
const locals: (b: Block, s: Scope, i: Interpreter) => Scope = (b, s, i) => {
  const inner = new Scope(s);
  b.names.forEach((name, n) => inner.declare(name, i.value(b, `DECL${n}`, s)));
  return inner;
};

const HANDLERS: Record<string, Handler> = {
  // Control
  controls_if: (b, s, i) => {
    for (let n = 0; n <= Number(b.mutation.elseif ?? 0); n++) {
      if (i.bool(b, `IF${n}`, s)) return i.run(b.statements[`DO${n}`], s) as undefined;
    }
    i.run(b.statements.ELSE, s);
  },
  controls_choose: (b, s, i) => i.value(b, i.bool(b, "TEST", s) ? "THENRETURN" : "ELSERETURN", s),
  controls_forRange: (b, s, i) => {
    const [start, end, step] = [i.num(b, "START", s), i.num(b, "END", s), i.num(b, "STEP", s)];
    if (step === 0 && start !== end) throw new BlockError("Крок циклу дорівнює нулю.");
    for (let n = start; step < 0 ? n >= end : n <= end; n += step) {
      if (!i.loop(() => i.run(b.statements.DO, new Scope(s).declare(b.fields.VAR ?? "", n))) || step === 0) break;
    }
  },
  controls_forEach: (b, s, i) => {
    for (const item of [...i.list(b, "LIST", s)]) {
      if (!i.loop(() => i.run(b.statements.DO, new Scope(s).declare(b.fields.VAR ?? "", item)))) break;
    }
  },
  controls_while: (b, s, i) => {
    while (i.bool(b, "TEST", s)) if (!i.loop(() => i.run(b.statements.DO, s))) break;
  },
  controls_break: () => {
    throw new BreakSignal();
  },
  controls_do_then_return: (b, s, i) => {
    i.run(b.statements.STM, s);
    return i.value(b, "VALUE", s);
  },
  controls_eval_but_ignore: (b, s, i) => void i.value(b, "VALUE", s),

  // Logic
  logic_boolean: constant,
  logic_false: constant,
  logic_negate: (b, s, i) => !i.bool(b, "BOOL", s),
  logic_compare: compareEqual,
  logic_operation: logic,
  logic_or: logic,

  // Math
  math_number: (b) => Number(b.fields.NUM),
  math_compare: (b, s, i) =>
    b.fields.OP === "EQ" || b.fields.OP === "NEQ" ? compareEqual(b, s, i) : pick(COMPARE, b)(i.num(b, "A", s), i.num(b, "B", s)),
  math_add: (b, s, i) => i.many(b, "NUM", s).map(toNumber).reduce((x, y) => x + y, 0),
  math_multiply: (b, s, i) => i.many(b, "NUM", s).map(toNumber).reduce((x, y) => x * y, 1),
  math_subtract: (b, s, i) => i.num(b, "A", s) - i.num(b, "B", s),
  math_division: (b, s, i) => divide(i.num(b, "A", s), i.num(b, "B", s)),
  math_power: (b, s, i) => i.num(b, "A", s) ** i.num(b, "B", s),
  math_divide: (b, s, i) => {
    const [x, y] = [i.num(b, "DIVIDEND", s), i.num(b, "DIVISOR", s)];
    const ratio = divide(x, y);
    if (b.fields.OP === "MODULO") return x - y * Math.floor(ratio);
    return b.fields.OP === "REMAINDER" ? x % y : Math.trunc(ratio);
  },
  math_random_int: (b, s, i) => {
    const [x, y] = [i.num(b, "FROM", s), i.num(b, "TO", s)];
    const low = Math.ceil(Math.min(x, y));
    return low + Math.floor(i.host.random() * (Math.floor(Math.max(x, y)) - low + 1));
  },
  math_random_float: (_b, _s, i) => i.host.random(),
  math_on_list: (b, s, i) => Math[b.fields.OP === "MIN" ? "min" : "max"](...i.many(b, "NUM", s).map(toNumber)),
  math_single: single, math_abs: single, math_neg: single, math_round: single, math_ceiling: single, math_floor: single,
  math_trig: trig, math_cos: trig, math_tan: trig,
  math_atan2: (b, s, i) => tidy(Math.atan2(i.num(b, "Y", s), i.num(b, "X", s)) / rad(1)),
  math_convert_angles: (b, s, i) => (b.fields.OP === "DEGREES_TO_RADIANS" ? rad(i.num(b, "NUM", s)) : i.num(b, "NUM", s) / rad(1)),
  math_format_as_decimal: (b, s, i) => {
    const places = i.num(b, "PLACES", s);
    if (!Number.isInteger(places) || places < 0 || places > 100) throw new BlockError("Кількість знаків має бути цілим числом від 0.");
    return i.num(b, "NUM", s).toFixed(places);
  },
  math_is_a_number: (b, s, i) => {
    const v = i.value(b, "NUM", s);
    if (b.fields.OP === "NUMBER") return parseNumber(v) !== undefined;
    return pick({ BASE10: /^\d+$/, HEXADECIMAL: /^[\da-f]+$/i, BINARY: /^[01]+$/ }, b).test(toText(v));
  },

  // Text
  text: (b) => b.fields.TEXT ?? "",
  text_join: (b, s, i) => i.many(b, "ADD", s).map(toText).join(""),
  text_length: (b, s, i) => i.text(b, "VALUE", s).length,
  text_isEmpty: (b, s, i) => i.text(b, "VALUE", s) === "",
  text_compare: (b, s, i) => {
    const [x, y] = [i.text(b, "TEXT1", s), i.text(b, "TEXT2", s)];
    return pick({ EQUAL: x === y ? "+" : "-", NEQ: x !== y ? "+" : "-", LT: x < y ? "+" : "-", GT: x > y ? "+" : "-" }, b) === "+";
  },
  text_trim: (b, s, i) => i.text(b, "TEXT", s).trim(),
  text_changeCase: (b, s, i) => {
    const t = i.text(b, "TEXT", s);
    return pick<() => string>({ UPCASE: () => t.toUpperCase(), DOWNCASE: () => t.toLowerCase() }, b)();
  },
  text_starts_at: (b, s, i) => i.text(b, "TEXT", s).indexOf(i.text(b, "PIECE", s)) + 1,
  text_contains: (b, s, i) => {
    const t = i.text(b, "TEXT", s);
    const piece = i.value(b, "PIECE", s);
    const has = (p: Value) => t.includes(toText(p));
    return pick<() => boolean>({ CONTAINS: () => has(piece), CONTAINS_ANY: () => toList(piece).some(has), CONTAINS_ALL: () => toList(piece).every(has) }, b)();
  },
  text_split: (b, s, i) => {
    const [t, sep] = [i.text(b, "TEXT", s), i.text(b, "AT", s)];
    const cut = t.indexOf(sep);
    return pick<() => Value>({
      SPLIT: () => t.split(sep),
      SPLITATFIRST: () => (cut < 0 ? [t] : [t.slice(0, cut), t.slice(cut + sep.length)]),
    }, b)();
  },
  text_split_at_spaces: (b, s, i) => i.text(b, "TEXT", s).trim().split(/\s+/),
  text_segment: (b, s, i) => {
    const [t, start, length] = [i.text(b, "TEXT", s), i.num(b, "START", s), i.num(b, "LENGTH", s)];
    if (start < 1 || length < 0 || start - 1 + length > t.length) throw new BlockError(`Фрагмент виходить за межі тексту «${t}».`);
    return t.slice(start - 1, start - 1 + length);
  },
  text_replace_all: (b, s, i) => i.text(b, "TEXT", s).replaceAll(i.text(b, "SEGMENT", s), () => i.text(b, "REPLACEMENT", s)),
  text_reverse: (b, s, i) => [...i.text(b, "VALUE", s)].reverse().join(""),
  text_is_string: (b, s, i) => typeof i.value(b, "ITEM", s) === "string",

  // Lists
  lists_create_with: (b, s, i) => i.many(b, "ADD", s),
  lists_add_items: (b, s, i) => void i.list(b, "LIST", s).push(...i.many(b, "ITEM", s)),
  lists_is_in: (b, s, i) => {
    const item = i.value(b, "ITEM", s);
    return i.list(b, "LIST", s).some((x) => equal(x, item));
  },
  lists_length: (b, s, i) => i.list(b, "LIST", s).length,
  lists_is_empty: (b, s, i) => i.list(b, "LIST", s).length === 0,
  lists_pick_random_item: (b, s, i) => {
    const list = i.list(b, "LIST", s);
    if (!list.length) throw new BlockError("Список порожній.");
    return list[Math.floor(i.host.random() * list.length)];
  },
  lists_position_in: (b, s, i) => {
    const item = i.value(b, "ITEM", s);
    return i.list(b, "LIST", s).findIndex((x) => equal(x, item)) + 1;
  },
  lists_select_item: (b, s, i) => {
    const list = i.list(b, "LIST", s);
    return list[at(list, i.num(b, "NUM", s))];
  },
  lists_insert_item: (b, s, i) => {
    const list = i.list(b, "LIST", s);
    list.splice(at(list, i.num(b, "INDEX", s), list.length + 1), 0, i.value(b, "ITEM", s));
  },
  lists_replace_item: (b, s, i) => {
    const list = i.list(b, "LIST", s);
    list[at(list, i.num(b, "NUM", s))] = i.value(b, "ITEM", s);
  },
  lists_remove_item: (b, s, i) => {
    const list = i.list(b, "LIST", s);
    list.splice(at(list, i.num(b, "INDEX", s)), 1);
  },
  lists_append_list: (b, s, i) => void i.list(b, "LIST0", s).push(...i.list(b, "LIST1", s)),
  lists_copy: (b, s, i) => copy(i.list(b, "LIST", s)),
  lists_is_list: (b, s, i) => Array.isArray(i.value(b, "ITEM", s)),
  lists_reverse: (b, s, i) => [...i.list(b, "LIST", s)].reverse(),
  lists_join_with_separator: (b, s, i) => {
    const separator = i.text(b, "SEPARATOR", s);
    return i.list(b, "LIST", s).map(toText).join(separator);
  },

  // Variables and procedures
  lexical_variable_get: (b, s, i) => {
    const [vars, key] = i.variable(b.eventParam ?? b.fields.VAR ?? "", s);
    return vars.get(key);
  },
  lexical_variable_set: (b, s, i) => {
    const value = i.value(b, "VALUE", s);
    const [vars, key] = i.variable(b.eventParam ?? b.fields.VAR ?? "", s);
    vars.set(key, value);
  },
  local_declaration_statement: (b, s, i) => i.run(b.statements.STACK, locals(b, s, i)) as undefined,
  local_declaration_expression: (b, s, i) => i.value(b, "RETURN", locals(b, s, i)),
  procedures_callnoreturn: (b, s, i) => i.callProcedure(b, s),
  procedures_callreturn: (b, s, i) => i.callProcedure(b, s),

  // Components
  component_component_block: (b) => ({ component: b.mutation.instance_name ?? b.fields.COMPONENT_SELECTOR ?? "" }),
  component_set_get: (b, s, i) => {
    const property = b.mutation.property_name ?? b.fields.PROP ?? "";
    if (b.mutation.set_or_get === "get") return i.host.getProperty(i.target(b, s), property);
    i.host.setProperty(i.target(b, s), property, i.value(b, "VALUE", s));
  },
  component_method: (b, s, i) => {
    const count = Object.keys(b.values).filter((k) => k.startsWith("ARG")).length;
    const args = Array.from({ length: count }, (_, n) => i.value(b, `ARG${n}`, s));
    return i.host.callMethod(i.target(b, s), b.mutation.method_name ?? "", args);
  },

  // Colours
  ...Object.fromEntries(
    ["black", "white", "red", "pink", "orange", "yellow", "green", "cyan", "blue", "magenta", "light_gray", "gray", "dark_gray"].map((c) => [`color_${c}`, color]),
  ),
  color_make_color: (b, s, i) => {
    const [r = 0, g = 0, bl = 0, a = 255] = i.list(b, "COLORLIST", s).map(toNumber);
    return ((a & 255) << 24) | ((r & 255) << 16) | ((g & 255) << 8) | (bl & 255);
  },
};

export const isSupportedBlock = (type: string) => Object.hasOwn(HANDLERS, type);
