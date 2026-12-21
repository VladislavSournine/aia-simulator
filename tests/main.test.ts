import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { expect, test, vi } from "vitest";
import { b, get, global, list, num, on } from "./helpers";

function aia(blocks: string[]) {
  const scm = '#|\n$JSON\n{"Properties":{"$Name":"Screen1","$Type":"Form"}}\n|#';
  return zipSync({ "src/a/Screen1.scm": strToU8(scm), "src/a/Screen1.bky": strToU8(`<xml>${blocks.join("")}</xml>`) });
}

test("a project that breaks drawing does not stop the window from working", async () => {
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(readFileSync("index.html", "utf8"))![1]!;
  await import("../src/ui/main");
  const input = document.getElementById("file") as HTMLInputElement;
  const open = (bytes: Uint8Array) => {
    Object.defineProperty(input, "files", { configurable: true, value: [{ name: "t.aia", arrayBuffer: async () => bytes.slice().buffer }] });
    Object.defineProperty(input, "value", { configurable: true, writable: true, value: "" });
    input.dispatchEvent(new Event("change"));
  };
  const message = document.getElementById("message")!;

  // A list that contains itself cannot be printed.
  open(aia([global("a", list(num(1))), on("Form", "Screen1", "Initialize", [
    b("lists_add_items", { m: '<mutation items="1"></mutation>', v: { LIST: get("global a"), ITEM0: get("global a") } })])]));
  await vi.waitFor(() => expect(message.hidden).toBe(false));

  open(aia([global("ok", num(5))]));
  await vi.waitFor(() => expect(document.getElementById("globals")!.textContent).toBe("ok5"));
  expect(message.hidden).toBe(true);
});
