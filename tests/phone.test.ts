import { beforeEach, expect, test, vi } from "vitest";
import { PhoneView } from "../src/ui/phone";
import type { ComponentNode } from "../src/engine/project";
import { b, call, get, global, node, num, on, run, set, setProp, txt } from "./helpers";

let host: HTMLElement;
beforeEach(() => { document.body.innerHTML = "<div></div>"; host = document.body.firstElementChild as HTMLElement; });

function show(blocks: string[], components: ComponentNode[]) {
  const r = run(blocks, components);
  const root = node("Form", "Screen1", { Title: "Тест" }, components);
  const view = new PhoneView(host, r.rt, root, (name) => `asset:${name}`);
  r.rt.start();
  view.sync();
  const el = (name: string) => host.querySelector<HTMLElement>(`[data-component="${name}"]`)!;
  return { ...r, view, el };
}

test("pressing a button runs its blocks and the label changes", () => {
  const { view, el } = show([on("Button", "B", "Click", [setProp("Label", "L", "Text", txt("Привіт"))])],
    [node("Label", "L", { Text: "0" }), node("Button", "B", { Text: "Старт" })]);
  expect(el("L").textContent).toBe("0");
  el("B").click();
  view.sync();
  expect(el("L").textContent).toBe("Привіт");
});

test("text from a project is never treated as HTML", () => {
  const { el } = show([], [node("Label", "L", { Text: "<img src=x>" })]);
  expect(el("L").querySelector("img")).toBeNull();
});

test("sprite follows its coordinates and hides when invisible", () => {
  const { rt, view, el } = show([], [node("Canvas", "C", {}, [node("ImageSprite", "S", { X: "20", Y: "30", Width: "80", Height: "80", Picture: "kit.png" })])]);
  expect([el("S").style.left, el("S").style.top]).toEqual(["20px", "30px"]);
  expect(el("S").getAttribute("src")).toBe("asset:kit.png");
  rt.set("S", "Visible", false);
  view.sync();
  expect(el("S").hidden).toBe(true);
});

test("typing in a text box reaches the blocks", () => {
  const { rt, el } = show([global("t", txt("")), on("TextBox", "T", "TextChanged", [
    set("global t", b("component_set_get", { m: '<mutation component_type="TextBox" set_or_get="get" property_name="Text" is_generic="false" instance_name="T"></mutation>' }))])], [node("TextBox", "T")]);
  const input = el("T") as HTMLInputElement;
  input.value = "кіт";
  input.dispatchEvent(new Event("input"));
  expect(rt.globals.get("t")).toBe("кіт");
});

test("the button chosen in a dialog is reported to the blocks", () => {
  const { rt, view, effects } = show([global("c", txt("")), global("n", num(0)),
    on("Notifier", "N", "AfterChoosing", [set("global c", get("choice"))]),
    on("Button", "B", "Click", [call("Notifier", "N", "ShowMessageDialog", txt("Рахунок"), txt("Кінець"), txt("Ще раз"))])],
    [node("Notifier", "N"), node("Button", "B")]);
  view.showDialog({ kind: "dialog", component: "N", type: "choose", message: "Ще?", title: "Гра", buttons: ["Так", "Ні"], cancelable: false });
  [...host.querySelectorAll("button")].find((x) => x.textContent === "Ні")!.click();
  expect(rt.globals.get("c")).toBe("Ні");
  expect(host.querySelector("[role=dialog]")).toBeNull();
  expect(effects.filter((e) => e.kind === "error")).toEqual([]);
});

test("vibration shows a badge that disappears, and a new one restarts the wait", () => {
  vi.useFakeTimers();
  try {
    const { view } = show([], []);
    const badge = host.querySelector<HTMLElement>(".phone-vibration")!;
    expect(badge.hidden).toBe(true);
    view.vibrate(100);
    expect(badge.hidden).toBe(false);
    vi.advanceTimersByTime(500);
    view.vibrate(100);
    vi.advanceTimersByTime(500);
    expect(badge.hidden).toBe(false);
    vi.advanceTimersByTime(200);
    expect(badge.hidden).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
