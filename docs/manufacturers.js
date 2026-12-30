// For manufacturers: one manufacturer's models, the evidence for each, the
// problems people found and what works. Worked out from the data files;
// nothing is curated by hand.
import { fetchCapabilityIndex } from "./capexplorer.js?v=2026.12.30";
import { fetchQuestions, fetchAnswersDoc } from "./device-answers.js?v=2026.12.30";
import { fetchBehaviour, fetchKnownIssues, issueHtml } from "./issues-data.js?v=2026.12.30";
import { escapeHtml as esc, deviceUrl, evidenceCounts, ownerRating, ownerRatingHtml } from "./evidence.js?v=2026.12.30";
import { makeCtx } from "./capabilities.js?v=2026.12.30";
import { buildFindings, isFinding } from "./findings.js?v=2026.12.30";
import { makerPairs, recentActivity, makerDiscussions, makerTestCount, KIND_TEXT } from "./maker-extras.js?v=2026.12.30";
import { fetchOpportunities, oppCardHtml, promiseChip, brandOf, brandSlug, feedUrl, TUYA_LABEL, REPO_URL } from "./opportunities-data.js?v=2026.12.30";
import { KIND_CHIP, pairUrl } from "./works-together-data.js?v=2026.12.30";
import { fetchDiscussions, threadHtml, cycleText } from "./discussions-data.js?v=2026.12.30";
import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2026.12.30";

const $ = (id) => document.getElementById(id);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

let DATA = null;
const RAW = `https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/`;
// null when a file couldn't be loaded; the page says so instead of
// showing it as "nothing found" (UAT 26).
const getJson = (name) =>
  fetch(RAW + name, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
const unavailable = (what) => `<p class="muted load-failed">Couldn't load ${esc(what)} just now, so this section is incomplete. Try reloading.</p>`;
let CASES = {}; // device key -> case study anchor, read from case-studies.html

// Case studies are Hans's own write-ups; each section names its device with
// data-device, so links appear here without a list kept by hand.
async function loadCaseStudies() {
  try {
    const html = await (await fetch("case-studies.html")).text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("section[data-device]").forEach((sec) => (CASES[sec.dataset.device] = sec.id));
  } catch (e) {
    /* links are extra */
  }
}
let MAKERS = new Map(); // label -> { devices: Map(key -> {manufacturer, model, entries}) }

// Grouped by the brand a device is sold under (UAT 26): Zigbee2MQTT's vendor
// where it names a real brand (the SNZB-01P reports "eWeLink" but is sold by
// SONOFF), otherwise what the device reports. The reported name stays on
// each model.
function group(index, brands = {}) {
  const out = new Map();
  index.forEach((e) => {
    const label = brandOf(`${e.manufacturer_slug}/${e.model_slug}`, e.manufacturer, brands);
    if (!out.has(label)) out.set(label, { devices: new Map() });
    const key = `${e.manufacturer_slug}/${e.model_slug}`;
    const devs = out.get(label).devices;
    if (!devs.has(key)) devs.set(key, { key, manufacturer: e.manufacturer, model: e.model, entries: [] });
    devs.get(key).entries.push(e);
  });
  return out;
}

function deviceStats(d) {
  const behaviour = DATA.behaviour[d.key];
  const answers = DATA.answers[d.key];
  const ctx = makeCtx({ manufacturer: d.manufacturer, model: d.model, entries: d.entries, answerDoc: answers, behaviour, Q: DATA.questions });
  const issues = ((DATA.known.devices[d.key] || {}).issues || []).filter((i) => i.kind !== "not_supported");
  const firmware = [...new Set(d.entries.map((e) => e.firmware).filter(Boolean))];
  return { c: evidenceCounts({ entries: d.entries, behaviour, answers }), rating: ownerRating(answers), issues, firmware, type: ctx.typeLabel };
}

// Binding tests for a maker count each test once (UAT 26): tests where one
// of its devices is the controller, plus tests where it's controlled by
// another maker's device. A test between two of its own devices isn't
// counted twice; a test with another maker counts on both makers' pages.
function makerTotals(m) {
  const t = { models: m.devices.size, scans: 0, tests: 0, reports: 0, problems: 0 };
  m.devices.forEach((d) => {
    const s = deviceStats(d);
    t.scans += s.c.scans;
    t.reports += s.c.reports;
    t.problems += s.issues.length;
  });
  t.tests = makerTestCount(new Set(m.devices.keys()), DATA.behaviour, DATA.pairs);
  return t;
}

function overviewHtml() {
  const rows = [...MAKERS.entries()]
    .map(([label, m]) => [label, makerTotals(m)])
    .sort((a, b) => b[1].models - a[1].models || a[0].localeCompare(b[0]));
  return `<div class="table-scroll"><table class="maker-table">
    <thead><tr><th>Manufacturer</th><th>Models</th><th>Scans</th><th>Binding tests</th><th>Owner reports</th><th>Problems found</th></tr></thead>
    <tbody>${rows
      .map(([label, t]) => `<tr><td><a href="?m=${encodeURIComponent(label)}">${esc(label)}</a></td><td>${t.models}</td><td>${t.scans}</td><td>${t.tests}</td><td>${t.reports}</td><td>${t.problems || "-"}</td></tr>`)
      .join("")}</tbody></table></div>`;
}

function findingLi(i) {
  return i.issue ? issueHtml(i.issue) : `<li class="issue issue-${i.cat}"><div class="issue-head"><strong>${esc(i.title)}</strong>${i.cat === "works" && i.support < 2 ? ` <span class="muted small">seen once</span>` : ""}</div><p>${esc(i.summary)}</p></li>`;
}

function findingsBlock(items, keys, cats, title, help, id) {
  const list = items.filter((i) => keys.has(i.key) && cats.includes(i.cat));
  if (!list.length) return "";
  const byDev = new Map();
  list.forEach((i) => {
    if (!byDev.has(i.key)) byDev.set(i.key, { model: i.model, manufacturer: i.manufacturer, items: [] });
    byDev.get(i.key).items.push(i);
  });
  return `<section id="${id}"><h2>${esc(title)} <span class="muted">${plural(list.length, "finding")}</span></h2>
    <p class="hint">${esc(help)}</p>
    ${[...byDev.values()]
      .map((d) => `<div class="device-card"><div class="device-card-header"><a href="${esc(deviceUrl(d.manufacturer, d.model))}">${esc(d.model)}</a></div>
        <ul class="issue-list">${d.items.map(findingLi).join("")}</ul></div>`)
      .join("")}</section>`;
}

function markdown(label, m, items) {
  const lines = [`**${label}**: community evidence from [Zigbee Capabilities](${location.href})`, ""];
  m.devices.forEach((d) => {
    const s = deviceStats(d);
    lines.push(`- ${d.model}: ${plural(s.c.scans, "scan")}, ${plural(s.c.tests, "binding test")}, ${plural(s.c.reports, "owner report")}${s.firmware.length ? `; firmware ${s.firmware.join(", ")}` : ""}`);
    items.filter((i) => i.key === d.key && i.issue && i.cat !== "design").forEach((i) => lines.push(`  - ${i.issue.title}: ${i.issue.summary}`));
  });
  return lines.join("\n");
}

function overviewQuestionsHtml(m, t, items, keys, label) {
  const mine = items.filter((i) => keys.has(i.key));
  const fw = new Set();
  m.devices.forEach((d) => d.entries.forEach((e) => e.firmware && fw.add(`${d.key}|${e.firmware}`)));
  const works = mine.filter((i) => i.cat === "works");
  const problems = mine.filter((i) => i.cat === "known" || i.cat === "emerging");
  const fwDiff = mine.filter((i) => i.cat === "firmware");
  const strong = (list) => list.filter(isFinding).length;
  const { own, cross } = makerPairs(DATA.pairs, keys);
  const groups = [...own, ...cross];
  const homesOf = (g) => Math.max(...g.modes.map((p) => p.homes || 0));
  const working = groups.filter((g) => g.kind === "good");
  const proven = working.filter((g) => homesOf(g) >= 2);
  const mixed = groups.filter((g) => g.kind === "warn");
  const recent = recentActivity({ index: DATA.index, pairs: DATA.pairs }, keys).filter((i) => i.kind === "pair" && i.group.kind === "good");
  const sts = makerStatements(keys);
  const promises = sts.flatMap((st) => st.promises || []);
  const pending = promises.filter((p) => !/^confirmed/.test(p.status));
  const verified = promises.filter((p) => p.status === "confirmed_many");
  const opps = makerOpps(keys);
  // The number, then what it counts ("34 models covered"), linked when there's something to see.
  const li = (n, text, href) => `<li><strong>${n}</strong> ${href && n ? `<a href="${href}">${text}</a>` : text}</li>`;
  const w = (n, one, many = `${one}s`) => (n === 1 ? one : many);
  const pairsNote = DATA.failed.has("pairs") ? `<li class="muted">Binding pairs couldn't be loaded.</li>` : "";
  // The best-supported problem or firmware difference, chosen by the evidence behind it.
  const featured = mine
    .filter((i) => i.issue && ["known", "emerging", "firmware"].includes(i.cat))
    .sort((a, b) => (b.support || 0) - (a.support || 0) || (b.cat === "known") - (a.cat === "known"))[0];
  let featuredHtml = "";
  if (featured) {
    const d = m.devices.get(featured.key);
    const caseLink = CASES[featured.key] ? ` · <a href="case-studies.html#${esc(CASES[featured.key])}">Case study</a>` : "";
    const ext = (featured.issue.links || []).map((l) => ` · <a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join("");
    featuredHtml = `<div class="featured">
      <div class="muted small">${isFinding(featured) ? "Best-supported finding" : "Strongest signal so far (seen once, not a conclusion)"}</div>
      <strong>${esc(d ? d.model : featured.model)}: ${esc(featured.issue.title)}</strong>
      <p>${esc(featured.summary && featured.cat === "firmware" ? featured.summary : featured.issue.summary)}</p>
      <p class="small"><a href="${esc(deviceUrl(featured.manufacturer, featured.model))}#problems">Supporting evidence</a>${caseLink}${ext}</p>
    </div>`;
  }
  return `<div class="maker-questions">
      <div class="mq"><h3>What we know about these products</h3><ul>
        ${li(t.models, w(t.models, "model") + " covered", "#models")}
        ${li(fw.size, w(fw.size, "firmware version") + " seen", "#models")}
        ${li(working.length, w(working.length, "working combination"), "#together")}
        ${li(proven.length, "confirmed in 2 or more homes", "#together")}${pairsNote}
      </ul></div>
      <div class="mq"><h3>What deserves attention</h3><ul>
        ${li(problems.length, `unexpected behaviour${problems.length ? ` (${strong(problems)} seen by 2 or more)` : ""}`, "#problems")}
        ${li(fwDiff.length, w(fwDiff.length, "firmware difference"), "#firmware")}
        ${li(mixed.length, w(mixed.length, "combination") + " with mixed results", "#together")}
        ${li(pending.length, w(pending.length, "promised change") + " awaiting verification", "#improving")}
      </ul></div>
      <div class="mq"><h3>What's going well</h3><ul>
        ${li(works.length, w(works.length, "thing") + " shown to work", "#works")}
        ${li(proven.length, w(proven.length, "combination") + " confirmed in 2 or more homes", "#together")}
        ${li(recent.length, w(recent.length, "combination") + " shown to work in the last 30 days", "#recent")}
        ${li(verified.length, w(verified.length, "improvement") + " verified by owners", "#improving")}
      </ul></div>
      <div class="mq mq-help"><h3>How we can help you</h3><ul>
        <li><a href="#get-help">Get help from the community</a></li>
        <li><a href="#assist">${opps.failed ? "Testing requests" : plural(opps.open.length, "open testing request")}</a> for these models</li>
        <li><a href="#export">Export the evidence</a> for your engineering or support team</li>
        <li><a href="#independence">Respond to a finding or announce a fix</a></li>
      </ul></div>
    </div>
    ${featuredHtml}`;
}

// ---- UAT 25: works together, help confirm, recent activity, statements ----

const short = (d) => esc(d.model);
const pairLink = (g) => `<a href="${esc(pairUrl(g.source, g.target))}">${short(g.source)} &rarr; ${short(g.target)}</a>`;
// Homes come from the same binding mode as the result (UAT 26): a group
// result in 2 homes doesn't make a direct result in 1 home "Proven".
const pairChip = (g) => {
  const workingModes = g.modes.filter((p) => (p.works || {}).yes);
  const homes = Math.max(0, ...workingModes.map((p) => p.homes || 0));
  const separate = Math.max(0, ...workingModes.map((p) => p.separate_working || 0));
  const text = g.kind === "good" ? (homes >= 2 ? "Proven" : separate >= 2 ? `Works in 1 home, ${separate} bindings` : "Works in 1 home") : KIND_TEXT[g.kind];
  return `<span class="chip ${KIND_CHIP[g.kind]}">${esc(text)}</span>`;
};
const modesText = (g) => g.modes.map((p) => (p.mode === "group" ? "group" : "direct")).join(" and ");

function pairListHtml(list, other) {
  if (!list.length) return "";
  return `<ul class="maker-pairs">${list
    .map((g) => {
      const o = other && other(g) ? ` · with ${esc(other(g))}` : "";
      return `<li>${pairLink(g)} ${pairChip(g)} <span class="muted small">${modesText(g)} binding · ${plural(g.reports, "report")}${o}</span></li>`;
    })
    .join("")}</ul>`;
}

// A grid of who controls what (UAT 26): rows are controllers, columns the
// devices they control. An empty cell means nobody has tested it, never
// that it doesn't work. Direct and group binding are shown separately.
function gridHtml(groups, keys) {
  if (!groups.length) return "";
  const rows = new Map();
  const cols = new Map();
  for (const g of groups) {
    rows.set(g.source.key, g.source);
    cols.set(g.target.key, g.target);
  }
  const ownFirst = (a, b) => (keys.has(b.key) - keys.has(a.key)) || String(a.model).localeCompare(String(b.model));
  const R = [...rows.values()].sort(ownFirst);
  const C = [...cols.values()].sort(ownFirst);
  const by = new Map(groups.map((g) => [`${g.source.key}|${g.target.key}`, g]));
  const cell = (r, c) => {
    const g = by.get(`${r.key}|${c.key}`);
    if (!g) return `<td class="grid-empty" title="Not tested yet">·</td>`;
    const marks = g.modes
      .map((p) => {
        const w = p.works || {};
        const kind = w.yes && (w.no || w.some) ? "mixed" : w.yes ? ((p.homes || 0) >= 2 ? "proven" : "good") : w.no || w.some ? "bad" : "part";
        return `<span class="gm gm-${kind}" title="${p.mode === "group" ? "Group" : "Direct"} binding: ${kind === "proven" ? "proven in 2+ homes" : kind === "good" ? "works in 1 home" : kind === "mixed" ? "mixed results" : kind === "bad" ? "didn't work" : "accepted, not tried"}">${p.mode === "group" ? "G" : "D"}</span>`;
      })
      .join("");
    return `<td><a href="${esc(pairUrl(g.source, g.target))}">${marks}</a></td>`;
  };
  return `<details class="maker-grid"><summary>Show as a grid</summary>
    <div class="table-scroll"><table class="grid-table"><thead><tr><th>Controller ↓ / controlled →</th>${C.map((c) => `<th class="${keys.has(c.key) ? "" : "other"}">${esc(c.model)}${keys.has(c.key) ? "" : `<div class="muted small">${esc(brandOf(c.key, c.manufacturer, DATA.brands))}</div>`}</th>`).join("")}</tr></thead>
    <tbody>${R.map((r) => `<tr><th class="${keys.has(r.key) ? "" : "other"}">${esc(r.model)}${keys.has(r.key) ? "" : `<div class="muted small">${esc(brandOf(r.key, r.manufacturer, DATA.brands))}</div>`}</th>${C.map((c) => cell(r, c)).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="small muted">D direct binding, G group binding. <span class="gm gm-proven">D</span> proven in 2 or more homes, <span class="gm gm-good">D</span> works in 1 home, <span class="gm gm-mixed">D</span> mixed, <span class="gm gm-bad">D</span> didn't work, <span class="gm gm-part">D</span> accepted, not tried. · means not tested, not that it doesn't work.</p>
  </details>`;
}

function worksTogetherHtml(keys) {
  if (DATA.failed.has("pairs")) return `<section id="together"><h2>Works together</h2>${unavailable("the binding pairs")}</section>`;
  const { own, cross } = makerPairs(DATA.pairs, keys);
  if (!own.length && !cross.length)
    return `<section id="together"><h2>Works together</h2><p class="muted">No binding results between these models and other devices yet. <a href="contribute.html#test">How owners share one</a>.</p></section>`;
  const otherMaker = (g) => {
    const d = keys.has(g.source.key) ? g.target : g.source;
    return brandOf(d.key, d.manufacturer, DATA.brands);
  };
  return `<section id="together"><h2>Works together <span class="muted">${plural(own.length + cross.length, "pair")}</span></h2>
    <p class="hint">Binding results from owners: one device controlling another directly, with no hub in between. "Works in 1 home" becomes "Proven" when a second home agrees.</p>
    ${own.length ? `<h3>Between this maker's own devices</h3>${pairListHtml(own)}` : ""}
    ${cross.length ? `<h3>With other makers' devices <span class="muted small">${plural(cross.length, "pair")}</span></h3>${pairListHtml(cross, otherMaker)}` : ""}
    ${gridHtml([...own, ...cross], keys)}
    <p class="small"><a href="works-together.html">All pairs, from every maker</a></p>
  </section>`;
}

function makerOpps(keys) {
  if (!OPP || OPP.failed) return { failed: true, open: [], completed: [] };
  const has = (o) => (o.devices || []).some((k) => keys.has(k));
  return { failed: false, open: OPP.opportunities.filter(has), completed: OPP.completed.filter(has) };
}
function makerStatements(keys) {
  if (!OPP || OPP.failed) return [];
  return OPP.statements.filter((st) => (st.devices || []).some((k) => keys.has(k)));
}

function assistHtml(keys, label) {
  const o = makerOpps(keys);
  if (o.failed) return `<section id="assist"><h2>Community assistance and testing</h2>${unavailable("the testing requests")}</section>`;
  const n = (f) => o.open.filter(f).length;
  const metric = (v, t) => `<div class="ev-tile"><strong>${v}</strong><span>${t}</span></div>`;
  return `<section id="assist"><h2>Community assistance and testing</h2>
    <p class="hint">Specific questions where owners of these models could add evidence. Most are found automatically from gaps in the evidence; others are requested by the maker or by owners. Progress counts homes with a result, never views or replies.</p>
    <div class="ev-tiles assist-tiles">
      ${metric(o.open.length, "open requests")}
      ${metric(n((x) => x.origin === "manufacturer_request"), "requested by the maker")}
      ${metric(n((x) => x.status === "more_needed"), "awaiting independent confirmation")}
      ${metric(n((x) => x.category === "verify"), "improvements awaiting verification")}
      ${metric(n((x) => x.status === "mixed"), "with mixed results")}
      ${metric(o.completed.length, "answered")}
    </div>
    ${o.open.length ? `<ul class="opp-list">${o.open.slice(0, 6).map(oppCardHtml).join("")}</ul>` : `<p class="muted">No open requests for these models.</p>`}
    <p class="small"><a href="help.html?m=${encodeURIComponent(label)}">All ${o.open.length} for ${esc(label)}</a>${o.completed.length ? ` · <a href="help.html?m=${encodeURIComponent(label)}&amp;show=completed">${o.completed.length} answered</a>` : ""} · <a href="${esc(feedUrl(brandSlug(label)))}">Feed (Atom)</a></p>
  </section>`;
}

const JOURNEYS = [
  ["Investigate unexpected behaviour", "More evidence about a suspected defect, a firmware difference or inconsistent results."],
  ["Understand interoperability with other devices", "Whether a model works with another maker's devices, or why some combinations differ."],
  ["Verify a firmware improvement", "Independent, real-home confirmation that a firmware change does what was intended."],
  ["Collect additional technical evidence", "Device scans, firmware observations or binding information from more homes."],
  ["Explore a potential product capability", "Whether a proposed capability meets a real need, and for which uses."],
  ["Clarify documentation", "Configurations or behaviours owners find hard to understand."],
];

function getHelpHtml(m, label) {
  const models = [...m.devices.values()].sort((a, b) => String(a.model).localeCompare(String(b.model)));
  return `<section id="get-help" class="get-help"><h2>Get help from the community</h2>
    <p>Need to understand how your products behave in real homes, investigate a reported issue or independently verify an improvement? Start from the evidence that already exists, then ask owners who have the devices for exactly what's missing.</p>
    <ol class="help-steps">
      <li><label>Which model is it about? <select id="gh-model"><option value="">Choose a model</option>${models.map((d) => `<option value="${esc(d.key)}">${esc(d.model)}</option>`).join("")}</select></label>
        <div id="gh-known" class="gh-known"></div></li>
      <li>If the answer isn't there, choose what kind of help you need:
        <ul class="journeys">${JOURNEYS.map(([t, d]) => `<li><strong>${esc(t)}.</strong> ${esc(d)}</li>`).join("")}</ul>
        <p><a class="btn" id="gh-request" href="${esc(REPO_URL)}/issues/new?template=test-request.yml&amp;maker=${encodeURIComponent(label)}" target="_blank" rel="noopener">Request community testing</a></p>
        <p class="small">It's checked automatically (the devices are in the database, there's a question and a test) and listed straight away on <a href="help.html">Help the Zigbee community</a>, with its own page and progress. If there's already a GitHub issue or forum thread, link it: it stays the place to talk.</p></li>
    </ol>
    <p class="small">Something else? <a href="${esc(REPO_URL)}/issues/new?template=manufacturer.yml&amp;maker=${encodeURIComponent(label)}" target="_blank" rel="noopener">Provide technical information, respond to a finding, clarify intended behaviour or announce an improvement</a>. No account here is needed, only a GitHub account.</p>
  </section>`;
}

function knownForHtml(key) {
  const d = [...MAKERS.values()].map((mm) => mm.devices.get(key)).find(Boolean);
  if (!d) return "";
  const s = deviceStats(d);
  const keys = new Set([key]);
  const { own, cross } = makerPairs(DATA.pairs, keys);
  const groups = [...own, ...cross];
  const o = makerOpps(keys);
  const sts = makerStatements(keys);
  const disc = DISC_DOC && !DISC_DOC.failed ? DISC_DOC.threads.filter((t) => t.devices.includes(key)).length : null;
  const row = (t, v, href) => `<li>${href ? `<a href="${href}">${t}</a>` : t}: ${v}</li>`;
  return `<p class="small"><strong>Already known about ${esc(d.model)}:</strong></p><ul class="small">
    ${row("Device scans", plural(s.c.scans, "scan"), esc(deviceUrl(d.manufacturer, d.model)))}
    ${row("Firmware seen", esc(s.firmware.join(", ") || "not recorded"))}
    ${row("Binding tests", plural(s.c.tests, "test"))}
    ${row("Combinations tested", `${groups.length}${groups.length ? ` (${groups.filter((g) => g.kind === "good").length} working)` : ""}`, groups.length ? "#together" : "")}
    ${row("Problems found", s.issues.length ? esc(s.issues.map((i) => i.title).join("; ")) : "none")}
    ${row("Owner reports", String(s.c.reports))}
    ${sts.length ? row("Your public statements", sts.map((st) => esc(st.status_text)).join("; "), "#improving") : ""}
    ${disc != null ? row("Community discussions", String(disc), `discussions.html?device=${encodeURIComponent(key)}`) : ""}
    ${o.failed ? "" : row("Open testing requests", String(o.open.length), o.open.length ? `help.html?device=${encodeURIComponent(key)}` : "")}
  </ul>`;
}

const dayText = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function recentHtml(keys) {
  const since = Date.now() - 30 * 864e5;
  const items = DATA.failed.has("pairs") && !DATA.index.length ? [] : recentActivity({ index: DATA.index, pairs: DATA.pairs }, keys);
  // Statement updates, and requests answered, from their own dates. Only
  // dated events: nothing is back-filled (UAT 26).
  for (const st of makerStatements(keys))
    for (const u of st.updates || []) if (Date.parse(u.date) >= since) items.push({ at: Date.parse(u.date), kind: "statement", st, u });
  const o = makerOpps(keys);
  for (const c of o.completed) if (Date.parse(c.completed_at) >= since) items.push({ at: Date.parse(c.completed_at), kind: "answered", o: c });
  items.sort((a, b) => b.at - a.at);
  const li = (i) => {
    const when = `<span class="muted small">${dayText(i.at)}</span> `;
    if (i.kind === "device") return `<li>${when}New model: <a href="${esc(deviceUrl(i.manufacturer, i.model))}">${esc(i.model)}</a>${i.firmware.length ? ` <span class="muted small">firmware ${esc(i.firmware.join(", "))}</span>` : ""}</li>`;
    if (i.kind === "firmware") return `<li>${when}New firmware seen: <a href="${esc(deviceUrl(i.manufacturer, i.model))}">${esc(i.model)}</a> ${esc(i.firmware)}</li>`;
    if (i.kind === "statement") return `<li>${when}Maker update: ${esc(i.u.text)} <a href="#improving">Details</a></li>`;
    if (i.kind === "answered") return `<li>${when}Answered with owners' help: <a href="opportunity.html?id=${encodeURIComponent(i.o.id)}">${esc(i.o.outcome)}</a></li>`;
    return `<li>${when}Binding result: ${pairLink(i.group)} ${pairChip(i.group)}</li>`;
  };
  if (!items.length) return `<section id="recent"><h2>Last 30 days</h2><p class="muted">Nothing new about these models in the last 30 days.</p></section>`;
  const n = (k) => items.filter((i) => i.kind === k).length;
  const counts = [n("device") ? plural(n("device"), "new model") : "", n("firmware") ? plural(n("firmware"), "new firmware version") : "", n("pair") ? plural(n("pair"), "pair", "pairs") + " with binding results" : "", n("statement") ? plural(n("statement"), "maker update") : "", n("answered") ? plural(n("answered"), "request") + " answered" : ""].filter(Boolean).join(" · ");
  const LIMIT = 8;
  return `<section id="recent"><h2>Last 30 days <span class="muted">${esc(counts)}</span></h2>
    <ul class="maker-recent">${items.slice(0, LIMIT).map(li).join("")}</ul>
    ${items.length > LIMIT ? `<details><summary class="small">Show all ${items.length}</summary><ul class="maker-recent">${items.slice(LIMIT).map(li).join("")}</ul></details>` : ""}
    <p class="hint">From the dates people shared things. "New" means new to this database, not newly released.</p>
  </section>`;
}

function statementHtml(st) {
  const devs = (st.devices || [])
    .map((k) => [...MAKERS.values()].map((m) => m.devices.get(k)).find(Boolean))
    .filter(Boolean)
    .map((d) => `<a href="${esc(deviceUrl(d.manufacturer, d.model))}">${esc(d.model)}</a>`)
    .join(", ");
  const u = (st.updates || []).slice(-1)[0];
  const fw = st.candidate_firmware && st.candidate_firmware.length ? `<p class="st-prompt"><strong>New firmware seen (${esc(st.candidate_firmware.join(", "))}).</strong> Owners on it can help check each change below.</p>` : st.unordered_firmware && st.unordered_firmware.length ? `<p class="small muted">Unrecognised firmware seen (${esc(st.unordered_firmware.join(", "))}): can't tell whether it's newer.</p>` : "";
  return `<li class="statement st-${esc(st.status)}">
    <div>${devs}</div>
    <p><span class="muted">Finding:</span> ${esc(st.finding)}</p>
    <p><span class="muted">What the maker said:</span> ${esc(st.said)} <a href="${esc(st.url)}" target="_blank" rel="noopener">${esc(st.where)} ↗</a>${st.public_link ? ` · <a href="${esc(st.public_link)}" target="_blank" rel="noopener">Announcement ↗</a>` : ""}</p>
    ${st.by ? `<p class="small muted">${st.verified === false ? `<span class="chip chip-part">Not verified</span> ` : ""}${esc(st.by)}</p>` : ""}
    ${u ? `<p><span class="muted">Latest from the maker, ${esc(new Date(u.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }))}:</span> ${esc(u.text)}${u.url ? ` <a href="${esc(u.url)}" target="_blank" rel="noopener">Source ↗</a>` : ""}</p>` : ""}
    ${fw}
    <ul class="promise-list">${(st.promises || [])
      .map((p) => `<li>${esc(p.label)} ${promiseChip(p)} <a class="small" href="opportunity.html?id=${encodeURIComponent(`verify-${st.id}-${p.id}`)}">How to check</a></li>`)
      .join("")}</ul>
  </li>`;
}

function statementsHtml(keys) {
  if (OPP && OPP.failed) return `<section id="improving"><h2>Improvements to verify</h2>${unavailable("the maker statements")}</section>`;
  const list = makerStatements(keys);
  if (!list.length) return "";
  return `<section id="improving"><h2>Improvements to verify</h2>
    <p class="hint">What the maker has said in public about a finding, linked to where they said it. Each promised change is checked on its own, only on firmware newer than when it was said: a switching test doesn't confirm Toggle or dimming. Nothing is treated as fixed until owners confirm it.</p>
    <ul class="statement-list">${list.map(statementHtml).join("")}</ul>
  </section>`;
}

let DISC_TOPIC = "";
let DISC_DOC = null;
let DISC_TOKEN = 0;
async function fillDiscussions(keys, label) {
  // A late answer for a maker the visitor has already left is ignored.
  const token = ++DISC_TOKEN;
  const doc = await fetchDiscussions();
  DISC_DOC = doc;
  const box = $("maker-disc");
  if (!box || token !== DISC_TOKEN) return;
  if (doc.failed) {
    box.innerHTML = unavailable("the discussions");
    return;
  }
  const { threads, topics } = makerDiscussions(doc, keys);
  if (!threads.length) {
    box.innerHTML = `<p class="muted">No forum or GitHub threads found about these models yet (${esc(cycleText(doc))}).</p>`;
    return;
  }
  const topicLabel = (id) => ((doc.categories || []).find((c) => c.id === id) || {}).label || id;
  const draw = () => {
    const shown = threads
      .filter((t) => !DISC_TOPIC || (t.categories || []).includes(DISC_TOPIC))
      .sort((a, b) => (a.kind || "question") === "question" ? ((b.kind || "question") === "question" ? Date.parse(b.active || 0) - Date.parse(a.active || 0) : -1) : (b.kind || "question") === "question" ? 1 : Date.parse(b.active || 0) - Date.parse(a.active || 0));
    box.innerHTML = `<div class="disc-topics">
        <button type="button" class="chip${DISC_TOPIC ? "" : " selected"}" aria-pressed="${!DISC_TOPIC}" data-topic="">All <span class="muted">${threads.length}</span></button>
        ${topics.map(([id, n]) => `<button type="button" class="chip${DISC_TOPIC === id ? " selected" : ""}" aria-pressed="${DISC_TOPIC === id}" data-topic="${esc(id)}">${esc(topicLabel(id))} <span class="muted">${n}</span></button>`).join("")}
      </div>
      <ul class="disc-list">${shown.slice(0, 8).map((t) => threadHtml(doc, t, { withDevices: true, deviceLink: (k) => {
        const m = (doc.models || {})[k];
        return m ? deviceUrl(m[0], m[1]) : `discussions.html?device=${encodeURIComponent(k)}`;
      } })).join("")}</ul>
      <p class="small">Showing ${Math.min(8, shown.length)} of ${shown.length}, questions first, then most recent. Found on public forums and GitHub; ${esc(cycleText(doc))}. <a href="discussions.html?m=${encodeURIComponent(label)}">See all ${threads.length} for ${esc(label)}</a></p>`;
    box.querySelectorAll("[data-topic]").forEach((b) =>
      b.addEventListener("click", () => {
        DISC_TOPIC = b.dataset.topic;
        draw();
      })
    );
  };
  draw();
}

// Engineering evidence export (UAT 26): the maker's evidence as JSON, for
// an engineering or support process. Nothing about individual homes.
function exportDoc(label, m) {
  const keys = new Set(m.devices.keys());
  const items = buildFindings(DATA);
  const { own, cross } = makerPairs(DATA.pairs, keys);
  const o = makerOpps(keys);
  return {
    exported_from: location.href,
    exported_at: new Date().toISOString(),
    manufacturer: label,
    definitions: {
      binding_tests: "Each control test counted once: where one of these models controls a device, plus where one is controlled by another maker's device. Technical bindings (Identify and similar) are listed separately and not counted.",
      homes: "Installations with a result. Older reports have no installation ID, so homes can be fewer than reports. A maker's own lab tests never count as homes.",
      proven: "Worked in 2 or more homes.",
    },
    limitations: "Coverage is limited to devices owners have scanned and shared. An empty result means no evidence yet, not that something doesn't work.",
    totals: makerTotals(m),
    models: [...m.devices.values()].map((d) => {
      const st = deviceStats(d);
      return {
        key: d.key,
        model: d.model,
        reported_manufacturer: d.manufacturer,
        firmware_seen: st.firmware,
        scans: st.c.scans,
        binding_tests: st.c.tests,
        owner_reports: st.c.reports,
        problems: items.filter((i) => i.key === d.key && i.issue && ["known", "emerging", "firmware"].includes(i.cat)).map((i) => ({ title: i.issue.title, summary: i.issue.summary, category: i.cat, supported_by: i.support || null })),
        page: new URL(deviceUrl(d.manufacturer, d.model), location.href).href,
      };
    }),
    pairs: [...own, ...cross].flatMap((g) =>
      g.modes.map((p) => ({ controller: p.source.key, controlled: p.target.key, mode: p.mode, clusters: p.clusters || [], reports: p.reports || 0, homes: p.homes || 0, maker_tested: p.maker_tested || 0, works: p.works || null, accepted: p.accepted || 0, refused: p.refused || 0, systems: p.systems || {}, page: new URL(pairUrl(g.source, g.target), location.href).href }))
    ),
    technical_bindings: {
      about: "Bindings for Identify and similar technical clusters: accepted, but with no control function, so not counted as working.",
      pairs: DATA.technicalPairs
        .filter((p) => keys.has(p.source.key) || keys.has(p.target.key))
        .map((p) => ({ source: p.source.key, target: p.target.key, mode: p.mode, clusters: p.clusters, accepted: p.accepted, refused: p.refused, reports: p.reports, homes: p.homes })),
    },
    statements: makerStatements(keys).map((st) => ({ id: st.id, finding: st.finding, said: st.said, source: st.url, updates: st.updates || [], candidate_firmware: st.candidate_firmware, promises: (st.promises || []).map((p) => ({ id: p.id, label: p.label, status: p.status_text })) })),
    testing_requests: o.failed ? "unavailable" : o.open.map((x) => ({ id: x.id, question: x.question, status: x.status_text, progress: x.progress, page: new URL(`opportunity.html?id=${encodeURIComponent(x.id)}`, location.href).href })),
    answered_requests: o.failed ? "unavailable" : o.completed.map((x) => ({ id: x.id, question: x.question, outcome: x.outcome, completed_at: x.completed_at })),
    discussions: DISC_DOC && !DISC_DOC.failed ? DISC_DOC.threads.filter((t) => t.devices.some((k) => keys.has(k))).map((t) => ({ title: t.title, url: t.url, where: t.where, status: t.status, active: t.active })) : "unavailable",
  };
}

function exportHtml(label) {
  return `<section id="export"><h2>Export the evidence</h2>
    <p class="hint">Take these results into your own engineering or support process. Nothing here identifies individual homes.</p>
    <p><button type="button" class="btn btn-small" id="copy-maker">Copy a summary (Markdown)</button>
      <button type="button" class="btn btn-small" id="dl-maker">Download all evidence (JSON)</button>
      <a class="btn btn-small" href="${esc(feedUrl(brandSlug(label)))}">Updates feed (Atom)</a></p>
  </section>`;
}

function discussionsHtml() {
  return `<section id="discussions"><h2>Community discussions</h2>
    <p class="hint">What owners ask and report about these models on the Home Assistant forum and GitHub, filtered by topic. Questions and problems first; support requests and changes in ZHA and Zigbee2MQTT are included and labelled. Links open the original thread; nothing is hosted here.</p>
    <div id="maker-disc"><p class="muted">Loading&hellip;</p></div>
  </section>`;
}

export function independenceHtml() {
  return `<section id="independence" class="maker-policy"><h2>How this page works for manufacturers</h2>
    <ul>
      <li><strong>Free, and the same for everyone.</strong> There is nothing to buy, no paid listing and no ranking of makers.</li>
      <li><strong>Evidence can't be bought or removed.</strong> Everything here is worked out from what owners share. A maker can't pay for, edit, classify or take down a result, and results that didn't work stay visible.</li>
      <li><strong>Makers can take part.</strong> Ask for community testing, respond to a finding or announce an improvement, using a GitHub issue. It's shown straight away, with no account here and no approval step.</li>
      <li><strong>Lab tests can be labelled.</strong> A maker's own tests are welcome. Where they're known to come from the maker's lab, they're shown as manufacturer tested and never count as independent homes.</li>
      <li><strong>Statements are attributed and linked.</strong> What a maker says is shown with a link to where they said it and the GitHub account that posted it. Statements posted through the form are marked "not verified": nobody checks who works where, so the evidence, not the claim, is what counts.</li>
      <li><strong>Acknowledging isn't fixing.</strong> Each promised change is checked on its own, on newer firmware, and stays open until owners confirm it.</li>
      <li><strong>No access to owners.</strong> Makers never see who owns what. ZHA Bindings Manager matches testing requests against an owner's devices on their own system, and taking part is always optional.</li>
      <li><strong>Not certification.</strong> Proven means it worked in 2 or more homes, not that it's guaranteed to work in every one.</li>
    </ul>
    <p class="small"><a href="${esc(REPO_URL)}/issues/new?template=manufacturer.yml" target="_blank" rel="noopener">Take part as a manufacturer</a> · <a href="${esc(REPO_URL)}/issues/new?template=test-request.yml" target="_blank" rel="noopener">Request community testing</a> · <a href="${esc(REPO_URL)}/issues/new?template=improvement-idea.yml" target="_blank" rel="noopener">Suggest a product improvement</a></p>
  </section>`;
}

function makerHtml(label) {
  const m = MAKERS.get(label);
  if (!m) return `<p>No devices from "${esc(label)}" in the database yet. <a href="manufacturers.html">See all manufacturers</a>.</p>`;
  const t = makerTotals(m);
  const keys = new Set(m.devices.keys());
  const items = buildFindings(DATA);
  const models = [...m.devices.values()].map((d) => [d, deviceStats(d)]).sort((a, b) => b[1].c.scans - a[1].c.scans || String(a[0].model).localeCompare(String(b[0].model)));
  const tuyaNote = label === TUYA_LABEL ? `<p class="hint">Tuya modules are sold under many brand names. Those Zigbee2MQTT knows the brand of are under that brand; the rest are grouped here by their Tuya code.</p>` : "";
  const reported = [...new Set([...m.devices.values()].map((d) => d.manufacturer))].filter((r) => r !== label && label !== TUYA_LABEL);
  const reportedNote = reported.length ? `<p class="hint">Includes models that report themselves over Zigbee as ${esc(reported.join(", "))}, grouped under ${esc(label)} by Zigbee2MQTT's device definitions.</p>` : "";
  return `<h2 class="maker-name">${esc(label)}</h2>
    ${tuyaNote}${reportedNote}
    <p class="maker-summary">${plural(t.models, "model")} · ${plural(t.scans, "scan")} · <span title="Each test counted once">${plural(t.tests, "binding test")}</span> · ${plural(t.reports, "owner report")} · ${t.problems ? plural(t.problems, "problem") + " found" : "no problems found yet"}</p>
    ${overviewQuestionsHtml(m, t, items, keys, label)}
    <p><a class="btn" href="#get-help">Get help from the community</a> <a class="btn btn-small" href="insights.html">All real-world insights</a></p>
    <nav class="sec-nav" id="sec-nav" aria-label="On this page"></nav>
    <section id="models"><h2>Models</h2>
      <div class="table-scroll"><table class="maker-table">
        <thead><tr><th>Model</th><th>What it is</th><th>Firmware seen</th><th>Evidence</th><th>Owner rating</th><th>Problems</th></tr></thead>
        <tbody>${models
          .map(([d, st]) => `<tr>
            <td><a href="${esc(deviceUrl(d.manufacturer, d.model))}">${esc(d.model)}</a>${label === TUYA_LABEL ? `<div class="muted small">${esc(d.manufacturer)}</div>` : d.manufacturer !== label ? `<div class="muted small" title="The manufacturer name the device reports over Zigbee">reports as ${esc(d.manufacturer)}</div>` : ""}</td>
            <td>${esc(st.type || "-")}</td>
            <td>${esc(st.firmware.join(", ") || "not recorded")}</td>
            <td>${[plural(st.c.scans, "scan"), st.c.tests ? plural(st.c.tests, "binding test") : "", st.c.reports ? plural(st.c.reports, "owner report") : ""].filter(Boolean).join(" · ")}</td>
            <td>${ownerRatingHtml(st.rating) || `<span class="muted">-</span>`}</td>
            <td>${st.issues.length ? `<a href="${esc(deviceUrl(d.manufacturer, d.model))}#problems">${esc(st.issues.map((i) => i.title).slice(0, 2).join("; "))}${st.issues.length > 2 ? ` and ${st.issues.length - 2} more` : ""}</a>` : DATA.failed.has("known") ? `<span class="muted">couldn't load</span>` : `<span class="muted">none found</span>`}</td>
          </tr>`)
          .join("")}</tbody></table></div>
    </section>
    ${DATA.failed.has("known") ? `<section id="problems"><h2>Problems</h2>${unavailable("the known problems")}</section>` : findingsBlock(items, keys, ["known", "emerging"], "Problems", "What people found when they used these devices. Seen by 2 or more is a known issue; seen once is a signal worth checking, not a conclusion.", "problems") || `<section id="problems"><h2>Problems</h2><p class="muted">Nobody has reported a problem with these models yet.</p></section>`}
    ${statementsHtml(keys)}
    ${worksTogetherHtml(keys)}
    ${assistHtml(keys, label)}
    ${getHelpHtml(m, label)}
    ${recentHtml(keys)}
    ${discussionsHtml()}
    ${findingsBlock(items, keys, ["firmware"], "Firmware differences", "Results that differ between firmware versions.", "firmware")}
    ${findingsBlock(items, keys, ["works"], "What works", "Things owners and binding tests found working.", "works") || `<section id="works"><h2>What works</h2><p class="muted">No binding tests or owner reports yet.</p></section>`}
    ${findingsBlock(items, keys, ["design"], "Design limits", "Things a model doesn't declare it can do, so probably not a fault.", "design")}
    ${findingsBlock(items, keys, ["gaps"], "Not tested yet", "Models that declare they can control lights, but nobody has tested binding them.", "untested")}
    ${exportHtml(label)}
    ${independenceHtml()}`;
}

// The page menu lists the sections actually shown (UAT 26).
const NAV_TEXT = { models: "Models", problems: "Problems", improving: "Improvements to verify", together: "Works together", assist: "Testing requests", "get-help": "Get help", recent: "Last 30 days", discussions: "Discussions", firmware: "Firmware", works: "What works", design: "Design limits", untested: "Not tested yet", export: "Export", independence: "How this works" };
function fillNav() {
  const nav = $("sec-nav");
  if (!nav) return;
  nav.innerHTML = [...$("maker-body").querySelectorAll(":scope > section[id]")]
    .filter((sec) => NAV_TEXT[sec.id])
    .map((sec) => `<a href="#${sec.id}">${NAV_TEXT[sec.id]}</a>`)
    .join("");
}

/** An old address (?m=eWeLink, ?m=IKEA of Sweden) finds the brand its devices are now under. */
function resolveLabel(label) {
  if (!label || MAKERS.has(label)) return label;
  const lower = label.toLowerCase();
  for (const [brand, m] of MAKERS) if (brand.toLowerCase() === lower) return brand;
  const hits = [...MAKERS].filter(([, m]) => [...m.devices.values()].some((d) => String(d.manufacturer).toLowerCase() === lower));
  return hits.length === 1 ? hits[0][0] : label;
}

let LAST_LABEL = null;
function render() {
  const asked = new URLSearchParams(location.search).get("m");
  const label = resolveLabel(asked);
  if (label !== asked && MAKERS.has(label)) history.replaceState(null, "", `?m=${encodeURIComponent(label)}${location.hash}`);
  if (label !== LAST_LABEL) DISC_TOPIC = ""; // a topic chosen for one maker doesn't carry over
  LAST_LABEL = label;
  DISC_TOKEN++; // drop any discussions still loading for the previous maker
  const sel = $("m-select");
  sel.value = label && MAKERS.has(label) ? label : "";
  $("maker-body").innerHTML = label ? makerHtml(label) : `<h2>All manufacturers</h2>${overviewHtml()}${independenceHtml()}`;
  if (label && MAKERS.has(label)) {
    fillNav();
    const keys = new Set(MAKERS.get(label).devices.keys());
    fillDiscussions(keys, label);
    const pick = $("gh-model");
    if (pick)
      pick.addEventListener("change", () => {
        $("gh-known").innerHTML = pick.value ? knownForHtml(pick.value) : "";
        const req = $("gh-request");
        const u = new URL(req.href);
        if (pick.value) u.searchParams.set("devices", pick.value);
        else u.searchParams.delete("devices");
        req.href = u.href;
      });
    const dl = $("dl-maker");
    if (dl)
      dl.addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(exportDoc(label, MAKERS.get(label)), null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${brandSlug(label)}-zigbee-evidence.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
  }
  document.title = label ? `${label} - For manufacturers - Zigbee Capabilities` : "For manufacturers - Zigbee Capabilities";
  const copy = $("copy-maker");
  if (copy)
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(markdown(label, MAKERS.get(label), buildFindings(DATA)));
        copy.textContent = "Copied";
      } catch (e) {
        copy.textContent = "Couldn't copy";
      }
    });
  if (location.hash) {
    const el = document.getElementById(location.hash.slice(1));
    if (el) el.scrollIntoView();
  }
}

let OPP = null;
async function init() {
  const failed = new Set();
  const soft = (p, name, fallback) => p.then((v) => (v == null ? (failed.add(name), fallback) : v)).catch(() => (failed.add(name), fallback));
  try {
    const [index, behaviour, answers, known, questions, pairs, names, opp] = await Promise.all([
      fetchCapabilityIndex(),
      soft(fetchBehaviour(), "behaviour", {}),
      soft(fetchAnswersDoc(), "answers", {}),
      soft(fetchKnownIssues(), "known", { devices: {} }),
      fetchQuestions().catch(() => null),
      soft(getJson("pairs.json"), "pairs", { pairs: [] }),
      soft(getJson("device-names.json"), "names", {}),
      fetchOpportunities(),
    ]);
    OPP = opp;
    DATA = { index, behaviour, answers, known, questions, pairs: pairs.pairs || [], technicalPairs: pairs.technical_pairs || [], brands: names.brands || {}, failed };
  } catch (e) {
    $("maker-body").textContent = `Couldn't load the database (${e.message || e}). Try reloading.`;
    return;
  }
  MAKERS = group(DATA.index, DATA.brands);
  await loadCaseStudies();
  $("m-select").insertAdjacentHTML(
    "beforeend",
    [...MAKERS.keys()].sort((a, b) => a.localeCompare(b)).map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("")
  );
  $("m-select").addEventListener("change", (e) => {
    const v = e.target.value;
    history.pushState(null, "", v ? `?m=${encodeURIComponent(v)}` : location.pathname);
    render();
  });
  window.addEventListener("popstate", render);
  render();
}

init();
