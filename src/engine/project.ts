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

export function loadProject(bytes: Uint8Array): Project {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new ProjectError("Це не файл .aia: архів не відкривається.");
  }
  const screens: Screen[] = [];
  const assets = new Map<string, Uint8Array>();
  for (const [path, data] of Object.entries(files)) {
    if (path.startsWith("assets/") && !path.endsWith("/")) assets.set(path.slice("assets/".length), data);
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
