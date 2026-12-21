import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { memoryDisk, tauriDisk } from "./disk";
import { ProjectStore } from "./store";

type EditorWindow = Window & { aiaSave?: (done: () => void) => void };
const SAVE_LIMIT_MS = 5000;

/** Starts App Inventor's editor in the frame. `onRun` receives the project when the user presses its Run button. */
export function startEditor(frame: HTMLIFrameElement, onRun: (name: string, bytes: Uint8Array) => void) {
  const store = new ProjectStore(isTauri() ? tauriDisk : memoryDisk(), onRun);
  Object.assign(window, { aiaStore: store });
  if (isTauri()) {
    // The web view on Mac shows nothing for alert() and answers "no" to every confirm().
    if (/Mac/.test(navigator.userAgent)) {
      window.alert = (text) => void ask("alert", text);
      window.confirm = (text) => ask("confirm", text);
    }
    void getCurrentWindow().onCloseRequested(async (event) => {
      const saved = await save(frame.contentWindow as EditorWindow, store);
      if (!saved && !window.confirm("Не вдалося зберегти останні зміни. Усе одно закрити?")) event.preventDefault();
    });
  }
  void language(store).then((locale) => (frame.src = `editor/index.html?locale=${encodeURIComponent(locale)}`));
}

/** The language chosen in the editor's own menu, which keeps it in its settings. */
async function language(store: ProjectStore): Promise<string> {
  try {
    return JSON.parse(await store.pref("settings")).GeneralSettings.LastLocale || "uk";
  } catch {
    return "uk";
  }
}

/** The editor saves by itself a few seconds after a change; closing must not lose those seconds. */
async function save(editor: EditorWindow, store: ProjectStore): Promise<boolean> {
  if (!editor.aiaSave) return true;
  return Promise.race([
    new Promise<void>((done) => editor.aiaSave!(done)).then(() => store.flush()),
    new Promise<boolean>((done) => setTimeout(() => done(false), SAVE_LIMIT_MS)),
  ]);
}

/** The editor expects an answer at once, so the request is synchronous; Rust shows a system dialog. */
function ask(kind: "alert" | "confirm", text: unknown): boolean {
  const request = new XMLHttpRequest();
  request.open("POST", `ask://localhost/${kind}`, false);
  request.send(String(text));
  return request.responseText === "yes";
}
