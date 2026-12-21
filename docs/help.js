// Help the Zigbee community (UAT 26): every open testing opportunity, with
// filters by device, manufacturer, kind of help and status. One record per
// opportunity, the same one linked from device, pair and maker pages.
import { fetchOpportunities, oppCardHtml } from "./opportunities-data.js?v=2026.12.21";
import { escapeHtml as esc } from "./issues-data.js?v=2026.12.21";

const $ = (id) => document.getElementById(id);
const norm = (s) => String(s || "").toLowerCase();
let DOC = null;

function words(o) {
  return norm([o.question, o.source && o.source.model, o.target && o.target.model, ...(o.brands || []), ...(o.devices || [])].join(" "));
}

function render() {
  const q = norm($("h-q").value).trim().split(/\s+/).filter(Boolean);
  const brand = $("h-brand").value;
  const cat = $("h-cat").value;
  const status = $("h-status").value;
  const device = new URLSearchParams(location.search).get("device");
  const pool = status === "completed" ? DOC.completed : status === "all" ? [...DOC.opportunities, ...DOC.completed] : DOC.opportunities;
  const list = pool.filter(
    (o) =>
      (!brand || (o.brands || []).includes(brand)) &&
      (!cat || o.category_text === cat || o.category === cat) &&
      (!device || (o.devices || []).includes(device)) &&
      q.every((w) => words(o).includes(w))
  );
  const params = new URLSearchParams();
  if ($("h-q").value) params.set("q", $("h-q").value);
  if (brand) params.set("m", brand);
  if (cat) params.set("cat", cat);
  if (status !== "open") params.set("show", status);
  if (device) params.set("device", device);
  history.replaceState(null, "", `${location.pathname}${params.toString() ? `?${params}` : ""}`);
  const LIMIT = 40;
  $("help-body").innerHTML = `
    ${device ? `<p class="small">Showing requests about <strong>${esc(device)}</strong>. <a href="help.html">Show all</a></p>` : ""}
    <p class="small muted">${list.length} of ${pool.length} ${status === "completed" ? "answered" : status === "all" ? "requests" : "open requests"}</p>
    ${list.length ? `<ul class="opp-list">${list.slice(0, LIMIT).map(oppCardHtml).join("")}</ul>` : `<p class="muted">${pool.length ? "Nothing matches those filters." : status === "completed" ? "Nothing answered yet. Answered requests are kept here." : "No open requests right now."}</p>`}
    ${list.length > LIMIT ? `<p class="small muted">Showing the ${LIMIT} most useful first. Narrow it down with the filters to see the rest.</p>` : ""}`;
}

async function init() {
  DOC = await fetchOpportunities();
  if (DOC.failed) {
    $("help-body").innerHTML = `<p class="muted">Couldn't load the testing requests right now. Try reloading.</p>`;
    return;
  }
  const all = [...DOC.opportunities, ...DOC.completed];
  const brands = [...new Set(all.flatMap((o) => o.brands || []))].sort((a, b) => a.localeCompare(b));
  $("h-brand").insertAdjacentHTML("beforeend", brands.map((b) => `<option>${esc(b)}</option>`).join(""));
  // By label: confirming a failure shares its category with confirming a
  // working pair, but is its own kind of help. ?cat=<category> still works.
  const cats = [...new Set(all.map((o) => o.category_text).filter(Boolean))];
  $("h-cat").insertAdjacentHTML("beforeend", cats.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join(""));
  const p = new URLSearchParams(location.search);
  $("h-q").value = p.get("q") || "";
  if (p.get("m")) $("h-brand").value = p.get("m");
  if (p.get("cat")) {
    const c = p.get("cat");
    $("h-cat").value = cats.includes(c) ? c : (all.find((o) => o.category === c) || {}).category_text || "";
  }
  if (p.get("show")) $("h-status").value = p.get("show");
  ["h-q", "h-brand", "h-cat", "h-status"].forEach((id) => $(id).addEventListener("input", render));
  render();
}
init();
