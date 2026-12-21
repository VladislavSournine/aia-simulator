import type { ComponentNode } from "../engine/project";
import type { Effect, Runtime } from "../engine/runtime";
import { toNumber, toText, type Value } from "../engine/values";

type DialogEffect = Extract<Effect, { kind: "dialog" }>;
type DrawEffect = Extract<Effect, { kind: "draw" }>;

const FONTS: Record<string, string> = { "1": "sans-serif", "2": "serif", "3": "monospace" };
const TEXT_ALIGN = ["left", "center", "right"];
/** App Inventor numbers horizontal alignment left, right, centre and vertical top, centre, bottom. */
const HORIZONTAL: Record<number, string> = { 1: "flex-start", 2: "flex-end", 3: "center" };
const VERTICAL: Record<number, string> = { 1: "flex-start", 2: "center", 3: "flex-end" };
/** Short vibrations stay visible at least this long. */
const MIN_BADGE_MS = 600;
const BUTTON_RADIUS = ["3px", "10px", "0", "50%"];

export function cssColor(argb: number): string {
  const n = argb >>> 0;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Number(((n >>> 24) / 255).toFixed(3))})`;
}

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

/** Draws one App Inventor screen and passes touches to the runtime. */
export class PhoneView {
  private title = make("div", "phone-title");
  private body = make("div", "phone-body");
  private vibration = make("div", "phone-vibration", "Вібрація");
  private vibrationTimer?: ReturnType<typeof setTimeout>;
  private views: { node: ComponentNode; el: HTMLElement; parent?: ComponentNode }[] = [];

  constructor(private host: HTMLElement, private rt: Runtime, root: ComponentNode, private asset: (name: string) => string | undefined) {
    this.vibration.hidden = true;
    host.replaceChildren(this.title, this.body, this.vibration);
    this.body.dataset.component = root.name;
    this.views.push({ node: root, el: this.body });
    for (const child of root.children) this.build(child, root, this.body);
  }

  /** Copies the runtime state to the page. */
  sync() {
    for (const view of this.views) this.apply(view.node, view.el, view.parent);
    this.measure();
  }

  /** Tells the runtime how large the laid out components really are. */
  measure() {
    for (const { node, el } of this.views) {
      if (node.type !== "Ball") this.rt.setSize(node.name, el.offsetWidth, el.offsetHeight);
      if (node.type !== "Canvas") continue;
      const drawing = el.querySelector("canvas")!;
      // Setting the size clears a drawing, so touch it only on a real change.
      if (drawing.width !== el.offsetWidth) drawing.width = el.offsetWidth;
      if (drawing.height !== el.offsetHeight) drawing.height = el.offsetHeight;
    }
  }

  private build(node: ComponentNode, parent: ComponentNode, into: HTMLElement) {
    const el = this.create(node);
    if (!el) return;
    el.dataset.component = node.name;
    into.append(el);
    this.views.push({ node, el, parent });
    for (const child of node.children) this.build(child, node, el);
  }

  private create(node: ComponentNode): HTMLElement | undefined {
    const { name, type } = node;
    switch (type) {
      case "HorizontalArrangement": return make("div", "c-row");
      case "VerticalArrangement": return make("div", "c-column");
      case "Label": return make("div", "c-label");
      case "Button": {
        const el = make("button", "c-button");
        el.type = "button";
        el.addEventListener("pointerdown", () => this.rt.fire(name, "TouchDown"));
        el.addEventListener("pointerup", () => this.rt.fire(name, "TouchUp"));
        el.addEventListener("click", () => this.rt.fire(name, "Click"));
        return el;
      }
      case "TextBox": {
        const el = make(node.props.MultiLine === "True" ? "textarea" : "input", "c-textbox");
        el.addEventListener("input", () => this.rt.set(name, "Text", el.value));
        el.addEventListener("focus", () => this.rt.fire(name, "GotFocus"));
        el.addEventListener("blur", () => this.rt.fire(name, "LostFocus"));
        return el;
      }
      case "Image": {
        const el = make("img", "c-image");
        el.addEventListener("click", () => this.rt.get(name, "Clickable") === true && this.rt.fire(name, "Click"));
        return el;
      }
      case "Canvas": return this.createCanvas(name);
      case "ImageSprite": {
        const el = make("img", "c-sprite");
        el.draggable = false;
        return el;
      }
      case "Ball": return make("div", "c-sprite");
      default: return undefined;
    }
  }

  private createCanvas(name: string): HTMLElement {
    const el = make("div", "c-canvas");
    el.append(make("canvas"));
    const at = (e: PointerEvent): [number, number] => {
      const box = el.getBoundingClientRect();
      const scale = box.width / el.offsetWidth || 1;
      return [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale];
    };
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      this.rt.touchDown(name, ...at(e));
    });
    el.addEventListener("pointermove", (e) => this.rt.touchMove(name, ...at(e)));
    el.addEventListener("pointerup", (e) => this.rt.touchUp(name, ...at(e)));
    return el;
  }

  // ---- State to page

  private apply(node: ComponentNode, el: HTMLElement, parent?: ComponentNode) {
    const raw = (p: string) => this.rt.raw(node.name, p);
    const num = (p: string) => Number(raw(p));
    const text = (p: string) => toText(raw(p));
    const style = el.style;

    if (parent) el.hidden = raw("Visible") === false;
    if (node.type === "ImageSprite" || node.type === "Ball") return this.applySprite(node, el);
    if (parent) this.applySize(el, parent, num("Width"), num("Height"));

    const background = num("BackgroundColor");
    if (raw("BackgroundColor") !== undefined) style.backgroundColor = background === 0 ? "" : cssColor(background);
    if (raw("FontSize") !== undefined && node.type !== "Canvas") {
      style.fontSize = `${num("FontSize")}px`;
      style.fontWeight = raw("FontBold") ? "bold" : "normal";
      style.fontStyle = raw("FontItalic") ? "italic" : "normal";
      style.fontFamily = FONTS[text("FontTypeface")] ?? "";
      style.color = num("TextColor") === 0 ? "" : cssColor(num("TextColor"));
      style.textAlign = TEXT_ALIGN[num("TextAlignment")] ?? "left";
    }
    switch (node.type) {
      case "Form":
        this.title.textContent = text("Title");
        this.title.hidden = raw("TitleVisible") === false;
        this.title.style.backgroundColor = text("Theme") === "Classic" || !num("PrimaryColor") ? "" : cssColor(num("PrimaryColor"));
        style.overflowY = raw("Scrollable") ? "auto" : "hidden";
        this.image(el, text("BackgroundImage"));
        this.align(el, false, num("AlignHorizontal"), num("AlignVertical"));
        break;
      case "HorizontalArrangement":
      case "VerticalArrangement":
        this.image(el, text("Image"));
        this.align(el, node.type === "HorizontalArrangement", num("AlignHorizontal"), num("AlignVertical"));
        break;
      case "Label":
        setText(el, text("Text"));
        style.margin = raw("HasMargins") ? "2px" : "0";
        break;
      case "Button":
        setText(el, text("Text"));
        (el as HTMLButtonElement).disabled = !raw("Enabled");
        style.borderRadius = BUTTON_RADIUS[num("Shape")] ?? "";
        this.image(el, text("Image"));
        break;
      case "TextBox": {
        const input = el as HTMLInputElement;
        if (input.value !== text("Text")) input.value = text("Text");
        input.placeholder = text("Hint");
        input.disabled = !raw("Enabled");
        input.readOnly = raw("ReadOnly") === true;
        input.inputMode = raw("NumbersOnly") ? "decimal" : "text";
        break;
      }
      case "Image":
        this.source(el as HTMLImageElement, text("Picture"));
        (el as HTMLImageElement).alt = text("AlternateText");
        style.objectFit = raw("ScalePictureToFit") ? "fill" : "contain";
        style.transform = num("RotationAngle") ? `rotate(${num("RotationAngle")}deg)` : "";
        break;
      case "Canvas":
        this.image(el, text("BackgroundImage"));
    }
  }

  private applySprite(node: ComponentNode, el: HTMLElement) {
    const num = (p: string) => Number(this.rt.raw(node.name, p));
    const style = el.style;
    style.zIndex = String(Math.round(num("Z") * 100));
    if (node.type === "Ball") {
      const radius = num("Radius");
      const shift = this.rt.raw(node.name, "OriginAtCenter") ? radius : 0;
      style.left = `${num("X") - shift}px`;
      style.top = `${num("Y") - shift}px`;
      style.width = style.height = `${2 * radius}px`;
      style.borderRadius = "50%";
      style.backgroundColor = cssColor(num("PaintColor"));
      return;
    }
    style.left = `${num("X")}px`;
    style.top = `${num("Y")}px`;
    style.width = num("Width") >= 0 ? `${num("Width")}px` : "";
    style.height = num("Height") >= 0 ? `${num("Height")}px` : "";
    const heading = this.rt.raw(node.name, "Rotates") ? num("Heading") : 0;
    style.transform = heading ? `rotate(${-heading}deg)` : "";
    (el as HTMLImageElement).alt = "";
    this.source(el as HTMLImageElement, toText(this.rt.raw(node.name, "Picture")));
  }

  /** -1 is automatic, -2 fills the parent, -1000-n is n percent of the screen. */
  private applySize(el: HTMLElement, parent: ComponentNode, width: number, height: number) {
    const inRow = parent.type === "HorizontalArrangement";
    const css = (size: number, screen: number) => (size >= 0 ? `${size}px` : size <= -1000 ? `${((-size - 1000) * screen) / 100}px` : "");
    el.style.width = css(width, this.body.offsetWidth);
    el.style.height = css(height, this.body.offsetHeight);
    const [main, cross] = inRow ? [width, height] : [height, width];
    el.style.flex = main === -2 ? "1 1 0" : "0 0 auto";
    el.style.alignSelf = cross === -2 ? "stretch" : "";
  }

  private align(el: HTMLElement, row: boolean, horizontal: number, vertical: number) {
    const [x, y] = [HORIZONTAL[horizontal] ?? "flex-start", VERTICAL[vertical] ?? "flex-start"];
    el.style.justifyContent = row ? x : y;
    el.style.alignItems = row ? y : x;
  }

  private image(el: HTMLElement, name: string) {
    const url = name && this.asset(name);
    const value = url ? `url("${url}")` : "";
    if (el.dataset.image === value) return;
    el.dataset.image = value;
    el.style.backgroundImage = value;
  }

  private source(el: HTMLImageElement, name: string) {
    const url = (name && this.asset(name)) || "";
    if ((el.getAttribute("src") ?? "") === url) return;
    if (url) el.src = url;
    else el.removeAttribute("src");
  }

  // ---- Effects

  toast(text: string) {
    const el = make("div", "phone-toast", text);
    el.setAttribute("role", "status");
    this.host.append(el);
    setTimeout(() => el.remove(), 3000);
  }

  vibrate(ms: number) {
    clearTimeout(this.vibrationTimer);
    this.vibration.hidden = false;
    this.vibrationTimer = setTimeout(() => (this.vibration.hidden = true), Math.max(MIN_BADGE_MS, ms));
  }

  showDialog(effect: DialogEffect) {
    const layer = make("div", "phone-dialog-layer");
    const dialog = make("div", "phone-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-label", effect.title || effect.message);
    dialog.append(make("strong", "", effect.title), make("p", "", effect.message));
    const input = effect.type === "text" ? make("input", "c-textbox") : undefined;
    if (input) dialog.append(input);
    const row = make("div", "phone-dialog-buttons");
    const button = (label: string, action: () => void) => {
      const el = make("button", "", label);
      el.type = "button";
      el.addEventListener("click", () => {
        layer.remove();
        action();
      });
      row.append(el);
    };
    for (const label of effect.buttons) {
      button(label || "OK", () => {
        if (effect.type === "choose") this.rt.fire(effect.component, "AfterChoosing", label);
        if (input) this.rt.fire(effect.component, "AfterTextInput", input.value);
      });
    }
    if (effect.cancelable) {
      const event = effect.type === "text" ? "TextInputCanceled" : "ChoosingCanceled";
      button("Скасувати", () => this.rt.fire(effect.component, event));
    }
    dialog.append(row);
    layer.append(dialog);
    this.host.append(layer);
    (input ?? row.querySelector("button"))?.focus();
  }

  draw(effect: DrawEffect) {
    const view = this.views.find((v) => v.node.name === effect.canvas);
    const canvas = view?.el.querySelector("canvas");
    const pen = canvas?.getContext("2d");
    if (!canvas || !pen) return;
    const n = (i: number) => toNumber(effect.args[i] as Value);
    pen.strokeStyle = pen.fillStyle = cssColor(effect.color);
    pen.lineWidth = effect.lineWidth;
    pen.beginPath();
    switch (effect.op) {
      case "Clear": pen.clearRect(0, 0, canvas.width, canvas.height); break;
      case "DrawPoint": pen.fillRect(n(0), n(1), effect.lineWidth, effect.lineWidth); break;
      case "DrawLine":
        pen.moveTo(n(0), n(1));
        pen.lineTo(n(2), n(3));
        pen.stroke();
        break;
      case "DrawCircle":
        pen.arc(n(0), n(1), Math.max(0, n(2)), 0, 2 * Math.PI);
        if (effect.args[3]) pen.fill();
        else pen.stroke();
        break;
      case "DrawText":
        pen.font = `${effect.fontSize}px sans-serif`;
        pen.textAlign = "center";
        pen.fillText(toText(effect.args[0]), n(1), n(2));
    }
  }
}

function setText(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}
