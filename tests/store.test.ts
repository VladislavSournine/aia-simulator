import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { beforeEach, expect, test, vi } from "vitest";
import { memoryDisk } from "../src/editor/disk";
import { parseProperties, formatProperties } from "../src/editor/properties";
import { ProjectStore } from "../src/editor/store";
import { loadProject } from "../src/engine/project";
import { gameBytes } from "./helpers";

const DIR = "src/appinventor/ai_surnin_v";
const file = (bytes: Uint8Array) => new Blob([new Uint8Array(bytes)]);
const idOf = (record: string) => Number(record.split("#DELIM#")[0]);
let disk: ReturnType<typeof memoryDisk>;
let store: ProjectStore;
const run = vi.fn();
const reopen = () => new ProjectStore(disk, run);
async function importGame(name = "MoyaGra_u12") {
  const response = await store.upload(`/ode/upload/project/${name}`, file(gameBytes()));
  expect(response).toContain("[UPLOAD RESPONSE BEGIN]SUCCESS#DELIM#0#DELIM#");
  return idOf((await store.projects()).split("\n").find((r) => r.includes(`#${name}#`))!);
}

beforeEach(() => {
  disk = memoryDisk();
  store = reopen();
  run.mockReset();
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`);
  URL.revokeObjectURL = vi.fn();
});

test("an imported project is still there after a restart, with the same id", async () => {
  const id = await importGame();
  const again = reopen();
  expect(idOf(await again.projects())).toBe(id);
  expect(Number.isSafeInteger(id)).toBe(true);
  expect((await again.files(id)).split("\n")).toContain("assets/kit.png");
  expect(await again.text(id, `${DIR}/MoyaGra_u12/Screen1.bky`)).toContain("<xml");
});

test("importing under another name renames the package but keeps the content", async () => {
  const id = await importGame("Druha");
  const files = (await store.files(id)).split("\n");
  expect(files).toContain(`${DIR}/Druha/Screen1.scm`);
  expect(files.join()).not.toContain("MoyaGra_u12");
  const properties = parseProperties(await store.text(id, "youngandroidproject/project.properties"));
  expect(properties.get("name")).toBe("Druha");
  expect(properties.get("main")).toBe("appinventor.ai_surnin_v.Druha.Screen1");
  expect(loadProject(await disk.read("Druha")).assets.size).toBe(loadProject(gameBytes()).assets.size);
});

test("saving reaches the disk before it is reported", async () => {
  const id = await importGame();
  const path = `${DIR}/MoyaGra_u12/Screen1.bky`;
  expect(await store.save(id, path, "<xml>нове</xml>")).toBeGreaterThan(0);
  expect(strFromU8(unzipSync(await disk.read("MoyaGra_u12"))[path]!)).toBe("<xml>нове</xml>");
});

test("several saves at once end with the last content on disk", async () => {
  const id = await importGame();
  const path = `${DIR}/MoyaGra_u12/Screen1.bky`;
  await Promise.all(["1", "2", "3"].map((x) => store.save(id, path, x)));
  expect(strFromU8(unzipSync(await disk.read("MoyaGra_u12"))[path]!)).toBe("3");
});

test("a failed write is reported, remembered as unsaved, and the next save recovers", async () => {
  const id = await importGame();
  const path = `${DIR}/MoyaGra_u12/Screen1.bky`;
  const write = vi.spyOn(disk, "write").mockRejectedValueOnce(new Error("диск повний"));
  await expect(store.save(id, path, "a")).rejects.toThrow("диск повний");
  expect(store.unsaved).toBe(true);
  await store.save(id, path, "a");
  expect(write).toHaveBeenCalledTimes(2);
  expect(store.unsaved).toBe(false);
});

test("a new project can be opened by the simulator", async () => {
  const scm = '#|\n$JSON\n{"Properties":{"$Name":"Screen1","$Type":"Form"}}\n|#';
  const id = idOf(await store.create("Nova", "appinventor.ai_test.Nova.Screen1", scm));
  const project = loadProject(await disk.read("Nova"));
  expect(project.name).toBe("Nova");
  expect(project.screens[0]!.name).toBe("Screen1");
  await expect(store.create("nova", "appinventor.ai_test.nova.Screen1", scm)).rejects.toThrow("вже є");
  await store.addScreen(id, "src/appinventor/ai_test/Nova/Screen2.scm", scm);
  expect((await store.files(id)).split("\n")).toContain("src/appinventor/ai_test/Nova/Screen2.bky");
  await store.deleteFile(id, "src/appinventor/ai_test/Nova/Screen2.scm");
  expect(await store.files(id)).not.toContain("Screen2");
});

test("a copy is independent and a deleted project disappears", async () => {
  const id = await importGame();
  const copy = idOf(await store.copy(id, "Kopiya"));
  await store.save(copy, `${DIR}/Kopiya/Screen1.bky`, "copy");
  expect(await store.text(id, `${DIR}/MoyaGra_u12/Screen1.bky`)).not.toBe("copy");
  await store.remove(id);
  const names = (await reopen().projects()).split("\n").map((r) => r.split("#DELIM#")[1]);
  expect(names).toEqual(["Kopiya"]);
});

test("uploaded pictures get a link that changes with the picture", async () => {
  const id = await importGame();
  expect(await store.upload(`http://x/ode/upload/file/${id}/assets/Мій кіт.png`, file(strToU8("1")))).toContain("SUCCESS");
  const first = store.fileUrl(id, "assets/Мій кіт.png");
  expect(first).toBe(store.fileUrl(id, "assets/Мій кіт.png"));
  await store.upload(`/ode/upload/file/${id}/assets/Мій кіт.png`, file(strToU8("2")));
  expect(store.fileUrl(id, "assets/Мій кіт.png")).not.toBe(first);
  expect(await store.base64(id, "assets/Мій кіт.png")).toBe(btoa("2"));
  expect(store.fileUrl(id, "assets/none.png")).toBe("");
});

test("wrong files are refused without touching the disk", async () => {
  expect(await store.upload("/ode/upload/project/Bad", file(strToU8("not a zip")))).toContain("NOT_PROJECT_ARCHIVE");
  expect(await store.upload("/ode/upload/project/Bad", file(zipSync({ "a.txt": strToU8("x") })))).toContain("NOT_PROJECT_ARCHIVE");
  const id = await importGame();
  await expect(store.upload(`/ode/upload/file/${id}/src/evil.scm`, file(strToU8("x")))).rejects.toThrow();
  expect((await disk.list()).length).toBe(1);
});

test("project settings survive and unknown properties are kept", async () => {
  const id = await importGame();
  const settings = JSON.parse(await store.settings(id)).SimpleSettings;
  expect(settings.Sizing).toBeTruthy();
  const before = parseProperties(await store.text(id, "youngandroidproject/project.properties"));
  await store.storeSettings(id, JSON.stringify({ SimpleSettings: { ...settings, AppName: "Гра: 1=1", LastOpened: "Screen1" } }));
  const after = parseProperties(await store.text(id, "youngandroidproject/project.properties"));
  expect(after.get("aname")).toBe("Гра: 1=1");
  expect(after.get("main")).toBe(before.get("main"));
  expect(JSON.parse(await reopen().settings(id)).SimpleSettings.AppName).toBe("Гра: 1=1");
});

test("properties are written the way Java reads them", () => {
  const text = formatProperties(new Map([["aname", " Кіт=\\1\n"], ["projectcolors", '{"a":"b"}']]));
  expect(text).toBe('aname=\\ \\u041A\\u0456\\u0442\\=\\\\1\\n\nprojectcolors={"a":"b"}');
  expect(parseProperties(`#comment\r\n${text}`)).toEqual(new Map([["aname", " Кіт=\\1\n"], ["projectcolors", '{"a":"b"}']]));
});

test("download exports to the Downloads folder and run gives the simulator the current project", async () => {
  const id = await importGame();
  expect(await store.download(`download/project-source/${id}`)).toContain("MoyaGra_u12.aia");
  expect(loadProject(disk.exported.get("MoyaGra_u12.aia")!).name).toBe("MoyaGra_u12");
  await expect(store.download("download/userfile/android.keystore")).rejects.toThrow();
  await store.run(id);
  expect(run).toHaveBeenCalledWith("MoyaGra_u12", expect.any(Uint8Array));
});

test("one broken or oddly named file in the folder does not hide the others", async () => {
  await importGame();
  await disk.write("Zlamana", strToU8("junk"), true);
  await disk.write("Моя гра (1)", gameBytes(), true);
  const again = reopen();
  const records = (await again.projects()).split("\n");
  expect(records.map((r) => r.split("#DELIM#")[1])).toEqual(["MoyaGra_u12", "Zlamana"]);
  await expect(again.files(idOf(records[1]!))).rejects.toThrow("архів");
});

test("run and closing wait for every save that has started, not only the first", async () => {
  const id = await importGame();
  const write = disk.write;
  vi.spyOn(disk, "write").mockImplementation(async (...args) => {
    await new Promise((r) => setTimeout(r, 20));
    return write(...args);
  });
  const path = `${DIR}/MoyaGra_u12/Screen1.bky`;
  void store.save(id, `${DIR}/MoyaGra_u12/Screen1.scm`, await store.text(id, `${DIR}/MoyaGra_u12/Screen1.scm`));
  void store.save(id, path, "<xml>last</xml>");
  await store.run(id);
  expect(strFromU8(unzipSync(run.mock.calls[0]![1])[path]!)).toBe("<xml>last</xml>");
  void store.save(id, path, "<xml>closing</xml>");
  expect(await store.flush()).toBe(true);
  expect(strFromU8(unzipSync(await disk.read("MoyaGra_u12"))[path]!)).toBe("<xml>closing</xml>");
  vi.spyOn(disk, "write").mockRejectedValue(new Error("диск повний"));
  store.save(id, path, "x").catch(() => undefined);
  expect(await store.flush()).toBe(false);
});

test("file names that could carry page code are refused on import and on upload", async () => {
  const bad = "<img src=x onerror=alert(1)>.png";
  const files = { ...unzipSync(gameBytes()), [`assets/${bad}`]: new Uint8Array(1) };
  const answer = await store.upload("upload/project/Evil", new Blob([zipSync(files) as Uint8Array<ArrayBuffer>]));
  expect(answer).toContain("NOT_PROJECT_ARCHIVE");
  const id = await importGame();
  await expect(store.upload(`upload/file/${id}/assets/${bad}`, new Blob(["x"]))).rejects.toThrow("назв");
});
