import { describe, expect, test } from "vitest";
import { loadProject } from "../src/engine/project";
import { Runtime, type Effect } from "../src/engine/runtime";
import { b, bool, call, gameBytes, get, global, node, num, on, run, set, setProp, txt } from "./helpers";

const add1 = (n: string) => set(n, b("math_add", { m: '<mutation items="2"></mutation>', v: { NUM0: get(n), NUM1: num(1) } }));

describe("MoyaGra_u12", () => {
  function game(random = () => 0.5) {
    const effects: Effect[] = [];
    const rt = new Runtime(loadProject(gameBytes()).screens[0]!, { random, onEffect: (e) => effects.push(e) });
    rt.setSize("Canvas1", 320, 400);
    rt.start();
    const tap = (x: number, y: number) => { rt.touchDown("Canvas1", x, y); rt.touchUp("Canvas1", x, y); };
    const tapCat = () => tap(Number(rt.get("ImageSprite1", "X")) + 40, Number(rt.get("ImageSprite1", "Y")) + 40);
    const sounds = () => effects.filter((e) => e.kind === "sound").map((e) => (e as { source: string }).source);
    return { rt, effects, tap, tapCat, sounds, errors: () => effects.filter((e) => e.kind === "error") };
  }

  test("everything the game uses is supported", () => expect(game().rt.issues).toEqual([]));

  test("nothing moves before Start", () => {
    const { rt } = game();
    rt.advance(5000);
    expect(rt.get("ImageSprite1", "X")).toBe(20);
    expect(rt.globals.get("chas")).toBe(30);
  });

  test("catching the cat scores once, meows, vibrates and moves the cat", () => {
    const { rt, tapCat, sounds, effects, errors } = game();
    rt.fire("ButtonStart", "Click");
    tapCat();
    expect(rt.globals.get("baly")).toBe(1);
    expect(rt.get("Label1", "Text")).toBe("Бали: 1");
    expect(sounds()).toEqual(["miau.mp3"]);
    expect(effects).toContainEqual({ kind: "vibrate", ms: 100 });
    expect(rt.get("ImageSprite1", "X")).toBe(120);
    expect(errors()).toEqual([]);
  });

  test("cat jumps faster after 5 points", () => {
    const { rt, tapCat } = game();
    rt.fire("ButtonStart", "Click");
    for (let i = 0; i < 5; i++) tapCat();
    expect(rt.get("Clock1", "TimerInterval")).toBe(850);
  });

  test("a miss with zero points ends the game", () => {
    const { rt, tap, sounds } = game();
    rt.fire("ButtonStart", "Click");
    tap(300, 390);
    expect(rt.globals.get("baly")).toBe(-1);
    expect(rt.get("Label2", "Text")).toBe("Game Over");
    expect(rt.get("Clock2", "TimerEnabled")).toBe(false);
    expect(sounds()).toEqual(["murr.mp3"]);
  });

  test("time runs out after 30 seconds", () => {
    const { rt } = game();
    rt.fire("ButtonStart", "Click");
    rt.advance(29_999);
    expect(rt.get("Label2", "Text")).toBe("Час: 1");
    rt.advance(1);
    expect(rt.get("Label2", "Text")).toBe("Гра закінчена!");
    rt.advance(5000);
    expect(rt.globals.get("chas")).toBe(0);
  });
});

describe("components", () => {
  test("changing the interval restarts the current wait", () => {
    const { rt } = run([global("n", num(0)), on("Clock", "C", "Timer", [add1("global n")])], [node("Clock", "C")]);
    rt.start();
    rt.advance(900);
    rt.set("C", "TimerInterval", 500);
    rt.advance(499);
    expect(rt.globals.get("n")).toBe(0);
    rt.advance(1);
    expect(rt.globals.get("n")).toBe(1);
  });

  test("sound ignores plays inside MinimumInterval", () => {
    const { rt, effects } = run([on("Button", "B", "Click", [call("Sound", "S", "Play")])],
      [node("Button", "B"), node("Sound", "S", { Source: "a.mp3" })]);
    rt.start();
    rt.advance(1);
    rt.fire("B", "Click");
    rt.advance(499);
    rt.fire("B", "Click");
    rt.advance(1);
    rt.fire("B", "Click");
    expect(effects.filter((e) => e.kind === "sound")).toHaveLength(2);
  });

  const field = (props: Record<string, string>, more: ReturnType<typeof node>[] = []) =>
    [node("Canvas", "Cv", {}, [node("Ball", "Ball1", props), ...more])];

  test("ball moves along its heading and reports the edge", () => {
    const { rt } = run([global("edge", num(0)), on("Ball", "Ball1", "EdgeReached", [
      set("global edge", get("edge")), call("Ball", "Ball1", "Bounce", get("edge"))])],
      field({ X: "80", Y: "50", Speed: "10", Heading: "0" }));
    rt.setSize("Cv", 100, 100);
    rt.start();
    rt.advance(100);
    expect(rt.get("Ball1", "X")).toBe(90);
    expect(rt.globals.get("edge")).toBe(0);
    rt.advance(100);
    expect(rt.globals.get("edge")).toBe(3);
    expect(rt.get("Ball1", "X")).toBe(90);
    rt.advance(100);
    expect(rt.get("Ball1", "X")).toBeCloseTo(80);
  });

  test("collision fires once while sprites keep touching", () => {
    const { rt } = run([global("n", num(0)), on("Ball", "Ball1", "CollidedWith", [add1("global n")])],
      field({ X: "0", Y: "0" }, [node("ImageSprite", "Wall", { X: "50", Y: "0", Width: "20", Height: "20" })]));
    rt.setSize("Cv", 200, 200);
    rt.start();
    rt.set("Ball1", "X", 45);
    rt.set("Ball1", "X", 46);
    expect(rt.globals.get("n")).toBe(1);
  });

  test("a drag is not a tap on the canvas", () => {
    const { rt } = run([global("tap", num(0)), global("drag", num(0)),
      on("Canvas", "Cv", "Touched", [add1("global tap")]), on("Canvas", "Cv", "Dragged", [add1("global drag")])], field({ X: "90", Y: "90" }));
    rt.setSize("Cv", 100, 100);
    rt.start();
    rt.touchDown("Cv", 10, 10); rt.touchMove("Cv", 12, 12); rt.touchMove("Cv", 50, 50); rt.touchUp("Cv", 50, 50);
    expect(rt.globals.get("tap")).toBe(0);
    expect(rt.globals.get("drag")).toBe(1);
  });

  test("TinyDB keeps values between runs and returns the default for a new tag", () => {
    const storage = new Map<string, string>();
    const store = { get: (k: string) => storage.get(k), set: (k: string, v: string) => void storage.set(k, v), delete: (k: string) => void storage.delete(k), keys: () => [...storage.keys()] };
    const first = run([on("Form", "Screen1", "Initialize", [call("TinyDB", "T", "StoreValue", txt("best"), num(7))])], [node("TinyDB", "T")], { storage: store });
    first.rt.start();
    const second = run([global("a", num(0)), global("b", num(0)), on("Form", "Screen1", "Initialize", [
      set("global a", call("TinyDB", "T", "GetValue", txt("best"), num(0))),
      set("global b", call("TinyDB", "T", "GetValue", txt("new"), num(5)))])], [node("TinyDB", "T")], { storage: store });
    second.rt.start();
    expect([second.rt.globals.get("a"), second.rt.globals.get("b")]).toEqual([7, 5]);
  });

  test("an error in one handler does not stop the next one", () => {
    const { rt, errors } = run([global("n", num(0)), on("Button", "B", "Click", [
      setProp("Label", "L", "Text", b("math_division", { v: { A: num(1), B: num(0) } }))]),
      on("Button", "B2", "Click", [add1("global n")])], [node("Button", "B"), node("Button", "B2"), node("Label", "L")]);
    rt.start();
    rt.fire("B", "Click");
    rt.fire("B2", "Click");
    expect(errors()).toHaveLength(1);
    expect(rt.globals.get("n")).toBe(1);
  });

  test("unsupported parts are named before the app runs", () => {
    const { rt } = run([on("Button", "B", "Click", [b("lists_sort"), call("Camera", "Cam", "TakePicture"), setProp("Button", "B", "Shadow", bool(true))])],
      [node("Button", "B"), node("Camera", "Cam")]);
    expect(rt.issues.map((i) => i.name).sort()).toEqual(["Button.Shadow", "Camera", "Camera.TakePicture", "lists_sort"]);
  });
});
