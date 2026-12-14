// Build a static page for every device, plus sitemap.xml and robots.txt.
//
//   node tools/build-static-pages.mjs
//
// Each page (docs/d/<maker>/<model>.html) carries the device's summary as
// plain HTML: name, kind, evidence counts, what it declares and what was
// tested, problems people found. Search engines, link previews and tools
// that don't run JavaScript see that. In a browser, the same device page
// script then loads and replaces it with the full interactive page.
//
// Uses the site's own modules, so the wording matches the live site. Runs in
// the "Build static pages" workflow after every index rebuild; everything it
// writes is derived, so the workflow commits it straight to main.
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

const SITE = "https://zigbee.solgaard.uk";
const DOCS = "docs";
const OUT = path.join(DOCS, "d");
const read = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(path.join("data", f), "utf8"));
  } catch (e) {
    return fallback;
  }
};
const mod = (f) => import(pathToFileURL(path.resolve(DOCS, f)).href);

const { makeCtx, buildRows } = await mod("capabilities.js");
const { evidenceCounts, ownerRating, escapeHtml: esc, staticDevicePath } = await mod("evidence.js");

const index = read("index.json", []);
const answers = read("answers.json", {});
const behaviour = read("behaviour.json", {});
const known = read("known-issues.json", { devices: {} });
const questions = read("questions.json", null);

const template = fs.readFileSync(path.join(DOCS, "device.html"), "utf8");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// From docs/d/<maker>/ every relative link needs ../../ in front.
function relink(html) {
  return html.replace(/\b(href|src)="(?![a-z]+:|\/|#|\.\.\/)([^"]*)"/gi, (_, a, v) => `${a}="../../${v}"`);
}

function summaryHtml(ctx, c, rows, issues, rating) {
  const kind = [ctx.typeLabel, ctx.power === "battery" ? "Battery powered" : ctx.power === "mains" ? "Mains powered" : ""].filter(Boolean).join(" · ");
  const fw = [...new Set(ctx.entries.map((e) => e.firmware).filter(Boolean))];
  const line = (r) => `<li><strong>${esc(r.need)}</strong>: the device says ${esc(r.says.chip.toLowerCase())}; tested in homes: ${esc(r.tested.untested ? "not tested yet" : `${r.tested.chip.toLowerCase()} (${r.tested.text})`)}.</li>`;
  return `
  <h1>${esc(ctx.manufacturer)} ${esc(ctx.model)}</h1>
  ${kind ? `<p class="muted">${esc(kind)}</p>` : ""}
  <p>${plural(c.scans, "scan")} · ${plural(c.tests, "binding test")} · ${plural(c.reports, "owner report")}${fw.length ? ` · firmware seen: ${esc(fw.join(", "))}` : ""}${rating ? ` · owners rate it ${rating.average.toFixed(1)} out of 5 (${plural(rating.count, "owner")})` : ""}</p>
  ${rows.length ? `<h2>What this device can do</h2><ul>${rows.map(line).join("")}</ul>` : ""}
  ${issues.length ? `<h2>Problems people found</h2><ul>${issues.map((i) => `<li><strong>${esc(i.title)}</strong>: ${esc(i.summary)}</li>`).join("")}</ul>` : ""}`;
}

function description(ctx, c, rows, issues) {
  const declared = rows.filter((r) => r.says.kind !== "none").slice(0, 3).map((r) => r.need.charAt(0).toLowerCase() + r.need.slice(1));
  const parts = [
    `${ctx.manufacturer} ${ctx.model}${ctx.typeLabel ? ` (${ctx.typeLabel.toLowerCase()})` : ""}: what it supports and how it behaves in real Zigbee homes.`,
    `${plural(c.scans, "scan")}, ${plural(c.tests, "binding test")}, ${plural(c.reports, "owner report")}.`,
    declared.length ? `Declares: ${declared.join("; ")}.` : "",
    issues.length ? `${plural(issues.length, "problem")} reported.` : "",
  ];
  return parts.filter(Boolean).join(" ").slice(0, 300);
}

function pageHtml(ctx, c, rows, issues, rating) {
  const rel = staticDevicePath(ctx.manufacturer, ctx.model);
  const url = `${SITE}/${rel}`;
  const title = `${ctx.manufacturer} ${ctx.model} - Zigbee Capabilities`;
  const desc = description(ctx, c, rows, issues);
  const head = `<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Zigbee Capabilities">
<meta property="og:title" content="${esc(`${ctx.manufacturer} ${ctx.model}`)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta name="twitter:card" content="summary">`;
  let html = template
    .replace(/<title>[^<]*<\/title>\s*<meta name="description" content="[^"]*">/, head)
    .replace(
      /<main class="wrap device-page" id="device-body">[\s\S]*?<\/main>/,
      `<main class="wrap device-page" id="device-body" data-manufacturer="${esc(ctx.manufacturer)}" data-model="${esc(ctx.model)}">${summaryHtml(ctx, c, rows, issues, rating)}
</main>`
    );
  return relink(html);
}

// ---- build ----
const byDevice = new Map();
index.forEach((e) => {
  const k = `${e.manufacturer_slug}/${e.model_slug}`;
  if (!byDevice.has(k)) byDevice.set(k, []);
  byDevice.get(k).push(e);
});

// UAT 18: devices nobody has scanned yet but with binding results or owner
// answers get a page too, so a search engine can find them (a Hue dimmer
// someone tested). A model reported under another name (same_as) doesn't:
// its results are counted on the other page.
const sameAs = (read("device-names.json", {}) || {}).same_as || {};
const evidenceOnly = new Map();
for (const src of [behaviour, answers]) {
  for (const [key, v] of Object.entries(src || {})) {
    if (byDevice.has(key) || evidenceOnly.has(key) || sameAs[key] || !v || !v.manufacturer || !v.model) continue;
    evidenceOnly.set(key, v);
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
const urls = [];
for (const [key, entries] of byDevice) {
  const first = entries[0];
  if (!first.manufacturer || !first.model) continue;
  const answerDoc = answers[key] || null;
  const ctx = makeCtx({ manufacturer: first.manufacturer, model: first.model, entries, answerDoc, behaviour: behaviour[key] || null, Q: questions });
  const rows = buildRows(ctx);
  const c = evidenceCounts({ entries, behaviour: behaviour[key], answers: answerDoc });
  const issues = ((known.devices || {})[key] || {}).issues || [];
  const rel = staticDevicePath(first.manufacturer, first.model);
  fs.mkdirSync(path.join(DOCS, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(DOCS, rel), pageHtml(ctx, c, rows, issues, ownerRating(answerDoc)));
  const last = entries.map((e) => e.last_seen).filter(Boolean).sort().pop();
  urls.push({ loc: `${SITE}/${rel}`, lastmod: last ? String(last).slice(0, 10) : null });
}

for (const [key, v] of evidenceOnly) {
  const answerDoc = answers[key] || null;
  const ctx = makeCtx({ manufacturer: v.manufacturer, model: v.model, entries: [], answerDoc, behaviour: behaviour[key] || null, Q: questions });
  const rows = buildRows(ctx);
  const c = evidenceCounts({ entries: [], behaviour: behaviour[key], answers: answerDoc });
  const issues = ((known.devices || {})[key] || {}).issues || [];
  const rel = staticDevicePath(v.manufacturer, v.model);
  fs.mkdirSync(path.join(DOCS, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(DOCS, rel), pageHtml(ctx, c, rows, issues, ownerRating(answerDoc)));
  const b = behaviour[key] || {};
  const last = [b.direct_binding, b.group_binding, ...Object.values(b.binding || {}), ...Object.values(b.controlled_by || {})]
    .map((x) => x && x.last_reported)
    .filter(Boolean)
    .sort()
    .pop();
  urls.push({ loc: `${SITE}/${rel}`, lastmod: last ? String(last).slice(0, 10) : null });
}

const pages = ["", "find.html", "devices.html", "insights.html", "works-together.html", "discussions.html", "help.html", "manufacturers.html", "contribute.html", "guide.html", "case-studies.html", "clusters.html"];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `  <url><loc>${SITE}/${p}</loc></url>`).join("\n")}
${urls
  .sort((a, b) => a.loc.localeCompare(b.loc))
  .map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`)
  .join("\n")}
</urlset>
`;
fs.writeFileSync(path.join(DOCS, "sitemap.xml"), sitemap);
fs.writeFileSync(path.join(DOCS, "robots.txt"), `User-agent: *\nDisallow: /uat/\nDisallow: /review.html\n\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`Built ${urls.length} device pages and sitemap.xml`);
