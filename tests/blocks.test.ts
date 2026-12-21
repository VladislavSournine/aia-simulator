import { describe, expect, test } from "vitest";
import { b, bool, evaluate, get, global, list, num, on, run, set, txt } from "./helpers";

const op = (type: string, OP: string, v: Record<string, string>) => b(type, { f: { OP }, v });
const AB = (x: string, y: string) => ({ A: x, B: y });

describe("math", () => {
  test.each([
    ["add", b("math_add", { m: '<mutation items="3"></mutation>', v: { NUM0: num(1), NUM1: num(2), NUM2: num(3) } }), 6],
    ["numeric text is a number", b("math_add", { m: '<mutation items="2"></mutation>', v: { NUM0: txt("2"), NUM1: num(3) } }), 5],
    ["division", b("math_division", { v: AB(num(7), num(2)) }), 3.5],
    ["power", b("math_power", { v: AB(num(2), num(5)) }), 32],
    ["modulo follows divisor sign", op("math_divide", "MODULO", { DIVIDEND: num(-7), DIVISOR: num(5) }), 3],
    ["remainder follows dividend sign", op("math_divide", "REMAINDER", { DIVIDEND: num(-7), DIVISOR: num(5) }), -2],
    ["quotient truncates", op("math_divide", "QUOTIENT", { DIVIDEND: num(-7), DIVISOR: num(5) }), -1],
    ["round goes to even", op("math_round", "ROUND", { NUM: num(2.5) }), 2],
    ["max", b("math_on_list", { m: '<mutation items="2"></mutation>', f: { OP: "MAX" }, v: { NUM0: num(4), NUM1: num(9) } }), 9],
    ["sin uses degrees", op("math_trig", "SIN", { NUM: num(90) }), 1],
    ["format as decimal", b("math_format_as_decimal", { v: { NUM: num(3.14159), PLACES: num(2) } }), "3.14"],
  ])("%s", (_n, expr, want) => expect(evaluate(expr)).toBe(want));

  test("random integer covers both ends of the range", () => {
    const expr = b("math_random_int", { v: { FROM: num(1), TO: num(6) } });
    expect(evaluate(expr, { random: () => 0 })).toBe(1);
    expect(evaluate(expr, { random: () => 0.9999 })).toBe(6);
  });

  test("adding a word is an error", () => {
    expect(() => evaluate(b("math_add", { m: '<mutation items="2"></mutation>', v: { NUM0: txt("кіт"), NUM1: num(1) } }))).toThrow(/кіт/);
  });

  test("division by zero is an error", () => {
    expect(() => evaluate(b("math_division", { v: AB(num(1), num(0)) }))).toThrow(/нуль/);
  });
});

describe("logic and text", () => {
  test.each([
    ["number equals numeric text", op("math_compare", "EQ", AB(num(5), txt("5"))), true],
    ["not", b("logic_negate", { v: { BOOL: bool(true) } }), false],
    ["or", op("logic_operation", "OR", AB(bool(false), bool(true))), true],
    ["join prints whole numbers without decimals", b("text_join", { m: '<mutation items="2"></mutation>', v: { ADD0: txt("n="), ADD1: num(3) } }), "n=3"],
    ["join limits long fractions", b("text_join", { m: '<mutation items="1"></mutation>', v: { ADD0: b("math_division", { v: AB(num(10), num(3)) }) } }), "3.33333"],
    ["segment is 1-based", b("text_segment", { v: { TEXT: txt("привіт"), START: num(2), LENGTH: num(3) } }), "рив"],
    ["starts at returns 0 when absent", b("text_starts_at", { v: { TEXT: txt("кіт"), PIECE: txt("x") } }), 0],
    ["upcase", op("text_changeCase", "UPCASE", { TEXT: txt("кіт") }), "КІТ"],
  ])("%s", (_n, expr, want) => expect(evaluate(expr)).toBe(want));

  test("AND does not evaluate the second part when the first is false", () => {
    expect(evaluate(op("logic_operation", "AND", AB(bool(false), b("math_division", { v: AB(num(1), num(0)) }))))).toBe(false);
  });
});

describe("lists", () => {
  const abc = list(txt("a"), txt("b"), txt("c"));
  test.each([
    ["select is 1-based", b("lists_select_item", { v: { LIST: abc, NUM: num(1) } }), "a"],
    ["length", b("lists_length", { v: { LIST: abc } }), 3],
    ["position", b("lists_position_in", { v: { ITEM: txt("c"), LIST: abc } }), 3],
    ["contains", b("lists_is_in", { v: { ITEM: txt("z"), LIST: abc } }), false],
  ])("%s", (_n, expr, want) => expect(evaluate(expr)).toBe(want));

  test("index past the end is an error", () => {
    expect(() => evaluate(b("lists_select_item", { v: { LIST: abc, NUM: num(4) } }))).toThrow(/4/);
  });

  test("adding changes the same list seen through another variable", () => {
    const { rt } = run([global("a", list(num(1))), global("b", num(0)), on("Form", "Screen1", "Initialize", [
      set("global b", get("global a")),
      b("lists_add_items", { m: '<mutation items="1"></mutation>', v: { LIST: get("global b"), ITEM0: num(2) } }),
    ])]);
    rt.start();
    expect(rt.globals.get("a")).toEqual([1, 2]);
  });
});

describe("control", () => {
  const init = (...body: string[]) => on("Form", "Screen1", "Initialize", body);
  const add = (n: string, v: string) => set(n, b("math_add", { m: '<mutation items="2"></mutation>', v: { NUM0: get(n), NUM1: v } }));
  const go = (...blocks: string[]) => { const r = run(blocks); r.rt.start(); return r; };

  test("if / else if / else takes only the first true branch", () => {
    const { rt } = go(global("r", num(0)), init(b("controls_if", {
      m: '<mutation elseif="1" else="1"></mutation>',
      v: { IF0: bool(false), IF1: bool(true) },
      s: { DO0: [set("global r", num(1))], DO1: [set("global r", num(2))], ELSE: [set("global r", num(3))] },
    })));
    expect(rt.globals.get("r")).toBe(2);
  });

  test("for range includes the end value", () => {
    const { rt } = go(global("r", num(0)), init(b("controls_forRange", {
      f: { VAR: "i" }, v: { START: num(1), END: num(4), STEP: num(1) }, s: { DO: [add("global r", get("i"))] } })));
    expect(rt.globals.get("r")).toBe(10);
  });

  test("break leaves the loop but not the handler", () => {
    const { rt } = go(global("r", num(0)), init(
      b("controls_forEach", { f: { VAR: "x" }, v: { LIST: list(num(1), num(2)) }, s: { DO: [add("global r", get("x")), b("controls_break")] } }),
      add("global r", num(10))));
    expect(rt.globals.get("r")).toBe(11);
  });

  test("endless loop is stopped with an error and the app stays usable", () => {
    const { rt, errors } = go(global("r", num(0)), init(b("controls_while", { v: { TEST: bool(true) }, s: { DO: [set("global r", num(1))] } })));
    expect(errors()).toHaveLength(1);
    expect(rt.globals.get("r")).toBe(1);
  });

  test("a huge loop with an empty body is stopped too", () => {
    const { errors } = go(init(b("controls_forRange", { f: { VAR: "i" }, v: { START: num(1), END: num(1e8), STEP: num(1) } })));
    expect(errors()).toHaveLength(1);
  });

  test("procedure with an argument returns a value", () => {
    const { rt } = go(global("r", num(0)),
      b("procedures_defreturn", { m: '<mutation><arg name="n"></arg></mutation>', f: { NAME: "twice", VAR0: "n" }, v: { RETURN: b("math_multiply", { m: '<mutation items="2"></mutation>', v: { NUM0: get("n"), NUM1: num(2) } }) } }),
      init(set("global r", b("procedures_callreturn", { m: '<mutation name="twice"><arg name="n"></arg></mutation>', f: { PROCNAME: "twice" }, v: { ARG0: num(21) } }))));
    expect(rt.globals.get("r")).toBe(42);
  });

  test("local variable shadows and does not leak", () => {
    const { rt, errors } = go(global("r", num(0)), init(
      b("local_declaration_statement", { m: '<mutation><localname name="k"></localname></mutation>', f: { VAR0: "k" }, v: { DECL0: num(7) }, s: { STACK: [set("global r", get("k"))] } }),
      set("global r", get("k"))));
    expect(rt.globals.get("r")).toBe(7);
    expect(errors()).toHaveLength(1);
  });

  test("disabled blocks are skipped", () => {
    const { rt } = go(global("r", num(1)), init(set("global r", num(9)).replace("<block ", '<block disabled="true" '), add("global r", num(1))));
    expect(rt.globals.get("r")).toBe(2);
  });
});
