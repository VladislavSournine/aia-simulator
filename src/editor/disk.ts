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

/** For the browser during development, and for tests. */
export function memoryDisk() {
  const files = new Map<string, ProjectFile & { bytes: Uint8Array }>();
  const prefs = new Map<string, string>();
  const exported = new Map<string, Uint8Array>();
  const disk: Disk = {
    list: async () => [...files.values()].map(({ name, created, modified }) => ({ name, created, modified })),
    read: async (name) => files.get(name)!.bytes,
    write: async (name, bytes, create) => {
      if (create && files.has(name)) throw new Error(`Файл ${name} вже є`);
      files.set(name, { name, bytes, created: files.get(name)?.created ?? Date.now(), modified: Date.now() });
    },
    remove: async (name) => void files.delete(name),
    pref: async (key) => prefs.get(key) ?? "",
    setPref: async (key, value) => void prefs.set(key, value),
    exportFile: async (name, bytes) => (exported.set(name, bytes), name),
  };
  return { ...disk, exported };
}
