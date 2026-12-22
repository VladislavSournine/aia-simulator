// Builds App Inventor's editor into public/editor. Needed only after a change in appinventor.patch;
// the result is committed, so the application itself builds without Java.
//   node editor/build.mjs <folder with appinventor-sources> <ant executable>
// The sources must be at COMMIT with editor/appinventor.patch applied. JAVA_HOME: JDK 11.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const COMMIT = "7109052";
const [sources, ant] = process.argv.slice(2);
if (!sources || !ant) throw new Error("Usage: node editor/build.mjs <appinventor-sources> <ant>");
const head = execFileSync("git", ["-C", sources, "rev-parse", "HEAD"], { encoding: "utf8" });
if (!head.startsWith(COMMIT)) throw new Error(`Expected App Inventor commit ${COMMIT}, found ${head}`);
const out = new URL("../public/editor", import.meta.url).pathname;
if (existsSync(out)) throw new Error(`Remove ${out} first: old compiled files must not stay next to new ones`);

const appengine = join(sources, "appinventor/appengine");
execFileSync(ant, ["-Dskip.ios=true", "-DDocs.uptodate=true", "-Dlocal.services=true",
  "-Dclient.flags=-XnocodeSplitting", "-Drelease=true",
  "CopyToBuildWar", "YaClientApp", "CopyToBuildWarPost"], { cwd: appengine, stdio: "inherit" });

const war = join(appengine, "build/war");
mkdirSync(out, { recursive: true });
const unused = /\.gwt\.rpc$|compilation-mappings\.txt$|\.devmode\.js$|messages_(ru|he)\.nocache\.js$|messages_\w+\.cache\.js$/;
for (const part of ["ode", "static", "images", "favicon.ico"]) {
  cpSync(join(war, part), join(out, part), { recursive: true, filter: (file) => !unused.test(file) });
}
cpSync(new URL("aia.css", import.meta.url).pathname, join(out, "aia.css"));
cpSync(new URL("../src-tauri/icons/128x128.png", import.meta.url).pathname, join(out, "icon.png"));
cpSync(join(sources, "LICENSE"), join(out, "LICENSE"));

// The page is a server template with a few settings; here they are fixed.
let page = readFileSync(join(appengine, "war/index.jsp"), "utf8")
  .replace(/<% if \(!gatag[\s\S]*?<% } %>/g, "")
  .replace(/<% if \(!odeBase[\s\S]*?<% } %>/g, "")
  .replace(/<script[^>]*src="<%=translation%>"[^>]*><\/script>/, `<script src="messages.js"></script>`)
  .replaceAll("<%= odeBase %>", "")
  .replace(/aiblockly-@\w+@\.js/, readdirSync(join(out, "ode")).find((file) => file.startsWith("aiblockly-")))
  .replace(/<%[\s\S]*?%>/g, "")
  // The same rules as the application's, for the website, where the server sends none.
  .replace(/<!--meta name="gwt:property"[^>]*-->/, `<meta http-equiv="Content-Security-Policy" content="script-src 'self'; object-src 'none'; base-uri 'self'">
    <script src="host.js"></script>`)
  // Tauri parses pages as if scripts were off, which moves this message out of its hidden place.
  .replace(/<noscript>[\s\S]*?<\/noscript>/, "")
  .replace("</head>", `  <link type="text/css" rel="stylesheet" href="aia.css">\n  </head>`)
  .trim();
if (/<%|@\w+@|<noscript/.test(page) || !page.includes("host.js") || !page.includes("messages.js")) throw new Error("index.jsp has changed, check the replacements");

// Scripts inside the page move to files: the application's rules forbid inline ones.
let inline = 0;
page = page.replace(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g, (_, code) => {
  const name = `page${++inline}.js`;
  writeFileSync(join(out, name), code);
  return `<script src="${name}"></script>`;
});
writeFileSync(join(out, "index.html"), page);
const languages = readdirSync(join(out, "ode")).flatMap((file) => /^messages_(\w+)\.nocache\.js$/.exec(file)?.[1] ?? []);
for (const name of ["host.js", "messages.js"]) {
  const code = readFileSync(new URL(name, import.meta.url), "utf8");
  writeFileSync(join(out, name), code.replace("[/* languages */]", JSON.stringify(languages)));
}

const size = (path) => (statSync(path).isDirectory() ? readdirSync(path).reduce((sum, f) => sum + size(join(path, f)), 0) : statSync(path).size);
console.log(`public/editor: ${(size(out) / 1048576).toFixed(1)} MB`);
