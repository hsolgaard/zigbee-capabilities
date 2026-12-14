// For manufacturers: one manufacturer's models, the evidence for each, the
// problems people found and what works. Worked out from the data files;
// nothing is curated by hand.
import { fetchCapabilityIndex } from "./capexplorer.js?v=uat25";
import { fetchQuestions, fetchAnswersDoc } from "./device-answers.js?v=uat25";
import { fetchBehaviour, fetchKnownIssues, issueHtml } from "./issues-data.js?v=uat25";
import { escapeHtml as esc, deviceUrl, evidenceCounts, ownerRating, ownerRatingHtml } from "./evidence.js?v=uat25";
import { makeCtx } from "./capabilities.js?v=uat25";
import { buildFindings, isFinding } from "./findings.js?v=uat25";
import { makerPairs, helpConfirm, recentActivity, statementsFor, STATEMENT_TEXT, latestUpdateHtml, makerDiscussions, KIND_TEXT } from "./maker-extras.js?v=uat25";
import { KIND_CHIP, pairUrl } from "./works-together-data.js?v=uat25";
import { fileVersionInt, formatName } from "./firmware-updates.js?v=uat25";
import { fetchDiscussions, threadHtml, cycleText } from "./discussions-data.js?v=uat25";
import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=uat25";

const $ = (id) => document.getElementById(id);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const TUYA = /^_T[A-Z0-9]+_/i;
const TUYA_LABEL = "Generic Tuya";
const makerOf = (m) => (TUYA.test(String(m || "")) ? TUYA_LABEL : m || "Unknown");

let DATA = null;
const RAW = `https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/`;
const getJson = (name) =>
  fetch(RAW + name, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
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

function group(index) {
  const out = new Map();
  index.forEach((e) => {
    const label = makerOf(e.manufacturer);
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

function makerTotals(m) {
  const t = { models: m.devices.size, scans: 0, tests: 0, reports: 0, problems: 0 };
  m.devices.forEach((d) => {
    const s = deviceStats(d);
    t.scans += s.c.scans;
    t.tests += s.c.tests;
    t.reports += s.c.reports;
    t.problems += s.issues.length;
  });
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

function summaryTilesHtml(m, t, items, keys) {
  const mine = items.filter((i) => keys.has(i.key));
  const fw = new Set();
  m.devices.forEach((d) => d.entries.forEach((e) => e.firmware && fw.add(`${d.key}|${e.firmware}`)));
  const works = mine.filter((i) => i.cat === "works");
  const problems = mine.filter((i) => i.cat === "known" || i.cat === "emerging");
  const fwDiff = mine.filter((i) => i.cat === "firmware");
  const gaps = mine.filter((i) => i.cat === "gaps");
  const strong = (list) => list.filter(isFinding).length;
  const tile = (href, n, title, sub) => {
    const inner = `<strong>${n}</strong><span><b>${title}</b><br>${sub}</span>`;
    return n ? `<a class="ev-tile" href="${href}">${inner}</a>` : `<div class="ev-tile">${inner}</div>`;
  };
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
  return `<div class="ev-tiles maker-tiles">
      ${tile("#models", t.models, "Models covered", `${plural(t.scans, "scan")}, ${plural(fw.size, "firmware version")} recorded`)}
      ${tile("#works", works.length, "Shown to work", `${strong(works)} backed by 2 or more tests or owners`)}
      ${tile("#problems", problems.length, "Unexpected behaviour", `${strong(problems)} seen by 2 or more, ${problems.length - strong(problems)} seen once`)}
      ${tile("#firmware", fwDiff.length, "Firmware differences", "with results on both sides")}
    </div>
    ${featuredHtml}
    ${gaps.length ? `<p class="hint">${plural(gaps.length, "model")} declare they can control lights but haven't been binding-tested yet. <a href="#untested">See which</a>, and point owners to <a href="contribute.html#test">how to share a test</a>.</p>` : ""}`;
}

// ---- UAT 25: works together, help confirm, recent activity, statements ----

const short = (d) => esc(d.model);
const pairLink = (g) => `<a href="${esc(pairUrl(g.source, g.target))}">${short(g.source)} &rarr; ${short(g.target)}</a>`;
const pairChip = (g) => {
  const homes = Math.max(...g.modes.map((p) => p.homes || 0));
  const text = g.kind === "good" ? (homes >= 2 ? "Proven" : "Works in 1 home") : KIND_TEXT[g.kind];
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

function worksTogetherHtml(keys) {
  const { own, cross } = makerPairs(DATA.pairs, keys);
  if (!own.length && !cross.length)
    return `<section id="together"><h2>Works together</h2><p class="muted">No binding results between these models and other devices yet. <a href="contribute.html#test">How owners share one</a>.</p></section>`;
  const otherMaker = (g) => (keys.has(g.source.key) ? g.target.manufacturer : g.source.manufacturer);
  return `<section id="together"><h2>Works together <span class="muted">${plural(own.length + cross.length, "pair")}</span></h2>
    <p class="hint">Binding results from owners: one device controlling another directly, with no hub in between. "Works in 1 home" becomes "Proven" when a second home agrees.</p>
    ${own.length ? `<h3>Between this maker's own devices</h3>${pairListHtml(own)}` : ""}
    ${cross.length ? `<h3>With other makers' devices <span class="muted small">${plural(cross.length, "pair")}</span></h3>${pairListHtml(cross, otherMaker)}` : ""}
    <p class="small"><a href="works-together.html">All pairs, from every maker</a></p>
  </section>`;
}

function helpConfirmHtml(keys) {
  const items = helpConfirm(DATA.pairs, keys, { behaviour: DATA.behaviour, index: DATA.index, readFw: DATA.readFw });
  if (!items.length) return "";
  const of = (k) => items.filter((i) => i.kind === k);
  const group = (list, title, help, li) =>
    list.length ? `<h3>${esc(title)} <span class="muted small">${list.length}</span></h3><p class="hint">${help}</p><ul class="maker-confirm">${list.map(li).join("")}</ul>` : "";
  return `<section id="confirm"><h2>Help confirm <span class="muted">${plural(items.length, "open question")}</span></h2>
    <p class="hint">Places where one more home would make the evidence stronger. These are invitations, not problems. Anyone with the devices can help, including the maker's own test team, in the same way as any owner.</p>
    ${group(of("pair"), "Works, in one home so far", "Own both? Test it and share the result, and it becomes Proven.", (i) => `<li>${pairLink(i.group)}</li>`)}
    ${group(of("untried"), "Accepted, not tried yet", "The binding was accepted, but nobody has said yet whether presses arrive.", (i) => `<li>${pairLink(i.group)}</li>`)}
    ${group(of("firmware"), "Firmware not binding-tested yet", "Owners have these versions, but binding was only tested on others.", (i) => `<li><a href="${esc(deviceUrl(i.manufacturer, i.model))}">${esc(i.model)}</a>: not yet on ${esc(i.firmware.join(", "))} <span class="muted small">(tested on ${esc(i.tested.join(", "))})</span></li>`)}
    <p class="small"><a href="contribute.html#test">How to share a binding test</a></p>
  </section>`;
}

const dayText = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function recentHtml(keys) {
  const items = recentActivity({ index: DATA.index, pairs: DATA.pairs }, keys);
  const li = (i) => {
    const when = `<span class="muted small">${dayText(i.at)}</span> `;
    if (i.kind === "device") return `<li>${when}New model: <a href="${esc(deviceUrl(i.manufacturer, i.model))}">${esc(i.model)}</a>${i.firmware.length ? ` <span class="muted small">firmware ${esc(i.firmware.join(", "))}</span>` : ""}</li>`;
    if (i.kind === "firmware") return `<li>${when}New firmware seen: <a href="${esc(deviceUrl(i.manufacturer, i.model))}">${esc(i.model)}</a> ${esc(i.firmware)}</li>`;
    return `<li>${when}Binding result: ${pairLink(i.group)} ${pairChip(i.group)}</li>`;
  };
  if (!items.length) return `<section id="recent"><h2>Last 30 days</h2><p class="muted">Nothing new about these models in the last 30 days.</p></section>`;
  const n = (k) => items.filter((i) => i.kind === k).length;
  const counts = [n("device") ? plural(n("device"), "new model") : "", n("firmware") ? plural(n("firmware"), "new firmware version") : "", n("pair") ? plural(n("pair"), "pair", "pairs") + " with binding results" : ""].filter(Boolean).join(" · ");
  const LIMIT = 8;
  return `<section id="recent"><h2>Last 30 days <span class="muted">${esc(counts)}</span></h2>
    <ul class="maker-recent">${items.slice(0, LIMIT).map(li).join("")}</ul>
    ${items.length > LIMIT ? `<details><summary class="small">Show all ${items.length}</summary><ul class="maker-recent">${items.slice(LIMIT).map(li).join("")}</ul></details>` : ""}
    <p class="hint">From the dates people shared things. "New" means new to this database, not newly released.</p>
  </section>`;
}

function statementLi(st, { withDevice = true } = {}) {
  const devs = withDevice
    ? (st.devices || [])
        .map((k) => [...MAKERS.values()].map((m) => m.devices.get(k)).find(Boolean))
        .filter(Boolean)
        .map((d) => `<a href="${esc(deviceUrl(d.manufacturer, d.model))}">${esc(d.model)}</a>`)
        .join(", ")
    : "";
  const prompt =
    st.status === "new"
      ? `<p class="st-prompt"><strong>New firmware seen (${esc(st.firmware.join(", "))}).</strong> ${esc(st.verify)} <a href="contribute.html#experience">Help check it</a>.</p>`
      : st.status === "confirmed"
        ? `<p class="st-prompt">Owners on firmware ${esc(st.firmware.join(", "))} report the change.</p>`
        : "";
  return `<li class="statement st-${esc(st.status)}">
    <div>${devs ? `${devs}: ` : ""}<span class="chip ${st.status === "confirmed" ? "chip-good" : st.status === "new" ? "chip-warn" : "chip-part"}">${esc(STATEMENT_TEXT[st.status])}</span></div>
    <p><span class="muted">Finding:</span> ${esc(st.finding)}</p>
    <p><span class="muted">What the maker said:</span> ${esc(st.said)} <a href="${esc(st.url)}" target="_blank" rel="noopener">${esc(st.where)} ↗</a></p>
            ${latestUpdateHtml(st, esc)}
    ${prompt}
  </li>`;
}

function statementsHtml(keys) {
  const list = statementsFor(DATA.statements, keys, DATA);
  if (!list.length) return "";
  return `<section id="improving"><h2>Improvements to verify</h2>
    <p class="hint">What the maker has said in public about a finding, linked to where they said it. A statement isn't treated as a fix: the finding stays until owners on new firmware confirm the change.</p>
    <ul class="statement-list">${list.map((st) => statementLi(st)).join("")}</ul>
  </section>`;
}

let DISC_TOPIC = "";
async function fillDiscussions(keys) {
  const box = $("maker-disc");
  if (!box) return;
  const doc = await fetchDiscussions();
  if (doc.failed) {
    box.innerHTML = `<p class="muted">Couldn't load the discussions. Try reloading.</p>`;
    return;
  }
  const { threads, topics } = makerDiscussions(doc, keys);
  if (!threads.length) {
    box.innerHTML = `<p class="muted">No forum or GitHub threads found about these models yet (${esc(cycleText(doc))}).</p>`;
    return;
  }
  const label = (id) => ((doc.categories || []).find((c) => c.id === id) || {}).label || id;
  const draw = () => {
    const shown = threads
      .filter((t) => !DISC_TOPIC || (t.categories || []).includes(DISC_TOPIC))
      .sort((a, b) => (a.kind || "question") === "question" ? ((b.kind || "question") === "question" ? Date.parse(b.active || 0) - Date.parse(a.active || 0) : -1) : (b.kind || "question") === "question" ? 1 : Date.parse(b.active || 0) - Date.parse(a.active || 0));
    box.innerHTML = `<div class="disc-topics">
        <button type="button" class="chip${DISC_TOPIC ? "" : " selected"}" aria-pressed="${!DISC_TOPIC}" data-topic="">All <span class="muted">${threads.length}</span></button>
        ${topics.map(([id, n]) => `<button type="button" class="chip${DISC_TOPIC === id ? " selected" : ""}" aria-pressed="${DISC_TOPIC === id}" data-topic="${esc(id)}">${esc(label(id))} <span class="muted">${n}</span></button>`).join("")}
      </div>
      <ul class="disc-list">${shown.slice(0, 8).map((t) => threadHtml(doc, t, { withDevices: true, deviceLink: (k) => {
        const m = (doc.models || {})[k];
        return m ? deviceUrl(m[0], m[1]) : `discussions.html?device=${encodeURIComponent(k)}`;
      } })).join("")}</ul>
      <p class="small">Showing ${Math.min(8, shown.length)} of ${shown.length}, questions first, then most recent. Found on public forums and GitHub; ${esc(cycleText(doc))}. <a href="discussions.html">Find discussions about any device</a></p>`;
    box.querySelectorAll("[data-topic]").forEach((b) =>
      b.addEventListener("click", () => {
        DISC_TOPIC = b.dataset.topic;
        draw();
      })
    );
  };
  draw();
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
      <li><strong>Free, and the same for everyone.</strong> There is nothing to buy, and no maker gets a different page.</li>
      <li><strong>Evidence can't be bought or removed.</strong> Everything here is worked out from what owners share. A maker can't pay for, edit or take down a result.</li>
      <li><strong>Makers can take part like anyone else.</strong> A maker's own tests count in the same way as any owner's, and the help-confirm lists are open to them too.</li>
      <li><strong>Statements are attributed and linked.</strong> What a maker says in public about a finding is shown with a link to where they said it.</li>
      <li><strong>Acknowledging isn't fixing.</strong> A finding stays until owners on new firmware confirm the change.</li>
    </ul>
    <p class="small">Something wrong about your device? <a href="https://github.com/${esc(CAPABILITY_DB_REPO)}/issues/new" target="_blank" rel="noopener">Open an issue</a> with the evidence, or share a test from your own devices.</p>
  </section>`;
}

function makerHtml(label) {
  const m = MAKERS.get(label);
  if (!m) return `<p>No devices from "${esc(label)}" in the database yet. <a href="manufacturers.html">See all manufacturers</a>.</p>`;
  const t = makerTotals(m);
  const keys = new Set(m.devices.keys());
  const items = buildFindings(DATA);
  const models = [...m.devices.values()].map((d) => [d, deviceStats(d)]).sort((a, b) => b[1].c.scans - a[1].c.scans || String(a[0].model).localeCompare(String(b[0].model)));
  const tuyaNote = label === TUYA_LABEL ? `<p class="hint">Tuya modules are sold under many brand names. They are grouped here by their Tuya code, which is what Zigbee sees.</p>` : "";
  return `<h2 class="maker-name">${esc(label)}</h2>
    ${tuyaNote}
    <p class="maker-summary">${plural(t.models, "model")} · ${plural(t.scans, "scan")} · ${plural(t.tests, "binding test")} · ${plural(t.reports, "owner report")} · ${t.problems ? plural(t.problems, "problem") + " found" : "no problems found yet"}</p>
    ${summaryTilesHtml(m, t, items, keys)}
    <p><button type="button" class="btn btn-small" id="copy-maker">Copy a summary for a bug report</button> <a class="btn btn-small" href="insights.html">All real-world insights</a></p>
    <nav class="sec-nav" aria-label="On this page"><a href="#models">Models</a><a href="#problems">Problems</a>${statementsFor(DATA.statements, keys, DATA).length ? `<a href="#improving">Improvements to verify</a>` : ""}<a href="#together">Works together</a><a href="#confirm">Help confirm</a><a href="#recent">Last 30 days</a><a href="#discussions">Discussions</a><a href="#works">What works</a><a href="#firmware">Firmware</a><a href="#untested">Not tested yet</a><a href="#independence">How this works</a></nav>
    <section id="models"><h2>Models</h2>
      <div class="table-scroll"><table class="maker-table">
        <thead><tr><th>Model</th><th>What it is</th><th>Firmware seen</th><th>Evidence</th><th>Owner rating</th><th>Problems</th></tr></thead>
        <tbody>${models
          .map(([d, s]) => `<tr>
            <td><a href="${esc(deviceUrl(d.manufacturer, d.model))}">${esc(d.model)}</a>${label === TUYA_LABEL ? `<div class="muted small">${esc(d.manufacturer)}</div>` : ""}</td>
            <td>${esc(s.type || "-")}</td>
            <td>${esc(s.firmware.join(", ") || "not recorded")}</td>
            <td>${[plural(s.c.scans, "scan"), s.c.tests ? plural(s.c.tests, "binding test") : "", s.c.reports ? plural(s.c.reports, "owner report") : ""].filter(Boolean).join(" · ")}</td>
            <td>${ownerRatingHtml(s.rating) || `<span class="muted">-</span>`}</td>
            <td>${s.issues.length ? `<a href="${esc(deviceUrl(d.manufacturer, d.model))}#problems">${esc(s.issues.map((i) => i.title).slice(0, 2).join("; "))}${s.issues.length > 2 ? ` and ${s.issues.length - 2} more` : ""}</a>` : `<span class="muted">none found</span>`}</td>
          </tr>`)
          .join("")}</tbody></table></div>
    </section>
    ${findingsBlock(items, keys, ["known", "emerging"], "Problems", "What people found when they used these devices. Seen by 2 or more is a known issue; seen once is a signal worth checking, not a conclusion.", "problems") || `<section id="problems"><h2>Problems</h2><p class="muted">Nobody has reported a problem with these models yet.</p></section>`}
    ${statementsHtml(keys)}
    ${worksTogetherHtml(keys)}
    ${helpConfirmHtml(keys)}
    ${recentHtml(keys)}
    ${discussionsHtml()}
    ${findingsBlock(items, keys, ["firmware"], "Firmware differences", "Results that differ between firmware versions.", "firmware")}
    ${findingsBlock(items, keys, ["works"], "What works", "Things owners and binding tests found working.", "works") || `<section id="works"><h2>What works</h2><p class="muted">No binding tests or owner reports yet.</p></section>`}
    ${findingsBlock(items, keys, ["design"], "Design limits", "Things a model doesn't declare it can do, so probably not a fault.", "design")}
    ${findingsBlock(items, keys, ["gaps"], "Not tested yet", "Models that declare they can control lights, but nobody has tested binding them.", "untested") || `<section id="untested"></section>`}
    ${independenceHtml()}`;
}

function render() {
  const label = new URLSearchParams(location.search).get("m");
  const sel = $("m-select");
  sel.value = label && MAKERS.has(label) ? label : "";
  $("maker-body").innerHTML = label ? makerHtml(label) : `<h2>All manufacturers</h2>${overviewHtml()}${independenceHtml()}`;
  if (label && MAKERS.has(label)) fillDiscussions(new Set(MAKERS.get(label).devices.keys()));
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
}

async function init() {
  try {
    const [index, behaviour, answers, known, questions] = await Promise.all([
      fetchCapabilityIndex(),
      fetchBehaviour().catch(() => ({})),
      fetchAnswersDoc().catch(() => ({})),
      fetchKnownIssues().catch(() => ({ devices: {} })),
      fetchQuestions().catch(() => null),
    ]);
    const [pairs, statements, formats] = await Promise.all([getJson("pairs.json"), getJson("maker-statements.json"), getJson("firmware-formats.json")]);
    // A version known only by number (0x00001006) is read by the maker's
    // numbering (1.0.6) where data/firmware-formats.json knows it.
    const readFw = (maker, f) => (/^0x/i.test(String(f || "")) && formatName(formats, maker, fileVersionInt(f))) || f;
    DATA = { index, behaviour: behaviour || {}, answers: answers || {}, known: known || { devices: {} }, questions, pairs: (pairs && pairs.pairs) || [], statements: statements || { statements: [] }, readFw };
  } catch (e) {
    $("maker-body").textContent = `Couldn't load the database (${e.message || e}). Try reloading.`;
    return;
  }
  MAKERS = group(DATA.index);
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
