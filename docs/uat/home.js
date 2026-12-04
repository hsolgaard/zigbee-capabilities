// Homepage: headline numbers and a few findings, all worked out from the
// same data files as the rest of the site. Nothing here is picked by hand.
import { fetchCapabilityIndex } from "./capexplorer.js";
import { fetchAnswersDoc } from "./device-answers.js";
import { fetchBehaviour, fetchKnownIssues } from "./issues-data.js";
import { escapeHtml as esc, deviceUrl, totalScans } from "./evidence.js";
import { buildFindings } from "./findings.js";

const $ = (id) => document.getElementById(id);
const sum = (o) => Object.values(o || {}).reduce((s, n) => s + n, 0);

const LABEL = {
  known: ["Known issue", "chip-warn"],
  emerging: ["Reported once", "chip-none"],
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
  $("numbers-note").textContent = `From ${totalScans(index).toLocaleString()} device scans shared by the community.`;
}

// A mix of the strongest findings, one per device.
function pick(items, max = 6) {
  const weight = (i) => (i.issue ? i.issue.reports || 0 : 0);
  const queues = ["known", "firmware", "works", "emerging"].map((c) => items.filter((i) => i.cat === c).sort((a, b) => weight(b) - weight(a)));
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
  return out;
}

function findingHtml(i) {
  const [label, cls] = i.issue && i.issue.source === "network" ? ["Network reports", "chip-none"] : LABEL[i.cat];
  const title = i.issue ? i.issue.title : i.title;
  const summary = i.issue ? i.issue.summary : i.summary;
  return `<li class="finding">
      <span class="chip-ev ${cls}">${esc(label)}</span>
      <a class="finding-device" href="${esc(deviceUrl(i.manufacturer, i.model))}">${esc(i.manufacturer)} ${esc(i.model)}</a>
      <strong>${esc(title)}</strong>
      <p>${esc(summary)}</p>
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
  const list = pick(buildFindings(data));
  $("findings").innerHTML = list.length ? list.map(findingHtml).join("") : `<li class="muted">Nothing to show yet.</li>`;
}

init();
