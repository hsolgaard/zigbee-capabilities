// Real-world insights: worked out in the browser from the same data files as
// the rest of the site (known-issues, behaviour, answers, index). Nothing is
// curated by hand.
import { fetchCapabilityIndex } from "./capexplorer.js";
import { fetchQuestions, fetchAnswersDoc } from "./device-answers.js";
import { fetchBehaviour, fetchKnownIssues, issueHtml, RESULT_LABEL } from "./issues-data.js";
import { escapeHtml as esc, deviceUrl } from "./evidence.js";

const $ = (id) => document.getElementById(id);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const CATS = [
  { id: "all", label: "Everything" },
  { id: "known", label: "Known issues", help: "Problems seen by 2 or more people." },
  { id: "emerging", label: "Emerging signals", help: "Reported once so far. Worth checking, not settled." },
  { id: "works", label: "Works as declared", help: "Things owners and binding tests found working." },
  { id: "firmware", label: "Firmware differences", help: "Results that differ between firmware versions." },
  { id: "design", label: "Design limits", help: "Things a device doesn't declare it can do, so probably not a fault." },
  { id: "gaps", label: "Not tested yet", help: "Devices that declare they can control lights, but nobody has tested binding them." },
];

// Owner answers that count as a positive finding when most owners gave them.
const POSITIVE = {
  direct_control: ["yes", "Controls lights directly, with Home Assistant off"],
  hold_to_dim: ["works", "Holding a button dims the lights"],
  presses_arrive: ["always", "Every press arrives"],
  stays_connected: ["always", "Stays connected"],
  keeps_bindings: ["yes", "Keeps its bindings after a battery change or power cut"],
  responds_to_bindings: ["always", "Responds every time to remotes bound to it"],
  ota: ["worked", "Firmware update over Zigbee worked"],
  pairing: ["first_time", "Paired first time"],
};

let ITEMS = []; // {cat, key, manufacturer, model, html, md}
let cat = "known";

function positiveItems(behaviour, answers) {
  const out = [];
  Object.entries(behaviour || {}).forEach(([key, d]) => {
    ["direct_binding", "group_binding"].forEach((k) => {
      const c = d[k] && d[k].counts;
      if (!c || !c.works) return;
      const total = Object.values(c).reduce((s, n) => s + n, 0);
      const fws = Object.keys(d[k].by_firmware || {}).join(", ");
      const title = k === "direct_binding" ? "Direct binding worked" : "Group binding worked";
      const summary = `${c.works} of ${plural(total, "binding test")} worked${fws ? ` (firmware ${fws})` : ""}.`;
      out.push({ cat: "works", key, manufacturer: d.manufacturer, model: d.model, title, summary });
    });
  });
  Object.entries(answers || {}).forEach(([key, d]) => {
    const totals = {};
    Object.values(d.by_firmware || {}).forEach((fw) =>
      Object.values(fw.by_use || {}).forEach((u) =>
        Object.entries(u.answers || {}).forEach(([q, counts]) => {
          totals[q] = totals[q] || {};
          Object.entries(counts).forEach(([a, n]) => (totals[q][a] = (totals[q][a] || 0) + n));
        })
      )
    );
    Object.entries(POSITIVE).forEach(([q, [good, title]]) => {
      const counts = totals[q];
      if (!counts || !counts[good]) return;
      const n = Object.values(counts).reduce((s, x) => s + x, 0);
      if (counts[good] * 2 <= n) return; // a majority only
      out.push({ cat: "works", key, manufacturer: d.manufacturer, model: d.model, title, summary: `${counts[good]} of ${plural(n, "owner")} said so.` });
    });
  });
  return out;
}

function gapItems(index, behaviour) {
  const seen = new Map();
  index.forEach((e) => {
    if (!(e.out_clusters || []).includes("0x0006")) return;
    if ((e.in_clusters || []).includes("0x0006")) return; // a light or switch with its own load
    const key = `${e.manufacturer_slug}/${e.model_slug}`;
    if (behaviour[key] || seen.has(key) || !e.manufacturer || !e.model) return;
    seen.set(key, { cat: "gaps", key, manufacturer: e.manufacturer, model: e.model, title: "Declares it can control lights; binding not tested yet", summary: "Its scan says it can send On/Off commands to other devices. If you have one, a binding test would show whether that works." });
  });
  return [...seen.values()];
}

function simpleItemHtml(i) {
  return `<li class="issue issue-${i.cat}"><div class="issue-head"><strong>${esc(i.title)}</strong></div><p>${esc(i.summary)}</p></li>`;
}

function build({ known, behaviour, answers, index }) {
  const items = [];
  Object.entries(known.devices || {}).forEach(([key, d]) => {
    (d.issues || []).forEach((i) => {
      const fwDiff = i.fixed_in || i.broke_in || (i.mixed || []).length || (i.different_on || []).length;
      let c;
      // Network figures have no denominators yet, so they stay preliminary.
      if (i.kind === "not_supported") c = "design";
      else c = i.confirmed && i.source !== "network" ? "known" : "emerging";
      items.push({ cat: c, key, manufacturer: d.manufacturer, model: d.model, issue: i });
      if (fwDiff) items.push({ cat: "firmware", key, manufacturer: d.manufacturer, model: d.model, issue: i });
    });
  });
  return items.concat(positiveItems(behaviour, answers), gapItems(index, behaviour));
}

function itemMd(i) {
  return i.issue ? `- ${i.issue.title}: ${i.issue.summary}` : `- ${i.title}: ${i.summary}`;
}

function render() {
  const m = $("i-manufacturer").value;
  let list = ITEMS.filter((i) => (!m || i.manufacturer === m));
  if (cat !== "all") list = list.filter((i) => i.cat === cat);
  else list = list.filter((i, idx, arr) => !(i.cat === "firmware")); // shown under their own category already
  const devices = new Map();
  list.forEach((i) => {
    if (!devices.has(i.key)) devices.set(i.key, { manufacturer: i.manufacturer, model: i.model, items: [] });
    devices.get(i.key).items.push(i);
  });
  const c = CATS.find((x) => x.id === cat);
  $("ins-count").textContent = list.length
    ? `${plural(list.length, "entry", "entries")} on ${plural(devices.size, "model")}.${c && c.help ? " " + c.help : ""}`
    : `Nothing here yet.${c && c.help ? " " + c.help : ""}`;
  const byMaker = {};
  devices.forEach((d, key) => (byMaker[d.manufacturer || "Unknown"] = byMaker[d.manufacturer || "Unknown"] || []).push([key, d]));
  $("ins-body").innerHTML = Object.keys(byMaker)
    .sort((a, b) => a.localeCompare(b))
    .map((maker) => `<h2>${esc(maker)}</h2>` + byMaker[maker]
      .map(([key, d]) => `<div class="device-card" id="${esc(key)}">
          <div class="device-card-header">${esc(d.model)}
            <a class="small" href="${esc(deviceUrl(d.manufacturer, d.model))}">device page &rarr;</a>
            <button type="button" class="btn-copy btn-small" data-key="${esc(key)}">Copy for a bug report</button></div>
          <ul class="issue-list">${d.items.map((i) => (i.issue ? issueHtml(i.issue) : simpleItemHtml(i))).join("")}</ul>
        </div>`).join(""))
    .join("");
  $("ins-body").querySelectorAll(".btn-copy").forEach((b) =>
    b.addEventListener("click", async () => {
      const d = devices.get(b.dataset.key);
      const md = [`**${d.manufacturer} ${d.model}**, from [Zigbee Capabilities](${new URL(deviceUrl(d.manufacturer, d.model), location.href)})`, "", ...d.items.map(itemMd)].join("\n");
      try {
        await navigator.clipboard.writeText(md);
        b.textContent = "Copied";
      } catch (e) {
        b.textContent = "Couldn't copy";
      }
    })
  );
  if (location.hash) {
    const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (el) {
      el.classList.add("highlight");
      el.scrollIntoView({ block: "start" });
    }
  }
}

function renderTabs() {
  const counts = {};
  ITEMS.forEach((i) => (counts[i.cat] = (counts[i.cat] || 0) + 1));
  $("cat-tabs").innerHTML = CATS.filter((c) => c.id === "all" || counts[c.id]).map((c) => `<button type="button" role="tab" class="cat-tab${c.id === cat ? " selected" : ""}" aria-selected="${c.id === cat}" data-cat="${c.id}">${esc(c.label)}${c.id !== "all" ? ` <span class="muted">${counts[c.id] || 0}</span>` : ""}</button>`).join("");
  $("cat-tabs").querySelectorAll(".cat-tab").forEach((b) => b.addEventListener("click", () => {
    cat = b.dataset.cat;
    renderTabs();
    render();
  }));
}

async function init() {
  let data;
  try {
    const [known, behaviour, answers, index] = await Promise.all([
      fetchKnownIssues(),
      fetchBehaviour().catch(() => ({})),
      fetchAnswersDoc().catch(() => ({})),
      fetchCapabilityIndex().catch(() => []),
      fetchQuestions().catch(() => null),
    ]);
    data = { known, behaviour, answers, index };
  } catch (e) {
    $("ins-count").textContent = `Couldn't load the insights (${e.message || e}). Try reloading.`;
    return;
  }
  ITEMS = build(data);
  if (location.hash) cat = "all";
  const makers = [...new Set(ITEMS.map((i) => i.manufacturer).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("i-manufacturer").insertAdjacentHTML("beforeend", makers.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join(""));
  $("i-manufacturer").addEventListener("change", render);
  renderTabs();
  render();
}

init();
