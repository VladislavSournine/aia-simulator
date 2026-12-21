import { expect, test } from "vitest";
import { strToU8, zipSync } from "fflate";
import { loadProject, ProjectError } from "../src/engine/project";
import { gameBytes } from "./helpers";

test("loads name, component tree and assets of a real project", () => {
  const p = loadProject(gameBytes());
  expect(p.name).toBe("MoyaGra_u12");
  expect([...p.assets.keys()].sort()).toEqual(["kit.png", "miau.mp3", "murr.mp3"]);
  const root = p.screens[0]!.root;
  expect(root.props.Title).toBe("Моя гра");
  expect(root.children.map((c) => c.name)).toEqual([
    "HorizontalArrangement1", "Canvas1", "HorizontalArrangement2", "Clock1", "Clock2", "ZvukMiau", "ZvukMurr"]);
  expect(root.children[1]!.children[0]).toMatchObject({ name: "ImageSprite1", type: "ImageSprite" });
});

test("rejects a file that is not a zip", () => {
  expect(() => loadProject(strToU8("hello"))).toThrow(ProjectError);
});

test("rejects a zip without screens", () => {
  expect(() => loadProject(zipSync({ "a.txt": strToU8("x") }))).toThrow(ProjectError);
});

test("puts Screen1 first when there are several screens", () => {
  const scm = (n: string) => strToU8(`#|\n$JSON\n{"Properties":{"$Name":"${n}","$Type":"Form"}}\n|#`);
  const p = loadProject(zipSync({ "src/a/About.scm": scm("About"), "src/a/Screen1.scm": scm("Screen1") }));
  expect(p.screens.map((s) => s.name)).toEqual(["Screen1", "About"]);
});

test("rejects an archive that unpacks to an enormous size", () => {
  const bomb = zipSync({ "assets/big.bin": new Uint8Array(210 * 1024 * 1024) }, { level: 1 });
  expect(() => loadProject(bomb)).toThrow(/завеликий/);
});

test("does not trust an archive that understates its unpacked size", () => {
  const bomb = zipSync({ "assets/big.bin": new Uint8Array(210 * 1024 * 1024) }, { level: 0 });
  const view = new DataView(bomb.buffer, bomb.byteOffset, bomb.byteLength);
  const directory = view.getUint32(bomb.length - 22 + 16, true);
  view.setUint32(directory + 24, 0, true); // declared unpacked size
  expect(() => loadProject(bomb)).toThrow(/завеликий/);
});
