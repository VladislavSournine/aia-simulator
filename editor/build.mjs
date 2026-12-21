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
execFileSync(ant, ["-Dskip.ios=true", "-DDocs.uptodate=true", "-Dlocal.services=true", "-Dlocale=uk", "-Drelease=true",
  "CopyToBuildWar", "YaClientApp", "CopyToBuildWarPost"], { cwd: appengine, stdio: "inherit" });

const war = join(appengine, "build/war");
mkdirSync(out, { recursive: true });
const unused = /\.gwt\.rpc$|compilation-mappings\.txt$|\.devmode\.js$|messages(_(?!uk\.)\w+)?\.nocache\.js$/;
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
  .replaceAll("<%=translation%>", "ode/messages_uk.nocache.js")
  .replaceAll("<%= odeBase %>", "")
  .replace(/aiblockly-@\w+@\.js/, readdirSync(join(out, "ode")).find((file) => file.startsWith("aiblockly-")))
  .replace(/<%[\s\S]*?%>/g, "")
  .replace(/<!--meta name="gwt:property"[^>]*-->/, `<meta name="gwt:property" content="locale=uk">
    <script>
      window.aiaStore = parent.aiaStore;
      window.alert = function (text) { parent.alert(text); };
      window.confirm = function (text) { return parent.confirm(text); };
    </script>`)
  .replace("</head>", `  <link type="text/css" rel="stylesheet" href="aia.css">\n  </head>`)
  .trim();
if (/<%|@\w+@/.test(page) || !page.includes("aiaStore")) throw new Error("index.jsp has changed, check the replacements");
writeFileSync(join(out, "index.html"), page);

const size = (path) => (statSync(path).isDirectory() ? readdirSync(path).reduce((sum, f) => sum + size(join(path, f)), 0) : statSync(path).size);
console.log(`public/editor: ${(size(out) / 1048576).toFixed(1)} MB`);
