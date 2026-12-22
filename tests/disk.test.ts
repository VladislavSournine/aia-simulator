import { expect, test, vi } from "vitest";
import { shelfDisk, type Shelf } from "../src/editor/disk";

function mapShelf(): Shelf {
  const map = new Map<string, unknown>();
  return {
    get: async <T>(key: string) => structuredClone(map.get(key)) as T | undefined,
    put: async (key, value) => void map.set(key, structuredClone(value)),
    delete: async (key) => void map.delete(key),
    keys: async () => [...map.keys()],
  };
}
const bytes = (...xs: number[]) => new Uint8Array(xs);

test("projects and settings outlive the page that wrote them", async () => {
  const shelf = mapShelf();
  const first = shelfDisk(shelf, vi.fn());
  await first.write("Gra", bytes(1, 2), true);
  await first.setPref("settings", "{}");
  const again = shelfDisk(shelf, vi.fn());
  expect((await again.list()).map((f) => f.name)).toEqual(["Gra"]);
  expect([...(await again.read("Gra"))]).toEqual([1, 2]);
  expect(await again.pref("settings")).toBe("{}");
  expect(await again.pref("backpack")).toBe("");
});

test("a new project never replaces an existing one, a save does and keeps its creation time", async () => {
  const disk = shelfDisk(mapShelf(), vi.fn());
  await disk.write("Gra", bytes(1), true);
  const { created } = (await disk.list())[0]!;
  await expect(disk.write("Gra", bytes(2), true)).rejects.toThrow("Gra");
  await disk.write("Gra", bytes(3), false);
  expect([...(await disk.read("Gra"))]).toEqual([3]);
  expect((await disk.list())[0]!.created).toBe(created);
});

test("settings do not show up as projects, removed projects are gone", async () => {
  const disk = shelfDisk(mapShelf(), vi.fn());
  await disk.setPref("Gra", "x");
  await disk.write("Gra", bytes(1), true);
  await disk.remove("Gra");
  expect(await disk.list()).toEqual([]);
  await expect(disk.read("Gra")).rejects.toThrow("Gra");
  expect(await disk.pref("Gra")).toBe("x");
});

test("export hands the file to the browser and reports its name", async () => {
  const save = vi.fn();
  expect(await shelfDisk(mapShelf(), save).exportFile("Gra.aia", bytes(7))).toBe("Gra.aia");
  expect(save).toHaveBeenCalledWith("Gra.aia", bytes(7));
});
