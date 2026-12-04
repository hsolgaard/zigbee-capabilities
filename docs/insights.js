// Real-world insights: worked out in the browser from the same data files as
// the rest of the site (known-issues, behaviour, answers, index). Nothing is
// curated by hand.
import { fetchCapabilityIndex } from "./capexplorer.js?v=2026.12.04-2";
import { fetchQuestions, fetchAnswersDoc } from "./device-answers.js?v=2026.12.04-2";
import { fetchBehaviour, fetchKnownIssues, issueHtml, RESULT_LABEL } from "./issues-data.js?v=2026.12.04-2";
import { escapeHtml as esc, deviceUrl } from "./evidence.js?v=2026.12.04-2";
import { buildFindings } from "./findings.js?v=2026.12.04-2";

const $ = (id) => document.getElementById(id);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const CATS = [
  { id: "all", label: "Everything" },
  { id: "known", label: "Known issues", help: "Problems seen by 2 or more people." },
  { id: "emerging", label: "Signals", help: "Seen once, or from network reports that can't be compared across homes yet. Worth checking; not a conclusion." },
  { id: "works", label: "Works as declared", help: "Things owners and binding tests found working." },
  { id: "firmware", label: "Firmware differences", help: "Results that differ between firmware versions, with the results on each side. Usually from different homes, so not proof an update caused it." },
  { id: "design", label: "Design limits", help: "Things a device doesn't declare it can do, so probably not a fault." },
  { id: "gaps", label: "Not tested yet", help: "Devices that declare they can control lights, but nobody has tested binding them." },
];

let ITEMS = []; // {cat, key, manufacturer, model, issue | title+summary}
let cat = "known";

function simpleItemHtml(i) {
  return `<li class="issue issue-${i.cat}"><div class="issue-head"><strong>${esc(i.title)}</strong>${i.cat === "works" && i.support < 2 ? ` <span class="muted small">seen once</span>` : ""}</div><p>${esc(i.summary)}</p></li>`;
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
  ITEMS = buildFindings(data);
  if (location.hash) cat = "all";
  const makers = [...new Set(ITEMS.map((i) => i.manufacturer).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("i-manufacturer").insertAdjacentHTML("beforeend", makers.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join(""));
  $("i-manufacturer").addEventListener("change", render);
  renderTabs();
  render();
}

init();
