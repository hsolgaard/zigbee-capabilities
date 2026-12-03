// Known issues page: data/known-issues.json, grouped by manufacturer and
// model, with filters. Each device has an anchor (#manufacturer-slug/model-slug)
// so device cards can link straight to it.
import { fetchKnownIssues, issueHtml, escapeHtml, KIND, SOURCE_LABEL } from "./issues-data.js";

let DOC = null;
const $ = (id) => document.getElementById(id);

function fillSelect(el, values, label = (v) => v) {
  el.insertAdjacentHTML(
    "beforeend",
    values.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(label(v))}</option>`).join("")
  );
}

function render() {
  const m = $("i-manufacturer").value;
  const kind = $("i-kind").value;
  const source = $("i-source").value;
  const fwOnly = $("i-fw").checked;
  const devices = Object.entries(DOC.devices)
    .filter(([, d]) => !m || d.manufacturer === m)
    .map(([key, d]) => [
      key,
      {
        ...d,
        issues: d.issues.filter(
          (i) => (!kind || i.kind === kind) && (!source || i.source === source) && (!fwOnly || i.fixed_in || i.broke_in)
        ),
      },
    ])
    .filter(([, d]) => d.issues.length);
  const n = devices.reduce((s, [, d]) => s + d.issues.length, 0);
  $("issues-count").textContent = n
    ? `${n} issue${n === 1 ? "" : "s"} on ${devices.length} model${devices.length === 1 ? "" : "s"}.`
    : "No known issues match these filters.";
  const byMaker = {};
  for (const [key, d] of devices) (byMaker[d.manufacturer] = byMaker[d.manufacturer] || []).push([key, d]);
  $("issues-body").innerHTML = Object.keys(byMaker)
    .sort((a, b) => a.localeCompare(b))
    .map(
      (maker) => `<h2>${escapeHtml(maker)}</h2>` +
        byMaker[maker]
          .map(([key, d]) => {
            const params = new URLSearchParams({ manufacturer: d.manufacturer || "", model: d.model || "" });
            return `<div class="device-card" id="${escapeHtml(key)}">
              <div class="device-card-header">${escapeHtml(d.model)}
                <a class="small" href="index.html?${params.toString()}#search-section">view device &rarr;</a></div>
              <ul class="issue-list">${d.issues.map((i) => issueHtml(i)).join("")}</ul>
            </div>`;
          })
          .join("")
    )
    .join("");
  if (location.hash) {
    const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (el) {
      el.classList.add("highlight");
      el.scrollIntoView({ block: "start" });
    }
  }
}

async function init() {
  try {
    DOC = await fetchKnownIssues();
  } catch (e) {
    $("issues-count").textContent = `Couldn't load the known issues (${e.message || e}). Try reloading.`;
    return;
  }
  const all = Object.values(DOC.devices);
  fillSelect($("i-manufacturer"), [...new Set(all.map((d) => d.manufacturer))].sort((a, b) => a.localeCompare(b)));
  const kinds = new Set(all.flatMap((d) => d.issues.map((i) => i.kind)));
  fillSelect($("i-kind"), Object.keys(KIND).filter((k) => kinds.has(k)), (k) => KIND[k].label);
  const sources = new Set(all.flatMap((d) => d.issues.map((i) => i.source)));
  fillSelect($("i-source"), Object.keys(SOURCE_LABEL).filter((s) => sources.has(s)), (s) => SOURCE_LABEL[s]);
  $("issue-filters").addEventListener("change", render);
  render();
}

init();
