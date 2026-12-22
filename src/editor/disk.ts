import { invoke } from "@tauri-apps/api/core";

export interface ProjectFile {
  name: string;
  created: number;
  modified: number;
}
export interface Disk {
  list(): Promise<ProjectFile[]>;
  read(name: string): Promise<Uint8Array>;
  /** With `create` an existing file is an error, never overwritten. */
  write(name: string, bytes: Uint8Array, create: boolean): Promise<void>;
  remove(name: string): Promise<void>;
  pref(key: string): Promise<string>;
  setPref(key: string, value: string): Promise<void>;
  /** Saves to Downloads and returns the name the file got. */
  exportFile(name: string, bytes: Uint8Array): Promise<string>;
}

export const tauriDisk: Disk = {
  list: () => invoke("list_projects"),
  read: async (name) => new Uint8Array(await invoke<ArrayBuffer>("read_project", { name })),
  write: (name, bytes, create) => invoke("write_project", bytes, { headers: { name, create: String(create) } }),
  remove: (name) => invoke("remove_project", { name }),
  pref: (key) => invoke("read_pref", { key }),
  setPref: (key, value) => invoke("write_pref", { key, value }),
  exportFile: (name, bytes) => invoke("export_file", bytes, { headers: { name } }),
};

/** Key-value storage of the browser, as `shelfDisk` needs it. */
export interface Shelf {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

type Stored = ProjectFile & { bytes: Uint8Array };
const PROJECT = "project/";
const PREF = "pref/";

/** Projects and settings kept by the browser; `save` hands an exported file to the user. */
export function shelfDisk(shelf: Shelf, save: (name: string, bytes: Uint8Array) => void): Disk {
  const stored = async (name: string) => {
    const file = await shelf.get<Stored>(PROJECT + name);
    if (!file) throw new Error(`Немає проєкту ${name}`);
    return file;
  };
  return {
    list: async () => {
      const names = (await shelf.keys()).filter((k) => k.startsWith(PROJECT));
      const files = await Promise.all(names.map((k) => shelf.get<Stored>(k)));
      return files.flatMap((f) => (f ? [{ name: f.name, created: f.created, modified: f.modified }] : []));
    },
    read: async (name) => (await stored(name)).bytes,
    write: async (name, bytes, create) => {
      const old = await shelf.get<Stored>(PROJECT + name);
      if (create && old) throw new Error(`Проєкт ${name} вже є`);
      const now = Date.now();
      await shelf.put(PROJECT + name, { name, bytes, created: old?.created ?? now, modified: now });
    },
    remove: (name) => shelf.delete(PROJECT + name),
    pref: async (key) => (await shelf.get<string>(PREF + key)) ?? "",
    setPref: (key, value) => shelf.put(PREF + key, value),
    exportFile: async (name, bytes) => (save(name, bytes), name),
  };
}

export function memoryShelf(): Shelf {
  const map = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => map.get(key) as T | undefined,
    put: async (key, value) => void map.set(key, value),
    delete: async (key) => void map.delete(key),
    keys: async () => [...map.keys()],
  };
}

/** IndexedDB, which keeps large files; rejects where the browser does not allow it. */
export async function indexedShelf(): Promise<Shelf> {
  const db = await done(Object.assign(indexedDB.open("aia-simulator", 1), {
    onupgradeneeded: (e: IDBVersionChangeEvent) => (e.target as IDBOpenDBRequest).result.createObjectStore("files"),
  }));
  const files = (mode: IDBTransactionMode) => db.transaction("files", mode).objectStore("files");
  return {
    get: (key) => done(files("readonly").get(key)),
    put: async (key, value) => void (await done(files("readwrite").put(value, key))),
    delete: async (key) => void (await done(files("readwrite").delete(key))),
    keys: async () => (await done(files("readonly").getAllKeys())).map(String),
  };
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Сховище браузера недоступне"));
  });
}

/** For tests. */
export function memoryDisk() {
  const exported = new Map<string, Uint8Array>();
  return { ...shelfDisk(memoryShelf(), (name, bytes) => exported.set(name, bytes)), exported };
}
