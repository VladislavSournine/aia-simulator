/** Raw JSON: App Inventor writes it without the usual escaping. */
const RAW = "projectcolors";
const ESCAPES: Record<string, string> = { "\n": "\\n", "\r": "\\r", "\t": "\\t" };
const UNESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t" };

/** Reads youngandroidproject/project.properties (Java's Properties format). */
export function parseProperties(text: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf("=");
    if (at < 0 || /^\s*[#!]/.test(line)) continue;
    const key = line.slice(0, at).trim();
    const value = line.slice(at + 1).replace(/^\s+/, "");
    result.set(key, key === RAW ? value : value.replace(/\\(?:u([0-9a-fA-F]{4})|(.))/g, (_, hex?: string, char?: string) =>
      hex ? String.fromCharCode(parseInt(hex, 16)) : UNESCAPES[char!] ?? char!));
  }
  return result;
}

export function formatProperties(properties: Map<string, string>): string {
  return [...properties].map(([key, value]) => `${key}=${key === RAW ? value : value
    .replace(/[\\=:#!]/g, "\\$&")
    .replace(/^ /, "\\ ")
    .replace(/[\n\r\t]/g, (c) => ESCAPES[c]!)
    .replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`)}`).join("\n");
}

/** App Inventor's setting name → key in project.properties, as in YoungAndroidSettingsBuilder. */
const KEYS: Record<string, string> = {
  Icon: "icon", VersionCode: "versioncode", AndroidMinSdk: "androidminsdk", VersionName: "versionname",
  UsesLocation: "useslocation", AppName: "aname", Sizing: "sizing", ShowListsAsJson: "showlistsasjson",
  TutorialURL: "tutorialurl", BlocksToolkit: "subsetjson", ActionBar: "actionbar", Theme: "theme",
  PrimaryColor: "color.primary", PrimaryColorDark: "color.primary.dark", AccentColor: "color.accent",
  DefaultFileScope: "defaultfilescope", ProjectColors: RAW, AIVersioning: "aiversioning", LastOpened: "lastopened",
  BuildNumber: "buildnumber",
};
const DEFAULTS: Record<string, string> = { ProjectColors: "{}", BuildNumber: "1" };
const CATEGORY = "SimpleSettings";

export function toSettings(properties: Map<string, string>): string {
  return JSON.stringify({
    [CATEGORY]: Object.fromEntries(Object.entries(KEYS).map(([name, key]) => [name, properties.get(key) ?? DEFAULTS[name] ?? ""])),
  });
}

export function applySettings(properties: Map<string, string>, settings: string): Map<string, string> {
  const values: Record<string, unknown> = JSON.parse(settings)[CATEGORY] ?? {};
  const result = new Map(properties);
  for (const [name, key] of Object.entries(KEYS)) {
    if (!(name in values)) continue;
    const value = String(values[name] ?? "");
    if (value) result.set(key, value);
    else result.delete(key);
  }
  return result;
}
