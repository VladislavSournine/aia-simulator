import { strFromU8, strToU8, zipSync } from "fflate";
import { toBlob } from "../engine/mime";
import { checkFileName, ProjectError, unpack } from "../engine/project";
import type { Disk } from "./disk";
import { applySettings, formatProperties, parseProperties, toSettings } from "./properties";

const PROPERTIES = "youngandroidproject/project.properties";
const DELIMITER = "#DELIM#";
const NAME = /^[a-zA-Z]\w*$/;

type Files = Map<string, Uint8Array>;
interface Entry {
  id: number;
  name: string;
  created: number;
  modified: number;
  files?: Promise<Files>;
  loaded?: Files;
  version: number;
  written: number;
  queue: Promise<unknown>;
}

/**
 * What App Inventor's server does, on local files. The editor (Java compiled to JavaScript) calls it as
 * `window.aiaStore`, so only strings, numbers and promises of them cross the border.
 */
export class ProjectStore {
  private entries: Promise<Map<number, Entry>>;
  private known = new Map<number, Entry>();
  private urls = new Map<string, string>();
  private saving = new Set<Promise<unknown>>();

  constructor(private disk: Disk, private onRun: (name: string, bytes: Uint8Array) => void) {
    this.entries = disk.list().then((files) => {
      for (const file of files) {
        if (NAME.test(file.name)) this.add(file.name, file.created, file.modified);
        else console.warn(`Пропущено файл із назвою, яку App Inventor не приймає: ${file.name}`);
      }
      return this.known;
    });
  }

  /** True while some change exists only in memory. */
  get unsaved(): boolean {
    return [...this.known.values()].some((e) => e.written !== e.version);
  }

  /**
   * Waits for every save that has started; false if some change did not reach the disk.
   * The editor reports "saved" after the first file of several.
   */
  async flush(): Promise<boolean> {
    while (this.saving.size) await Promise.allSettled([...this.saving]);
    return !this.unsaved;
  }

  // ---- Projects

  async projects(): Promise<string> {
    return [...(await this.entries).values()].map(record).join("\n");
  }

  async create(name: string, form: string, scm: string): Promise<string> {
    const path = `src/${form.replace(/\./g, "/")}`;
    const properties = new Map([
      ["main", form], ["name", name], ["aname", name], ["assets", "../assets"], ["source", "../src"], ["build", "../build"],
      ["versioncode", "1"], ["versionname", "1.0"], ["useslocation", "False"], ["sizing", "Responsive"], ["showlistsasjson", "True"],
      ["actionbar", "True"], ["theme", "AppTheme.Light.DarkActionBar"], ["color.primary", "&HFF3F51B5"],
      ["color.primary.dark", "&HFF303F9F"], ["color.accent", "&HFFFF4081"], ["defaultfilescope", "App"], ["projectcolors", "{}"],
    ]);
    return this.insert(name, new Map([
      [`${path}.scm`, strToU8(scm)], [`${path}.bky`, new Uint8Array()], [PROPERTIES, strToU8(formatProperties(properties))],
    ]));
  }

  async copy(id: number, name: string): Promise<string> {
    return this.insert(name, rename(new Map(await this.load(await this.entry(id))), name));
  }

  async remove(id: number): Promise<void> {
    const entry = await this.entry(id);
    await entry.queue;
    await this.disk.remove(entry.name);
    this.known.delete(id);
    for (const key of [...this.urls.keys()]) if (key.startsWith(`${id}/`)) this.forgetUrl(key);
  }

  // ---- Files

  async files(id: number): Promise<string> {
    return [...(await this.load(await this.entry(id))).keys()].join("\n");
  }

  async text(id: number, file: string): Promise<string> {
    return strFromU8(await this.content(id, file));
  }

  async base64(id: number, file: string): Promise<string> {
    return btoa(strFromU8(await this.content(id, file), true));
  }

  save(id: number, file: string, content: string): Promise<number> {
    return this.change(id, (files) => files.set(file, strToU8(content)));
  }

  addScreen(id: number, file: string, scm: string): Promise<number> {
    const base = file.replace(/\.(scm|bky)$/, "");
    return this.change(id, (files) => {
      if (files.has(`${base}.scm`) || files.has(`${base}.bky`)) throw new Error("Такий екран уже є.");
      files.set(`${base}.scm`, strToU8(scm)).set(`${base}.bky`, new Uint8Array());
    });
  }

  /** Deleting a screen's design or blocks deletes the whole screen, as the server does. */
  deleteFile(id: number, file: string): Promise<number> {
    const screen = /^(.*)\.(scm|bky)$/.exec(file)?.[1];
    this.forgetUrl(`${id}/${file}`);
    return this.change(id, (files) => {
      for (const name of screen ? [".scm", ".bky", ".yail"].map((e) => screen + e) : [file]) files.delete(name);
    });
  }

  async settings(id: number): Promise<string> {
    return toSettings(parseProperties(await this.text(id, PROPERTIES)));
  }

  async storeSettings(id: number, settings: string): Promise<void> {
    const before = await this.text(id, PROPERTIES);
    const after = formatProperties(applySettings(parseProperties(before), settings));
    if (after !== before) await this.save(id, PROPERTIES, after);
  }

  /** Link for an <img>. The editor asks only after it has opened the project. */
  fileUrl(id: number, file: string): string {
    const key = `${id}/${file}`;
    const data = this.known.get(id)?.loaded?.get(file);
    if (!data) return "";
    if (!this.urls.has(key)) this.urls.set(key, URL.createObjectURL(toBlob(file, data)));
    return this.urls.get(key)!;
  }

  // ---- What the server did over HTTP

  async upload(url: string, blob: Blob): Promise<string> {
    const [, kind, target] = /upload\/(project|file)\/(.+)$/.exec(url) ?? [];
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (kind === "project") {
      let files: Files;
      try {
        files = rename(new Map(Object.entries(unpack(bytes))), target!);
      } catch (e) {
        if (e instanceof ProjectError) return response("NOT_PROJECT_ARCHIVE");
        throw e;
      }
      return response("SUCCESS", 0, await this.insert(target!, files));
    }
    const [, id, file] = /^(-?\d+)\/(assets\/(?:[^/]+\/)*[^/]+)$/.exec(target ?? "") ?? [];
    if (!file) throw new Error("Цей вид файлів програма не підтримує.");
    checkFileName(file);
    this.forgetUrl(`${id}/${file}`);
    return response("SUCCESS", await this.change(Number(id), (files) => files.set(file, bytes)));
  }

  /** Returns what to tell the user. */
  async download(path: string): Promise<string> {
    const [, kind, ids = ""] = /^download\/(project-source|selected-projects-source|all-projects-source)\/?(.*)$/.exec(path) ?? [];
    if (!kind) throw new Error("Цей вид файлів програма не підтримує.");
    const chosen = kind === "all-projects-source" ? [...(await this.entries).keys()] : ids.split("-").filter(Boolean).map(Number);
    const saved: string[] = [];
    for (const id of chosen) {
      const entry = await this.entry(id);
      saved.push(await this.disk.exportFile(`${entry.name}.aia`, pack(await this.load(entry))));
    }
    return `Збережено в теку «Завантаження»: ${saved.join(", ")}`;
  }

  pref(key: string): Promise<string> {
    return this.disk.pref(key);
  }

  setPref(key: string, value: string): Promise<void> {
    return this.disk.setPref(key, value);
  }

  async run(id: number): Promise<void> {
    await this.flush();
    const entry = await this.entry(id);
    this.onRun(entry.name, pack(await this.load(entry)));
  }

  // ---- Inside

  private add(name: string, created: number, modified: number): Entry {
    const entry: Entry = { id: idOf(name), name, created, modified, version: 0, written: 0, queue: Promise.resolve() };
    this.known.set(entry.id, entry);
    return entry;
  }

  private async entry(id: number): Promise<Entry> {
    const entry = (await this.entries).get(id);
    if (!entry) throw new Error("Такого проєкту немає.");
    return entry;
  }

  private load(entry: Entry): Promise<Files> {
    entry.files ??= this.disk.read(entry.name).then((bytes) =>
      // The user may have renamed the file in the folder.
      (entry.loaded = rename(new Map(Object.entries(unpack(bytes))), entry.name)));
    // A file that could not be read is tried again next time.
    entry.files.catch(() => (entry.files = undefined));
    return entry.files;
  }

  private async content(id: number, file: string): Promise<Uint8Array> {
    const data = (await this.load(await this.entry(id))).get(file);
    if (!data) throw new Error(`У проєкті немає файлу ${file}`);
    return data;
  }

  private async insert(name: string, files: Files): Promise<string> {
    if (!NAME.test(name)) throw new Error("Назва має складатися з латинських літер, цифр і _ та починатися з літери.");
    const taken = [...(await this.entries).values()].some((e) => e.name.toLowerCase() === name.toLowerCase());
    if (taken) throw new Error(`Проєкт ${name} вже є.`);
    await this.disk.write(name, pack(files), true);
    const entry = this.add(name, Date.now(), Date.now());
    entry.files = Promise.resolve(files);
    entry.loaded = files;
    return record(entry);
  }

  private change(id: number, edit: (files: Files) => void): Promise<number> {
    const job = this.edit(id, edit).finally(() => this.saving.delete(job));
    this.saving.add(job);
    return job;
  }

  private async edit(id: number, edit: (files: Files) => void): Promise<number> {
    const entry = await this.entry(id);
    const files = await this.load(entry);
    edit(files);
    const mine = ++entry.version;
    const job = entry.queue.then(async () => {
      if (entry.written >= mine) return; // A neighbouring change has already taken this one along.
      const version = entry.version;
      await this.disk.write(entry.name, pack(files), false);
      entry.written = version;
      entry.modified = Date.now();
    });
    entry.queue = job.catch(() => undefined);
    await job;
    return entry.modified;
  }

  private forgetUrl(key: string) {
    const url = this.urls.get(key);
    if (url) URL.revokeObjectURL(url);
    this.urls.delete(key);
  }
}

/** The same name always gives the same id: folders and "last project" refer to projects by id. */
function idOf(name: string): number {
  let hash = 7;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 140737488355213;
  return hash;
}

const record = (e: Entry) => [e.id, e.name, "YoungAndroid", e.created, e.modified, 0].join(DELIMITER);

const response = (status: string, date = 0, info = "") =>
  `[UPLOAD RESPONSE BEGIN]${[status, 0, date, info].join(DELIMITER)}[UPLOAD RESPONSE END]`;

function pack(files: Files): Uint8Array {
  // Pictures and sounds are compressed already.
  return zipSync(Object.fromEntries([...files].map(([name, data]) => [name, [data, { level: name.startsWith("assets/") ? 0 : 6 }]])));
}

/** The project's name is also written inside: in the folder of its sources and in project.properties. */
function rename(files: Files, name: string): Files {
  const text = files.get(PROPERTIES);
  if (!text) throw new ProjectError("Це не проєкт App Inventor: немає project.properties.");
  const properties = parseProperties(strFromU8(text));
  const form = [...files.keys()].find((f) => /^src\/.+\/Screen1\.scm$/.test(f));
  if (!form) throw new ProjectError("Це не проєкт App Inventor: немає екрана Screen1.");
  const parts = form.split("/").slice(1, -1);
  if (properties.get("name") === name && parts.at(-1) === name) return files;
  const folder = [...(parts.length > 1 ? parts.slice(0, -1) : ["appinventor", "ai_user"]), name];
  const result: Files = new Map();
  for (const [file, data] of files) {
    result.set(file.startsWith("src/") ? `src/${folder.join("/")}/${file.split("/").pop()}` : file, data);
  }
  properties.set("name", name).set("main", `${folder.join(".")}.Screen1`);
  return result.set(PROPERTIES, strToU8(formatProperties(properties)));
}
