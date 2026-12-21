import { expect, test } from "vitest";
import { b, bool, global, node, num, on, run, set, txt, get } from "./helpers";

const forever = b("controls_while", { v: { TEST: bool(true) }, s: { DO: [] } });
const clock = (name: string) => node("Clock", name, { TimerInterval: "1" });

test("an endless loop in a timer is reported once and stops the program instead of freezing it", () => {
  const { rt, errors } = run([on("Clock", "Clock1", "Timer", [forever])], [clock("Clock1"), clock("Clock2")]);
  rt.start();
  const began = performance.now();
  rt.advance(100);
  expect(errors()).toEqual([{ kind: "error", where: "Clock1.Timer", message: expect.stringContaining("нескінченний цикл") }]);
  expect(performance.now() - began).toBeLessThan(1000);
  rt.set("Clock1", "TimerInterval", 1);
  rt.advance(100);
  expect(errors()).toHaveLength(1);
});

test("a procedure that calls itself forever in a timer stops the program too", () => {
  const again = b("procedures_callnoreturn", { m: '<mutation name="again"></mutation>', f: { PROCNAME: "again" } });
  const { rt, errors } = run([
    b("procedures_defnoreturn", { f: { NAME: "again" }, s: { STACK: [again] } }),
    on("Clock", "Clock1", "Timer", [again]),
  ], [clock("Clock1")]);
  rt.start();
  rt.advance(100);
  expect(errors()).toEqual([{ kind: "error", where: "Clock1.Timer", message: expect.stringContaining("сама себе") }]);
});

test("an ordinary mistake in a timer does not stop the program", () => {
  const { rt, errors } = run([
    global("r", num(0)),
    on("Clock", "Clock1", "Timer", [set("global r", b("math_add", { m: '<mutation items="2"></mutation>', v: { NUM0: get("global r"), NUM1: txt("кіт") } }))]),
  ], [clock("Clock1")]);
  rt.start();
  rt.advance(3);
  expect(errors()).toHaveLength(3);
});
