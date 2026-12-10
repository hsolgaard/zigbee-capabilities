// Homepage: headline numbers and a few findings, all worked out from the
// same data files as the rest of the site. Nothing here is picked by hand.
import { fetchCapabilityIndex, scansOf, newestSubmission } from "./capexplorer.js?v=2026.12.10c";
import { fetchAnswersDoc } from "./device-answers.js?v=2026.12.10c";
import { fetchBehaviour, fetchKnownIssues } from "./issues-data.js?v=2026.12.10c";
import { escapeHtml as esc, deviceUrl, totalScans } from "./evidence.js?v=2026.12.10c";
import { buildFindings, isFinding } from "./findings.js?v=2026.12.10c";

const $ = (id) => document.getElementById(id);

// Older links went to the homepage, which used to be the device explorer:
// the ZHA Bindings Manager card's ?manufacturer=&model= links, ?cluster=
// from the glossary, and #search-section / #compare-section anchors.
// Send them where that content lives now.
(function legacyRedirect() {
  const p = new URLSearchParams(location.search);
  const hash = location.hash;
  const m = p.get("manufacturer");
  const model = p.get("model");
  if (m && model && hash !== "#compare-section") return location.replace(deviceUrl(m, model));
  if (m || model || p.get("cluster") || ["#search-section", "#compare-section", "#unknowns-section"].includes(hash)) {
    location.replace(`devices.html${location.search}${hash}`);
  }
})();
const sum = (o) => Object.values(o || {}).reduce((s, n) => s + n, 0);

const LABEL = {
  known: ["Known issue", "chip-warn"],
  gaps: ["Not tested yet", "chip-part"],
  firmware: ["Firmware difference", "chip-part"],
  works: ["Works", "chip-good"],
};

function numbers({ index, behaviour, answers }) {
  const devices = new Set(index.map((e) => `${e.manufacturer_slug}|${e.model_slug}`));
  const firmware = new Set(index.filter((e) => e.firmware).map((e) => `${e.manufacturer_slug}|${e.model_slug}|${e.firmware}`));
  let tests = 0;
  Object.values(behaviour).forEach((d) => ["direct_binding", "group_binding"].forEach((k) => (tests += sum(d[k] && d[k].counts))));
  const reports = Object.values(answers).reduce((s, d) => s + (d.total || 0), 0);
  const tiles = [
    [devices.size, "devices", "devices.html"],
    [firmware.size, "firmware versions", "devices.html"],
    [tests, "binding tests", "insights.html"],
    [reports, "owner reports", "insights.html"],
  ];
  $("numbers").innerHTML = tiles
    .map(([n, label, href]) => `<a class="number" href="${href}"><strong>${n.toLocaleString()}</strong><span>${label}</span></a>`)
    .join("");
  const newest = newestSubmission(index);
  $("numbers-note").textContent = `From ${totalScans(index).toLocaleString()} device scans shared by the community.${newest ? ` Newest scan: ${newest}.` : ""}`;
}

// Only findings with 2 or more observations behind them, one per device,
// mixing kinds. Single reports stay on Real-world insights as signals.
// Any space left goes to things nobody has tested yet, as an invitation.
// Model codes like "_TZ3000_xxxx" or "18ejxno0" mean little to a visitor.
const looksLikeCode = (m) => /^_T[A-Z0-9]+_|^[a-z0-9]{8}$/i.test(String(m || ""));

function pick(items, max = 6, scans = new Map()) {
  const strong = items.filter((i) => isFinding(i) && ["known", "firmware", "works"].includes(i.cat));
  const queues = ["known", "firmware", "works"].map((c) => strong.filter((i) => i.cat === c).sort((a, b) => b.support - a.support));
  const out = [];
  const seen = new Set();
  while (out.length < max && queues.some((q) => q.length)) {
    queues.forEach((q) => {
      while (q.length && out.length < max) {
        const i = q.shift();
        if (seen.has(i.key)) continue;
        seen.add(i.key);
        out.push(i);
        break;
      }
    });
  }
  items
    .filter((i) => i.cat === "gaps" && !seen.has(i.key))
    .sort((a, b) => looksLikeCode(a.manufacturer) - looksLikeCode(b.manufacturer) || (scans.get(b.key) || 0) - (scans.get(a.key) || 0))
    .slice(0, Math.max(0, max - out.length)).forEach((i) => out.push(i));
  return out;
}

function findingHtml(i) {
  const [label, cls] = LABEL[i.cat];
  const title = i.title || i.issue.title;
  const summary = i.summary || i.issue.summary;
  return `<li class="finding">
      <span class="chip-ev ${cls}">${esc(label)}</span>
      <a class="finding-device" href="${esc(deviceUrl(i.manufacturer, i.model))}">${esc(i.manufacturer)} ${esc(i.model)}</a>
      <strong>${esc(title)}</strong>
      <p>${esc(summary)}</p>
      ${i.cat === "gaps" ? `<p><a href="contribute.html#test">How to share a binding test</a></p>` : ""}
    </li>`;
}

async function init() {
  let data;
  try {
    const [index, behaviour, answers, known] = await Promise.all([
      fetchCapabilityIndex(),
      fetchBehaviour().catch(() => ({})),
      fetchAnswersDoc().catch(() => ({})),
      fetchKnownIssues().catch(() => ({ devices: {} })),
    ]);
    data = { index, behaviour: behaviour || {}, answers: answers || {}, known: known || { devices: {} } };
  } catch (e) {
    $("numbers-note").textContent = `Couldn't load the database (${e.message || e}). Try reloading.`;
    $("findings").innerHTML = "";
    return;
  }
  numbers(data);
  const byDevice = new Map();
  data.index.forEach((e) => {
    const k = `${e.manufacturer_slug}/${e.model_slug}`;
    if (!byDevice.has(k)) byDevice.set(k, []);
    byDevice.get(k).push(e);
  });
  const scans = new Map([...byDevice].map(([k, list]) => [k, scansOf(list)]));
  const list = pick(buildFindings(data), 6, scans);
  $("findings").innerHTML = list.length ? list.map(findingHtml).join("") : `<li class="muted">Nothing to show yet.</li>`;
}

init();
