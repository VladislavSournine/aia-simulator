import { strFromU8, unzipSync } from "fflate";
import { parseBlocks, type Block } from "./blocks";

export interface ComponentNode {
  name: string;
  type: string;
  props: Record<string, string>;
  children: ComponentNode[];
}
export interface Screen {
  name: string;
  root: ComponentNode;
  blocks: Block[];
}
export interface Project {
  name: string;
  screens: Screen[];
  assets: Map<string, Uint8Array>;
}

export class ProjectError extends Error {}

const MAX_FILES = 5000;
const MAX_UNPACKED_BYTES = 200 * 1024 * 1024;

/** Files of an .aia archive by path, without folders and anything that is not part of a project. */
/** The editor shows file names as part of its page, so they must not carry markup. */
export function checkFileName(name: string) {
  if (/[<>"\x00-\x1f]/.test(name)) throw new ProjectError(`Недозволені знаки в назві файлу: ${name}`);
}

export function unpack(bytes: Uint8Array): Record<string, Uint8Array> {
  try {
    let count = 0;
    let total = 0;
    return unzipSync(bytes, {
      filter: ({ name, size, originalSize }) => {
        if (!/^(src|assets|youngandroidproject)\/.*[^/]$/.test(name)) return false;
        checkFileName(name);
        // Stored files are copied by their packed size, whatever unpacked size they declare.
        total += Math.max(size, originalSize);
        if (++count > MAX_FILES || total > MAX_UNPACKED_BYTES) throw new ProjectError("Проєкт завеликий, щоб його відкрити.");
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ProjectError) throw e;
    throw new ProjectError("Це не файл .aia: архів не відкривається.");
  }
}

export function loadProject(bytes: Uint8Array): Project {
  const files = unpack(bytes);
  const screens: Screen[] = [];
  const assets = new Map<string, Uint8Array>();
  for (const [path, data] of Object.entries(files)) {
    if (path.startsWith("assets/")) assets.set(path.slice("assets/".length), data);
    if (!path.startsWith("src/") || !path.endsWith(".scm")) continue;
    const bky = files[path.replace(/\.scm$/, ".bky")];
    const root = parseDesign(strFromU8(data), path);
    screens.push({ name: root.name, root, blocks: bky?.length ? parseBlocks(strFromU8(bky)) : [] });
  }
  if (screens.length === 0) throw new ProjectError("В архіві немає жодного екрана App Inventor.");
  screens.sort((a, b) => Number(b.name === "Screen1") - Number(a.name === "Screen1"));
  const properties = files["youngandroidproject/project.properties"];
  const name = properties && /^name=(.*)$/m.exec(strFromU8(properties))?.[1]?.trim();
  return { name: name || screens[0]!.name, screens, assets };
}

function parseDesign(scm: string, path: string): ComponentNode {
  const start = scm.indexOf("{");
  const end = scm.lastIndexOf("}");
  try {
    return toNode(JSON.parse(scm.slice(start, end + 1)).Properties);
  } catch {
    throw new ProjectError(`Не вдалося прочитати дизайн екрана: ${path}`);
  }
}

function toNode(raw: Record<string, unknown>): ComponentNode {
  const props: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!key.startsWith("$") && key !== "Uuid") props[key] = String(value);
  }
  const children = (raw.$Components as Record<string, unknown>[] | undefined) ?? [];
  return { name: String(raw.$Name), type: String(raw.$Type), props, children: children.map(toNode) };
}
