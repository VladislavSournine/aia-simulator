export interface Block {
  type: string;
  fields: Record<string, string>;
  /** Attributes of the block's <mutation> element. */
  mutation: Record<string, string>;
  /** Names listed inside the mutation: procedure arguments or local variables. */
  names: string[];
  /** Untranslated event parameter name, saved when the editor shows a translated one. */
  eventParam?: string;
  values: Record<string, Block>;
  statements: Record<string, Block[]>;
}

export function parseBlocks(xml: string): Block[] {
  if (!xml.trim()) return [];
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("Файл блоків пошкоджений.");
  return children(doc.documentElement, "block").flatMap((el) => (isDisabled(el) ? [] : [parseBlock(el)]));
}

const children = (el: Element, tag: string) => [...el.children].filter((c) => c.localName === tag);
const isDisabled = (el: Element) => el.getAttribute("disabled") === "true" || !!el.getAttribute("disabled-reasons");

function parseBlock(el: Element): Block {
  const block: Block = { type: el.getAttribute("type") ?? "", fields: {}, mutation: {}, names: [], values: {}, statements: {} };
  for (const child of el.children) {
    const name = child.getAttribute("name") ?? "";
    if (child.localName === "field") block.fields[name] = child.textContent ?? "";
    if (child.localName === "mutation") {
      for (const attr of child.attributes) block.mutation[attr.name] = attr.value;
      block.names = [...child.children]
        .filter((c) => c.localName === "arg" || c.localName === "localname")
        .map((c) => c.getAttribute("name") ?? "");
      block.eventParam = children(child, "eventparam")[0]?.getAttribute("name") ?? undefined;
    }
    if (child.localName === "value") {
      const inner = children(child, "block")[0];
      if (inner && !isDisabled(inner)) block.values[name] = parseBlock(inner);
    }
    if (child.localName === "statement") block.statements[name] = parseChain(children(child, "block")[0]);
  }
  return block;
}

function parseChain(first: Element | undefined): Block[] {
  const result: Block[] = [];
  for (let el = first; el; ) {
    if (!isDisabled(el)) result.push(parseBlock(el));
    const next: Element | undefined = children(el, "next")[0];
    el = next && children(next, "block")[0];
  }
  return result;
}
