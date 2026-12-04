// For manufacturers: one manufacturer's models, the evidence for each, the
// problems people found and what works. Worked out from the data files;
// nothing is curated by hand.
import { fetchCapabilityIndex } from "./capexplorer.js";
import { fetchQuestions, fetchAnswersDoc } from "./device-answers.js";
import { fetchBehaviour, fetchKnownIssues, issueHtml } from "./issues-data.js";
import { escapeHtml as esc, deviceUrl, evidenceCounts, ownerRating, ownerRatingHtml } from "./evidence.js";
import { makeCtx } from "./capabilities.js";
import { buildFindings } from "./findings.js";

const $ = (id) => document.getElementById(id);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const TUYA = /^_T[A-Z0-9]+_/i;
const TUYA_LABEL = "Generic Tuya";
const makerOf = (m) => (TUYA.test(String(m || "")) ? TUYA_LABEL : m || "Unknown");

let DATA = null;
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
  return i.issue ? issueHtml(i.issue) : `<li class="issue issue-${i.cat}"><div class="issue-head"><strong>${esc(i.title)}</strong></div><p>${esc(i.summary)}</p></li>`;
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
    <p><button type="button" class="btn btn-small" id="copy-maker">Copy a summary for a bug report</button> <a class="btn btn-small" href="insights.html">All real-world insights</a></p>
    <nav class="sec-nav" aria-label="On this page"><a href="#models">Models</a><a href="#problems">Problems</a><a href="#works">What works</a><a href="#untested">Not tested yet</a></nav>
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
    ${findingsBlock(items, keys, ["known", "emerging"], "Problems", "What people found when they used these devices. Seen by 2 or more is a known issue; seen once is a signal worth checking.", "problems") || `<section id="problems"><h2>Problems</h2><p class="muted">Nobody has reported a problem with these models yet.</p></section>`}
    ${findingsBlock(items, keys, ["firmware"], "Firmware differences", "Results that differ between firmware versions.", "firmware")}
    ${findingsBlock(items, keys, ["works"], "What works", "Things owners and binding tests found working.", "works") || `<section id="works"><h2>What works</h2><p class="muted">No binding tests or owner reports yet.</p></section>`}
    ${findingsBlock(items, keys, ["design"], "Design limits", "Things a model doesn't declare it can do, so probably not a fault.", "design")}
    ${findingsBlock(items, keys, ["gaps"], "Not tested yet", "Models that declare they can control lights, but nobody has tested binding them.", "untested") || `<section id="untested"></section>`}`;
}

function render() {
  const label = new URLSearchParams(location.search).get("m");
  const sel = $("m-select");
  sel.value = label && MAKERS.has(label) ? label : "";
  $("maker-body").innerHTML = label ? makerHtml(label) : `<h2>All manufacturers</h2>${overviewHtml()}`;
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
    DATA = { index, behaviour: behaviour || {}, answers: answers || {}, known: known || { devices: {} }, questions };
  } catch (e) {
    $("maker-body").textContent = `Couldn't load the database (${e.message || e}). Try reloading.`;
    return;
  }
  MAKERS = group(DATA.index);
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
