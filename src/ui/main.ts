import "./tokens.css";
import "./style.css";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { startEditor } from "../editor/host";
import { loadProject, ProjectError, type ComponentNode, type Project } from "../engine/project";
import { Runtime, type Effect, type Storage } from "../engine/runtime";
import { SCHEMA } from "../engine/schema";
import { toBlob } from "../engine/mime";
import { toText, type Value } from "../engine/values";
import { cssColor, make, PhoneView } from "./phone";

const icons = import.meta.glob<string>("./icons/*.png", { eager: true, query: "?url", import: "default" });
const ICONS: Record<string, string> = {
  Form: "form", HorizontalArrangement: "horizontal", VerticalArrangement: "vertical", Label: "label", Button: "button",
  TextBox: "textbox", Image: "image", Canvas: "canvas", ImageSprite: "imageSprite", Ball: "ball", Clock: "clock",
  Sound: "sound", TinyDB: "tinyDB", Notifier: "notifier",
};
const KINDS = { component: "компонент", property: "властивість", event: "подія", method: "метод", block: "блок" };
const QUIET_EVENTS = new Set(["Timer", "Dragged"]);
const MAX_LOG = 200;
/** After a long freeze the app continues from where it was instead of rushing to catch up. */
const MAX_FRAME_MS = 250;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const phoneEl = $("phone");
const logEl = $("log");

let project: Project | undefined;
let rt: Runtime | undefined;
let view: PhoneView | undefined;
let urls = new Map<string, string>();
let playing = new Map<string, HTMLAudioElement>();
let selected = "";
let paused = false;
let drawnVersion = -1;
let lastFrame = performance.now();
let loads = 0;

// ---- Opening a project

async function open(name: string, bytes: Uint8Array) {
  const load = ++loads;
  document.body.classList.add("running");
  let next: Project;
  try {
    next = loadProject(bytes);
  } catch (e) {
    message(e instanceof ProjectError ? e.message : `Не вдалося відкрити ${name}: ${String(e)}`);
    return;
  }
  const nextUrls = new Map<string, string>();
  for (const [file, data] of next.assets) {
    nextUrls.set(file, URL.createObjectURL(toBlob(file, data)));
  }
  // Pictures must be ready before the start, otherwise sprites have no size yet.
  await Promise.all([...nextUrls].filter(([file]) => /\.(png|jpe?g|gif|webp|svg)$/i.test(file)).map(([, url]) => preload(url)));
  if (load !== loads) {
    for (const url of nextUrls.values()) URL.revokeObjectURL(url);
    return;
  }
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls = nextUrls;
  project = next;
  $("project-name").textContent = next.name;
  document.body.classList.add("loaded");
  restart();
}

function preload(url: string) {
  const img = new Image();
  img.src = url;
  return img.decode().catch(() => undefined);
}

function restart() {
  if (!project) return;
  const screen = project.screens[0]!;
  message("");
  for (const audio of playing.values()) audio.pause();
  playing = new Map();
  logEl.replaceChildren();
  rt = new Runtime(screen, { onEffect, storage: browserStorage(project.name) });
  view = new PhoneView(phoneEl, rt, screen.root, (name) => urls.get(name));
  view.sync();
  for (const issue of rt.issues) log("warning", `Не підтримується ${KINDS[issue.kind]}: ${issue.name}`);
  if (project.screens.length > 1) log("warning", `Показано лише ${screen.name}; інших екранів: ${project.screens.length - 1}`);
  if (!find(screen.root, selected)) selected = screen.name;
  $("screen-name").textContent = screen.name;
  setPaused(false);
  rt.start();
  renderTree(screen.root);
  drawnVersion = -1;
}

const find = (node: ComponentNode, name: string): ComponentNode | undefined =>
  node.name === name ? node : node.children.map((c) => find(c, name)).find(Boolean);

function browserStorage(name: string): Storage {
  const prefix = `tinydb/${name}/`;
  return {
    get: (k) => localStorage.getItem(prefix + k) ?? undefined,
    set: (k, v) => localStorage.setItem(prefix + k, v),
    delete: (k) => localStorage.removeItem(prefix + k),
    keys: () => Object.keys(localStorage).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)),
  };
}

// ---- Effects

function onEffect(effect: Effect) {
  switch (effect.kind) {
    case "sound": return play(effect.source);
    case "stopSound": return void playing.get(effect.source)?.pause();
    case "vibrate": return view?.vibrate(effect.ms);
    case "alert": return view?.toast(effect.text);
    case "dialog": return view?.showDialog(effect);
    case "draw": return view?.draw(effect);
    case "log": return log("info", effect.text);
    case "error": return log("error", `${effect.where}: ${effect.message}`);
    case "event": if (!QUIET_EVENTS.has(effect.event)) log("event", `${effect.component}.${effect.event}`);
  }
}

function play(source: string) {
  const url = urls.get(source);
  if (!url) return log("error", `Немає файлу ${source}`);
  playing.get(source)?.pause();
  const audio = new Audio(url);
  playing.set(source, audio);
  audio.play().catch((e: Error) => {
    if (e.name !== "AbortError") log("error", `Звук ${source} не відтворюється: ${e.message}`);
  });
}

function log(kind: "event" | "info" | "warning" | "error", text: string) {
  const last = logEl.lastElementChild as HTMLElement | null;
  if (last?.dataset.text === text) {
    const count = Number(last.dataset.count) + 1;
    last.dataset.count = String(count);
    last.textContent = `${text} ×${count}`;
    return;
  }
  const row = make("li", `log-${kind}`, text);
  row.dataset.text = text;
  row.dataset.count = "1";
  logEl.append(row);
  while (logEl.childElementCount > MAX_LOG) logEl.firstElementChild!.remove();
  logEl.scrollTop = logEl.scrollHeight;
}

function message(text: string) {
  $("message").textContent = text;
  $("message").hidden = !text;
}

// ---- Side panels

function renderTree(root: ComponentNode) {
  const row = (node: ComponentNode, depth: number): HTMLElement[] => {
    const button = make("button", "tree-row");
    button.type = "button";
    button.style.setProperty("--depth", String(depth));
    button.setAttribute("aria-pressed", String(node.name === selected));
    const icon = make("img");
    icon.alt = "";
    icon.src = icons[`./icons/${ICONS[node.type]}.png`] ?? "";
    icon.hidden = !ICONS[node.type];
    button.append(icon, make("span", "", node.name));
    button.addEventListener("click", () => {
      selected = node.name;
      for (const other of $("tree").children) other.setAttribute("aria-pressed", String(other === button));
      renderState();
    });
    return [button, ...node.children.flatMap((c) => row(c, depth + 1))];
  };
  $("tree").replaceChildren(...row(root, 0));
}

function showSize(value: number): string {
  if (value === -1) return "Автоматично";
  if (value === -2) return "На весь батьківський";
  return value <= -1000 ? `${-value - 1000}%` : String(value);
}

function table(id: string, rows: [string, Value, boolean][]) {
  const body = $(id);
  if (body.childElementCount !== rows.length || rows.some(([k], i) => (body.children[i] as HTMLElement).dataset.key !== k)) {
    body.replaceChildren(...rows.map(([key]) => {
      const row = make("div", "row");
      row.dataset.key = key;
      row.append(make("dt", "", key), make("dd"));
      return row;
    }));
  }
  rows.forEach(([key, value, isColor], i) => {
    const cell = body.children[i]!.lastElementChild as HTMLElement;
    const text = isColor
      ? value === 0 ? "За замовчуванням" : `#${(Number(value) >>> 0).toString(16).padStart(8, "0").slice(2).toUpperCase()}`
      : /^(Width|Height)$/.test(key) ? showSize(Number(value)) : toText(value);
    if (cell.textContent === text) return;
    cell.textContent = text;
    if (isColor && value !== 0) {
      const swatch = make("i", "swatch");
      swatch.style.backgroundColor = cssColor(Number(value));
      cell.prepend(swatch);
    }
  });
}

function renderState() {
  if (!rt || !project) return;
  table("globals", [...rt.globals].map(([k, v]) => [k, v, false]));
  const node = find(project.screens[0]!.root, selected);
  const schema = node && SCHEMA[node.type];
  $("selected-name").textContent = node ? `${node.name} (${node.type === "Form" ? "Screen" : node.type})` : "";
  table("properties", schema ? Object.keys(schema.props).sort().map((p) => [p, rt!.raw(selected, p), schema.colors.includes(p)]) : []);
}

// ---- Running

function setPaused(value: boolean) {
  paused = value;
  $("pause").textContent = value ? "Продовжити" : "Пауза";
  phoneEl.inert = value;
  $("viewer").classList.toggle("paused", value);
}

function frame(now: number) {
  requestAnimationFrame(frame);
  const elapsed = Math.min(MAX_FRAME_MS, now - lastFrame);
  lastFrame = now;
  if (!rt || !view) return;
  try {
    if (!paused) rt.advance(elapsed);
    if (rt.version !== drawnVersion) {
      drawnVersion = rt.version;
      view.sync();
      renderState();
    }
  } catch (e) {
    setPaused(true);
    message(`Програму зупинено через помилку: ${e instanceof Error ? e.message : String(e)}`);
  }
}
requestAnimationFrame(frame);

const openFile = async (file: File | undefined) => {
  if (file) await open(file.name, new Uint8Array(await file.arrayBuffer()));
};
const input = $<HTMLInputElement>("file");
for (const id of ["open", "open-empty"]) $(id).addEventListener("click", () => input.click());
input.addEventListener("change", () => {
  void openFile(input.files?.[0]);
  input.value = "";
});
$("restart").addEventListener("click", restart);
$("pause").addEventListener("click", () => setPaused(!paused));
$("wide").addEventListener("click", () => {
  const wide = document.body.classList.toggle("wide");
  $("wide").setAttribute("aria-pressed", String(wide));
  $("wide").textContent = wide ? "До редактора" : "Докладно";
});
$("close").addEventListener("click", () => {
  if (rt) setPaused(true);
  for (const audio of playing.values()) audio.pause();
  if (document.body.classList.contains("wide")) $("wide").click();
  document.body.classList.remove("running");
});
void startEditor($<HTMLIFrameElement>("editor"), (name, bytes) => void open(name, bytes));
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  void openFile(e.dataTransfer?.files[0]);
});

// The desktop app notices every new export in Downloads.
if (isTauri()) {
  void listen<string>("aia-exported", async ({ payload: name }) => {
    try {
      await open(name, new Uint8Array(await invoke<ArrayBuffer>("read_latest")));
      log("info", `Відкрито новий файл із Downloads: ${name}`);
    } catch (e) {
      message(`Не вдалося відкрити ${name}: ${String(e)}`);
    }
  });
}
