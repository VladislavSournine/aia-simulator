import type { Block } from "./blocks";
import { EndlessError, Interpreter, isSupportedBlock, Scope, type Host } from "./interpreter";
import type { ComponentNode, Screen } from "./project";
import { SCHEMA } from "./schema";
import { BlockError, isRef, parseColor, toBoolean, toNumber, toText, type Value } from "./values";

export type Effect =
  | { kind: "sound"; source: string }
  | { kind: "stopSound"; source: string }
  | { kind: "vibrate"; ms: number }
  | { kind: "alert"; text: string }
  | { kind: "dialog"; component: string; type: "message" | "choose" | "text"; message: string; title: string; buttons: string[]; cancelable: boolean }
  | { kind: "draw"; canvas: string; op: string; args: Value[]; color: number; lineWidth: number; fontSize: number }
  | { kind: "log"; text: string }
  | { kind: "event"; component: string; event: string }
  | { kind: "error"; where: string; message: string };

export interface Storage {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
  delete(key: string): void;
  keys(): string[];
}
export interface RuntimeOptions {
  random?: () => number;
  storage?: Storage;
  onEffect?: (effect: Effect) => void;
}
export interface Issue {
  kind: "component" | "property" | "event" | "method" | "block";
  name: string;
}

interface Component {
  name: string;
  type: string;
  props: Map<string, Value>;
  parent?: string;
}
interface Timer {
  due: number;
  order: number;
}
interface Gesture {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  dragging: boolean;
  sprites: string[];
}

const HALF_FINGER = 12;
const isSprite = (type: string) => type === "ImageSprite" || type === "Ball";

export class Runtime implements Host {
  readonly issues: Issue[] = [];
  /** Grows on every change, so the interface knows when to redraw. */
  version = 0;
  private components = new Map<string, Component>();
  private sizes = new Map<string, { width: number; height: number }>();
  private handlers = new Map<string, Block[]>();
  private interpreter = new Interpreter(this);
  private globalBlocks: Block[] = [];
  private timers = new Map<string, Timer>();
  private lastPlayed = new Map<string, number>();
  private collisions = new Set<string>();
  private gestures = new Map<string, Gesture>();
  private now = 0;
  private timerOrder = 0;
  private depth = 0;
  private started = false;

  constructor(private screen: Screen, private options: RuntimeOptions = {}) {
    this.addComponent(screen.root);
    for (const block of screen.blocks) this.addTopBlock(block);
  }

  get globals() {
    return this.interpreter.globals;
  }

  random() {
    return (this.options.random ?? Math.random)();
  }

  start() {
    this.started = true;
    for (const block of this.globalBlocks) {
      const name = block.fields.NAME ?? "";
      this.guard(`global ${name}`, () => this.globals.set(name, this.interpreter.value(block, "VALUE", new Scope())));
    }
    for (const c of this.components.values()) this.restartTimer(c);
    this.fire(this.screen.name, "Initialize");
  }

  setSize(name: string, width: number, height: number) {
    this.sizes.set(name, { width, height });
  }

  // ---- Time

  advance(ms: number) {
    const target = this.now + ms;
    for (;;) {
      let next: [string, Timer] | undefined;
      for (const entry of this.timers) {
        const t = entry[1];
        if (t.due <= target && (!next || t.due < next[1].due || (t.due === next[1].due && t.order < next[1].order))) next = entry;
      }
      if (!next) break;
      const [name, timer] = next;
      this.now = timer.due;
      const c = this.component(name);
      if (c.type === "Clock") this.fire(name, "Timer");
      else this.moveSprite(c);
      // The handler may have stopped or restarted this timer itself.
      if (this.timers.get(name) === timer) this.restartTimer(c);
    }
    this.now = target;
  }

  private restartTimer(c: Component) {
    if (!this.started) return;
    const [enabled, interval] = c.type === "Clock" ? ["TimerEnabled", "TimerInterval"] : ["Enabled", "Interval"];
    if (c.type !== "Clock" && !isSprite(c.type)) return;
    this.timers.delete(c.name);
    if (!c.props.get(enabled!)) return;
    const wait = Math.max(1, Number(c.props.get(interval!)));
    this.timers.set(c.name, { due: this.now + wait, order: this.timerOrder++ });
  }

  // ---- Events

  fire(component: string, event: string, ...args: Value[]) {
    const blocks = this.handlers.get(`${component}.${event}`);
    if (!blocks) return;
    this.emit({ kind: "event", component, event });
    const params = SCHEMA[this.component(component).type]?.events[event] ?? [];
    for (const block of blocks) {
      const scope = new Scope();
      params.forEach((p, i) => scope.declare(p, args[i]));
      this.guard(`${component}.${event}`, () => this.interpreter.runBody(block.statements.DO, scope));
    }
  }

  private guard(where: string, action: () => void) {
    if (this.depth === 0) this.interpreter.resetSteps();
    this.depth++;
    try {
      action();
    } catch (e) {
      if (e instanceof EndlessError || e instanceof RangeError) this.stopTimers();
      if (e instanceof RangeError) this.emit({ kind: "error", where, message: "Процедура або подія викликає сама себе без кінця. Таймери зупинено, виправте блоки й перезапустіть." });
      else this.emit({ kind: "error", where, message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.depth--;
      this.version++;
    }
  }

  /** A timer would repeat the same endless handler many times a second and freeze the window. */
  private stopTimers() {
    this.started = false;
    this.timers.clear();
  }

  private emit(effect: Effect) {
    this.options.onEffect?.(effect);
  }

  // ---- Properties

  get(component: string, property: string): Value {
    return this.getProperty(component, property);
  }

  set(component: string, property: string, value: Value) {
    this.guard(`${component}.${property}`, () => this.setProperty(component, property, value));
  }

  getProperty(name: string, property: string): Value {
    const c = this.component(name);
    if (property === "Width" || property === "Height") return this.size(c)[property === "Width" ? "width" : "height"];
    this.requireProperty(c, property);
    return c.props.get(property);
  }

  /** The value as designed or set by blocks: a size may be -1 (automatic), -2 (fill) or a percentage. */
  raw(name: string, property: string): Value {
    return this.component(name).props.get(property);
  }

  setProperty(name: string, property: string, value: Value): void {
    const c = this.component(name);
    const percent = /^(Width|Height)Percent$/.exec(property);
    if (percent) return this.setProperty(name, percent[1]!, -1000 - toNumber(value));
    this.requireProperty(c, property);
    const before = c.props.get(property);
    c.props.set(property, convert(SCHEMA[c.type]!.props[property], value));
    this.version++;
    if (["TimerEnabled", "TimerInterval", "Enabled", "Interval"].includes(property)) this.restartTimer(c);
    if (isSprite(c.type) && property !== "Z") this.spriteChanged(c);
    if (c.type === "TextBox" && property === "Text" && before !== c.props.get("Text")) this.fire(name, "TextChanged");
  }

  private requireProperty(c: Component, property: string) {
    if (!c.props.has(property)) throw new BlockError(`Властивість «${c.type}.${property}» поки не підтримується.`);
  }

  private component(name: string): Component {
    const c = this.components.get(name);
    if (!c) throw new BlockError(`Компонента «${name}» не існує або він не підтримується.`);
    return c;
  }

  private num(c: Component, property: string) {
    return Number(c.props.get(property));
  }

  private size(c: Component): { width: number; height: number } {
    if (c.type === "Ball") return { width: 2 * this.num(c, "Radius"), height: 2 * this.num(c, "Radius") };
    const measured = this.sizes.get(c.name);
    const side = (property: string, fallback: number) => {
      const value = Number(c.props.get(property) ?? -1);
      return value >= 0 ? value : fallback;
    };
    return { width: side("Width", measured?.width ?? 0), height: side("Height", measured?.height ?? 0) };
  }

  // ---- Methods

  callMethod(name: string, method: string, args: Value[]): Value {
    const c = this.component(name);
    if (!SCHEMA[c.type]!.methods.includes(method)) throw new BlockError(`Метод «${c.type}.${method}» поки не підтримується.`);
    this.version++;
    if (isSprite(c.type)) return this.callSprite(c, method, args);
    switch (c.type) {
      case "Sound": return this.callSound(c, method, args);
      case "Clock": return readClock(method, args);
      case "TinyDB": return this.callTinyDB(c, method, args);
      case "Notifier": return this.callNotifier(c, method, args);
      case "Canvas":
        this.emit({ kind: "draw", canvas: name, op: method, args, color: this.num(c, "PaintColor"), lineWidth: this.num(c, "LineWidth"), fontSize: this.num(c, "FontSize") });
    }
    return undefined;
  }

  private callSound(c: Component, method: string, args: Value[]): Value {
    const source = toText(c.props.get("Source"));
    if (method === "Vibrate") this.emit({ kind: "vibrate", ms: toNumber(args[0]) });
    else if (method === "Play" || method === "Resume") {
      if (!source) throw new BlockError(`У ${c.name} не вибрано звуковий файл.`);
      const last = this.lastPlayed.get(c.name);
      if (method === "Play" && last !== undefined && this.now < last + this.num(c, "MinimumInterval")) return undefined;
      this.lastPlayed.set(c.name, this.now);
      this.emit({ kind: "sound", source });
    } else this.emit({ kind: "stopSound", source });
    return undefined;
  }

  private callTinyDB(c: Component, method: string, args: Value[]): Value {
    const storage = (this.options.storage ??= memoryStorage());
    const prefix = `${toText(c.props.get("Namespace"))}/`;
    const tags = () => storage.keys().filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)).sort();
    const key = prefix + toText(args[0]);
    switch (method) {
      case "StoreValue":
        storage.set(key, JSON.stringify(args[1] ?? ""));
        return undefined;
      case "GetValue": {
        const saved = storage.get(key);
        return saved === undefined ? args[1] : (JSON.parse(saved) as Value);
      }
      case "GetTags": return tags();
      case "ClearTag": storage.delete(key); return undefined;
      default: for (const tag of tags()) storage.delete(prefix + tag); return undefined;
    }
  }

  private callNotifier(c: Component, method: string, args: Value[]): Value {
    const [message = "", title = "", third = "", fourth = ""] = args.map(toText);
    const dialog = { kind: "dialog", component: c.name, message, title } as const;
    if (method === "ShowAlert") this.emit({ kind: "alert", text: message });
    else if (method === "ShowMessageDialog") this.emit({ ...dialog, type: "message", buttons: [third], cancelable: false });
    else if (method === "ShowChooseDialog") this.emit({ ...dialog, type: "choose", buttons: [third, fourth], cancelable: toBoolean(args[4]) });
    else if (method === "ShowTextDialog") this.emit({ ...dialog, type: "text", buttons: ["OK"], cancelable: toBoolean(args[2]) });
    else this.emit({ kind: "log", text: message });
    return undefined;
  }

  // ---- Sprites

  private callSprite(c: Component, method: string, args: Value[]): Value {
    const n = (i: number) => toNumber(args[i]);
    switch (method) {
      case "MoveTo":
        c.props.set("X", n(0));
        c.props.set("Y", n(1));
        this.spriteChanged(c);
        return undefined;
      case "MoveIntoBounds":
        if (this.clamp(c)) this.spriteChanged(c);
        return undefined;
      case "Bounce":
        this.bounce(c, n(0));
        return undefined;
      case "CollidingWith":
        return this.collisions.has(pairKey(c.name, this.otherSprite(args[0]).name));
      case "PointInDirection":
        this.point(c, n(0), n(1));
        return undefined;
      default: {
        const other = this.box(this.otherSprite(args[0]));
        const own = this.box(c);
        const [x, y] = [this.num(c, "X"), this.num(c, "Y")];
        this.point(c, x + other.x + other.width / 2 - own.x - own.width / 2, y + other.y + other.height / 2 - own.y - own.height / 2);
        return undefined;
      }
    }
  }

  private otherSprite(v: Value): Component {
    if (!isRef(v) || !v) throw new BlockError("Потрібен спрайт.");
    return this.component(v.component);
  }

  private point(c: Component, x: number, y: number) {
    c.props.set("Heading", (-Math.atan2(y - this.num(c, "Y"), x - this.num(c, "X")) * 180) / Math.PI);
  }

  private bounce(c: Component, edge: number) {
    const heading = ((this.num(c, "Heading") % 360) + 360) % 360;
    const east = [2, 3, 4].includes(edge) && (heading < 90 || heading > 270);
    const west = [-2, -3, -4].includes(edge) && heading > 90 && heading < 270;
    const north = [1, 2, -4].includes(edge) && heading > 0 && heading < 180;
    const south = [-1, -2, 4].includes(edge) && heading > 180;
    let next = heading;
    if (east || west) next = 180 - next;
    if (north || south) next = -next;
    c.props.set("Heading", (next + 720) % 360);
  }

  private moveSprite(c: Component) {
    const speed = this.num(c, "Speed");
    if (speed === 0) return;
    const angle = (this.num(c, "Heading") * Math.PI) / 180;
    c.props.set("X", this.num(c, "X") + speed * Math.cos(angle));
    c.props.set("Y", this.num(c, "Y") - speed * Math.sin(angle));
    this.guard(c.name, () => this.spriteChanged(c));
  }

  /** Top-left corner and size; a ball may keep its coordinates in the centre. */
  private box(c: Component) {
    const { width, height } = this.size(c);
    const shift = c.props.get("OriginAtCenter") === true ? width / 2 : 0;
    return { x: this.num(c, "X") - shift, y: this.num(c, "Y") - shift, width, height, shift };
  }

  private edgeOf(c: Component): number {
    const canvas = this.size(this.component(c.parent!));
    const s = this.box(c);
    const vertical = s.y < 0 ? "N" : s.y + s.height > canvas.height ? "S" : "";
    const horizontal = s.x < 0 ? "W" : s.x + s.width > canvas.width ? "E" : "";
    return { "": 0, N: 1, NE: 2, E: 3, SE: 4, S: -1, SW: -2, W: -3, NW: -4 }[vertical + horizontal] ?? 0;
  }

  private clamp(c: Component): boolean {
    const canvas = this.size(this.component(c.parent!));
    const s = this.box(c);
    const x = Math.max(0, Math.min(s.x, canvas.width - s.width));
    const y = Math.max(0, Math.min(s.y, canvas.height - s.height));
    c.props.set("X", x + s.shift);
    c.props.set("Y", y + s.shift);
    return x !== s.x || y !== s.y;
  }

  private spriteChanged(c: Component) {
    if (!this.started) return;
    const canvas = this.size(this.component(c.parent!));
    // Before the interface has measured the canvas there are no edges to hit.
    const edge = canvas.width > 0 && canvas.height > 0 ? this.edgeOf(c) : 0;
    if (edge !== 0) {
      this.clamp(c);
      this.fire(c.name, "EdgeReached", edge);
    }
    for (const other of this.spritesOf(c.parent!)) {
      if (other === c) continue;
      const key = pairKey(c.name, other.name);
      const touching = isActive(c) && isActive(other) && this.overlap(c, other);
      if (touching === this.collisions.has(key)) continue;
      if (touching) this.collisions.add(key);
      else this.collisions.delete(key);
      const event = touching ? "CollidedWith" : "NoLongerCollidingWith";
      this.fire(c.name, event, { component: other.name });
      this.fire(other.name, event, { component: c.name });
    }
  }

  private spritesOf(canvas: string) {
    return [...this.components.values()].filter((c) => c.parent === canvas && isSprite(c.type));
  }

  private overlap(a: Component, b: Component): boolean {
    const [p, q] = [this.box(a), this.box(b)];
    if (a.type === "Ball" && b.type === "Ball") {
      const dx = p.x + p.width / 2 - q.x - q.width / 2;
      const dy = p.y + p.height / 2 - q.y - q.height / 2;
      return Math.hypot(dx, dy) <= (p.width + q.width) / 2;
    }
    if (a.type === "Ball" || b.type === "Ball") {
      const [ball, rect] = a.type === "Ball" ? [p, q] : [q, p];
      const cx = ball.x + ball.width / 2;
      const cy = ball.y + ball.height / 2;
      const dx = cx - Math.max(rect.x, Math.min(cx, rect.x + rect.width));
      const dy = cy - Math.max(rect.y, Math.min(cy, rect.y + rect.height));
      return Math.hypot(dx, dy) <= ball.width / 2;
    }
    return p.x <= q.x + q.width && q.x <= p.x + p.width && p.y <= q.y + q.height && q.y <= p.y + p.height;
  }

  // ---- Touch, in the order Canvas.java uses

  touchDown(canvas: string, x: number, y: number) {
    const sprites = this.touched(canvas, x, y);
    this.gestures.set(canvas, { startX: x, startY: y, lastX: x, lastY: y, dragging: false, sprites });
    for (const s of sprites) this.fire(s, "TouchDown", x, y);
    this.fire(canvas, "TouchDown", x, y);
  }

  touchMove(canvas: string, x: number, y: number) {
    const g = this.gestures.get(canvas);
    if (!g) return;
    const c = this.component(canvas);
    const threshold = this.num(c, "TapThreshold");
    if (!g.dragging && Math.abs(x - g.startX) < threshold && Math.abs(y - g.startY) < threshold) return;
    g.dragging = true;
    const { width, height } = this.size(c);
    if ((x <= 0 || x > width || y <= 0 || y > height) && !c.props.get("ExtendMovesOutsideCanvas")) return;
    for (const s of this.touched(canvas, x, y)) if (!g.sprites.includes(s)) g.sprites.push(s);
    const active = g.sprites.filter((s) => isActive(this.component(s)));
    const args = [g.startX, g.startY, g.lastX, g.lastY, x, y];
    for (const s of active) this.fire(s, "Dragged", ...args);
    this.fire(canvas, "Dragged", ...args, active.length > 0);
    g.lastX = x;
    g.lastY = y;
  }

  touchUp(canvas: string, x: number, y: number) {
    const g = this.gestures.get(canvas);
    if (!g) return;
    this.gestures.delete(canvas);
    let handled = false;
    for (const s of g.sprites) {
      if (!isActive(this.component(s))) continue;
      this.fire(s, "Touched", x, y);
      this.fire(s, "TouchUp", x, y);
      handled = true;
    }
    if (!g.dragging) this.fire(canvas, "Touched", x, y, handled);
    this.fire(canvas, "TouchUp", x, y);
  }

  /** Sprites under a finger, which is 24 pixels wide rather than a single point. */
  private touched(canvas: string, x: number, y: number): string[] {
    const { width, height } = this.size(this.component(canvas));
    const finger = {
      left: Math.max(0, Math.trunc(x) - HALF_FINGER), top: Math.max(0, Math.trunc(y) - HALF_FINGER),
      right: Math.min(width - 1, Math.trunc(x) + HALF_FINGER), bottom: Math.min(height - 1, Math.trunc(y) + HALF_FINGER),
    };
    return this.spritesOf(canvas).filter((c) => {
      if (!isActive(c)) return false;
      const s = this.box(c);
      const [left, top] = [Math.max(finger.left, s.x), Math.max(finger.top, s.y)];
      const [right, bottom] = [Math.min(finger.right, s.x + s.width - 1), Math.min(finger.bottom, s.y + s.height - 1)];
      if (c.type !== "Ball") return left < right && top < bottom;
      const r = s.width / 2;
      const dx = s.x + r - Math.max(left, Math.min(s.x + r, right));
      const dy = s.y + r - Math.max(top, Math.min(s.y + r, bottom));
      return left < right && top < bottom && Math.hypot(dx, dy) <= r;
    }).map((c) => c.name);
  }

  // ---- Loading

  private addIssue(kind: Issue["kind"], name: string) {
    if (!this.issues.some((i) => i.kind === kind && i.name === name)) this.issues.push({ kind, name });
  }

  private addComponent(node: ComponentNode, parent?: string) {
    const schema = SCHEMA[node.type];
    if (!schema) this.addIssue("component", node.type);
    else {
      const props = new Map(Object.entries(schema.props));
      for (const [key, text] of Object.entries(node.props)) {
        if (!props.has(key)) this.addIssue("property", `${node.type}.${key}`);
        else props.set(key, schema.colors.includes(key) ? parseColor(text) : convert(schema.props[key], text));
      }
      this.components.set(node.name, { name: node.name, type: node.type, props, parent });
    }
    for (const child of node.children) this.addComponent(child, node.name);
  }

  private addTopBlock(block: Block) {
    if (block.type === "global_declaration") this.globalBlocks.push(block);
    else if (block.type.startsWith("procedures_def")) this.interpreter.procedures.set(block.fields.NAME ?? "", block);
    else if (block.type === "component_event") {
      const { component_type: type = "", event_name: event = "", instance_name: name = "" } = block.mutation;
      if (block.mutation.is_generic === "true") this.addIssue("event", `any ${type}.${event}`);
      else if (SCHEMA[type] && !SCHEMA[type].events[event]) this.addIssue("event", `${type}.${event}`);
      this.handlers.set(`${name}.${event}`, [...(this.handlers.get(`${name}.${event}`) ?? []), block]);
    } else return; // A loose block outside any handler never runs.
    for (const inner of [...Object.values(block.values), ...Object.values(block.statements).flat()]) this.check(inner);
  }

  private check(block: Block) {
    const { component_type: type = "", property_name: property, method_name: method } = block.mutation;
    if (!isSupportedBlock(block.type)) this.addIssue("block", block.type);
    if (block.type === "component_method" && !SCHEMA[type]?.methods.includes(method ?? "")) this.addIssue("method", `${type}.${method}`);
    if (block.type === "component_set_get" && property) {
      const known = SCHEMA[type]?.props ?? {};
      if (!(property.replace(/^(Width|Height)Percent$/, "$1") in known) && !(type === "Ball" && /^(Width|Height)$/.test(property)))
        this.addIssue("property", `${type}.${property}`);
    }
    for (const inner of [...Object.values(block.values), ...Object.values(block.statements).flat()]) this.check(inner);
  }
}

const isActive = (c: Component) => c.props.get("Enabled") === true && c.props.get("Visible") === true;
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Converts to the type of the property's default value. */
function convert(like: Value, value: Value): Value {
  if (typeof like === "boolean") return typeof value === "string" && /^(true|false)$/i.test(value) ? value.toLowerCase() === "true" : toBoolean(value);
  if (typeof like === "number") return toNumber(value);
  return toText(value);
}

function readClock(method: string, args: Value[]): Value {
  if (method === "Now" || method === "SystemTime") return Date.now();
  if (method === "Duration") return toNumber(args[1]) - toNumber(args[0]);
  const date = new Date(toNumber(args[0]));
  switch (method) {
    case "Year": return date.getFullYear();
    case "Month": return date.getMonth() + 1;
    case "DayOfMonth": return date.getDate();
    case "Hour": return date.getHours();
    case "Minute": return date.getMinutes();
    default: return date.getSeconds();
  }
}

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return { get: (k) => map.get(k), set: (k, v) => void map.set(k, v), delete: (k) => void map.delete(k), keys: () => [...map.keys()] };
}
