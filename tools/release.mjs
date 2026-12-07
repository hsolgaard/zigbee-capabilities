// Release the UAT site to the live site, or stamp asset versions in place.
//
//   node tools/release.mjs live 2026.12.04   copy docs/uat to docs, make it
//                                            the live site, stamp versions
//   node tools/release.mjs uat  uat5         only stamp versions in docs/uat
//
// "Live" means: no noindex, no UAT tags, static device pages switched on,
// and every script, stylesheet and module import carrying ?v=<version> so
// browsers and caches load the new release instead of an old copy.
// Run tools/build-static-pages.mjs afterwards (the workflow does this too).
import fs from "fs";
import path from "path";

const [mode, version] = process.argv.slice(2);
if (!["live", "uat"].includes(mode) || !version) {
  console.error("Usage: node tools/release.mjs live|uat <version>");
  process.exit(1);
}
const ROOT = "docs";
const UAT = path.join(ROOT, "uat");

/** Add or replace ?v= on relative .js and .css references. */
export function stamp(text, v, kind) {
  const addV = (ref) => `${ref.replace(/\?v=[^"']*$/, "")}?v=${v}`;
  if (kind === "html") {
    return text.replace(/\b(src|href)="(?![a-z]+:|\/|#)([^"]+?\.(?:js|css))(\?v=[^"]*)?"/gi, (_, a, ref) => `${a}="${addV(ref)}"`);
  }
  return text.replace(/(\bfrom\s+|\bimport\s*\(\s*)(["'])(\.\.?\/[^"']+?\.js)(\?v=[^"']*)?\2/g, (_, pre, q, ref) => `${pre}${q}${addV(ref)}${q}`);
}

function stampDir(dir, v) {
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    if (!fs.statSync(full).isFile()) continue;
    if (f.endsWith(".html")) fs.writeFileSync(full, stamp(fs.readFileSync(full, "utf8"), v, "html"));
    if (f.endsWith(".js")) fs.writeFileSync(full, stamp(fs.readFileSync(full, "utf8"), v, "js"));
  }
}

function makeLive(html) {
  return html
    .replace(/\s*<meta name="robots" content="noindex, nofollow">/, "")
    .replace(/\s*<span class="uat-tag"[^>]*>[^<]*<\/span>/g, "")
    .replace(/<p class="small">UAT version [^<]*<\/p>/, `<p class="small">Release ${version}</p>`);
}

if (mode === "uat") {
  stampDir(UAT, version);
  console.log(`Stamped ${UAT} with ?v=${version}`);
  process.exit(0);
}

// ---- live ----
for (const f of fs.readdirSync(UAT)) {
  const src = path.join(UAT, f);
  if (!fs.statSync(src).isFile()) continue;
  // Pictures (the guide's screenshots) are copied as they are.
  if (/\.(png|jpe?g|webp|gif|ico)$/i.test(f)) {
    fs.copyFileSync(src, path.join(ROOT, f));
    continue;
  }
  let text = fs.readFileSync(src, "utf8");
  if (f.endsWith(".html")) text = makeLive(text);
  if (f === "evidence.js") text = text.replace("export const STATIC_PAGES = false;", "export const STATIC_PAGES = true;");
  fs.writeFileSync(path.join(ROOT, f), text);
}

// Pages that moved: keep old addresses working.
const redirect = (to, title) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title} - Zigbee Capabilities</title>
<link rel="canonical" href="${to}">
<meta http-equiv="refresh" content="0; url=${to}">
<script>location.replace("${to}" + location.hash);</script>
<script data-goatcounter="https://solgaardzigbee.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>
</head>
<body><p>This page has moved to <a href="${to}">${title}</a>.</p></body>
</html>
`;
fs.writeFileSync(path.join(ROOT, "issues.html"), redirect("insights.html", "Real-world insights"));
fs.writeFileSync(path.join(ROOT, "about.html"), redirect("guide.html", "Guide"));
for (const old of ["issues.js"]) {
  const p = path.join(ROOT, old);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

// Missing pages: a device page that hasn't been built yet falls back to the
// dynamic one; anything else gets a friendly page.
fs.writeFileSync(
  path.join(ROOT, "404.html"),
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found - Zigbee Capabilities</title>
<link rel="icon" href="/logo.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css?v=${version}">
<script>
  (function () {
    var m = location.pathname.match(/^\\/d\\/([^/]+)\\/([^/]+)\\.html$/);
    if (m) location.replace("/device.html?manufacturer=" + encodeURIComponent(m[1]) + "&model=" + encodeURIComponent(m[2]));
  })();
</script>
<script data-goatcounter="https://solgaardzigbee.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>
</head>
<body>
<main class="wrap" style="padding:40px 20px">
  <p class="site-name"><a href="/index.html"><img class="site-logo" src="/logo.svg" alt="" width="28" height="28">Zigbee Capabilities</a></p>
  <h1>Page not found</h1>
  <p>This page doesn't exist, or has moved. Try <a href="/devices.html">Explore devices</a> or the <a href="/index.html">home page</a>.</p>
</main>
</body>
</html>
`
);

stampDir(ROOT, version);
console.log(`Released docs/uat to docs as ${version}`);
