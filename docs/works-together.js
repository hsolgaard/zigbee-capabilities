// Works together (docs/works-together.html): browse the device pairs owners
// have bound and shared, by job (the type grid), by the devices proven with
// the most partners, or as a filtered list. Data: data/pairs.json, built by
// the index rebuild from binding reports.
import { fetchCapabilityIndex, groupByDevice, powerSourceEvidence } from "./capexplorer.js?v=2026.12.07c";
import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2026.12.07c";
import { escapeHtml as esc, layerTexts } from "./issues-data.js?v=2026.12.07c";
import { deviceUrl } from "./evidence.js?v=2026.12.07c";
import { fetchAnswersDoc } from "./device-answers.js?v=2026.12.07c";
import { deviceType, typeGroup } from "./capabilities.js?v=2026.12.07c";
import {
  FROM_TYPES,
  TO_TYPES,
  OTHER,
  pairKind,
  KIND_TEXT,
  KIND_CHIP,
  deviceName,
  filterPairs,
  gridCounts,
  friendliest,
  makerGrid,
  clusterText,
} from "./works-together-data.js?v=2026.12.07c";

const PAIRS_URL = `https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/pairs.json`;
const PAGE = 30;

let PAIRS = [];
let TYPES = {}; // device key -> type group id
const state = { works: false, direct: false, group: false, maker: "", q: "", from: "", to: "", device: null, shown: PAGE };

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const label = (list, id) => (list.find(([k]) => k === id) || OTHER)[1];

function typeOf(key, side) {
  const t = TYPES[key] || "other";
  const ids = (side === "from" ? FROM_TYPES : TO_TYPES).map(([k]) => k);
  return ids.includes(t) ? t : "other";
}

// ---- URL state ----
function readUrl() {
  const u = new URLSearchParams(location.search);
  state.works = u.get("works") === "1";
  state.direct = u.get("direct") === "1";
  state.group = u.get("group") === "1";
  state.maker = u.get("maker") || "";
  state.q = u.get("q") || "";
  state.from = u.get("from") || "";
  state.to = u.get("to") || "";
  state.device = u.get("model") ? { manufacturer: u.get("manufacturer") || "", model: u.get("model") } : null;
}
function writeUrl() {
  const u = new URLSearchParams();
  if (state.works) u.set("works", "1");
  if (state.direct) u.set("direct", "1");
  if (state.group) u.set("group", "1");
  if (state.maker) u.set("maker", state.maker);
  if (state.q) u.set("q", state.q);
  if (state.from) u.set("from", state.from);
  if (state.to) u.set("to", state.to);
  if (state.device) {
    u.set("manufacturer", state.device.manufacturer);
    u.set("model", state.device.model);
  }
  const s = u.toString();
  history.replaceState(null, "", s ? `?${s}` : location.pathname);
}

// ---- The type grid ----
function renderGrid() {
  const base = filterPairs(PAIRS, { ...state, from: "", to: "" }, typeOf);
  const counts = gridCounts(base, typeOf);
  const has = (side, id) => Object.keys(counts).some((k) => k.split("|")[side] === id);
  const rows = [...FROM_TYPES, ...(has(0, "other") ? [OTHER] : [])];
  const cols = [...TO_TYPES, ...(has(1, "other") ? [OTHER] : [])];
  const cellHtml = (f, t) => {
    const c = counts[`${f}|${t}`];
    const sel = state.from === f && state.to === t ? " selected" : "";
    const title = `${label(rows, f)} controlling ${label(cols, t).toLowerCase()}`;
    if (!c) return `<td><button type="button" class="wt-cell wt-empty${sel}" data-from="${f}" data-to="${t}" title="${esc(title)}">&ndash;</button></td>`;
    const proven = c.proven ? `<span class="wt-proven">${c.proven} proven</span>` : `<span class="wt-proven muted">${esc(KIND_TEXT[c.kind].toLowerCase())}</span>`;
    return `<td><button type="button" class="wt-cell wt-${c.kind}${sel}" data-from="${f}" data-to="${t}" title="${esc(title)}"><strong>${plural(c.pairs, "pair")}</strong>${proven}</button></td>`;
  };
  document.getElementById("wt-grid").innerHTML = `
    <table class="wt-grid">
      <thead><tr><th scope="col"><span class="muted small">controls &rarr;</span></th>${cols.map(([, l]) => `<th scope="col">${esc(l)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(([f, l]) => `<tr><th scope="row">${esc(l)}</th>${cols.map(([t]) => cellHtml(f, t)).join("")}</tr>`).join("")}</tbody>
    </table>
    <p class="small muted wt-legend"><span class="chip-ev chip-good">Works</span> every owner who tried it says it works · <span class="chip-ev chip-warn">Mixed</span> · <span class="chip-ev chip-part">Accepted, not tried yet</span> · <span class="chip-ev chip-bad">Doesn't work</span></p>`;
}

// ---- Plays well with others ----
function renderFriendly() {
  const list = friendliest(PAIRS);
  const sec = document.getElementById("wt-friendly-section");
  sec.hidden = !list.length;
  document.getElementById("wt-friendly").innerHTML = list
    .map((d) => {
      const presses = d.followed ? ` · ${d.followed} presses followed` : "";
      return `<li><a href="${esc(deviceUrl(d.manufacturer, d.model))}"><strong>${esc(deviceName(d))}</strong></a>
        <span class="muted">works with ${plural(d.partners, "model")} from ${plural(d.makers, "maker")}${presses}</span>
        <button type="button" class="btn-link small" data-device-m="${esc(d.manufacturer)}" data-device-model="${esc(d.model)}">See them</button></li>`;
    })
    .join("");
}

// ---- The list ----
function firmwareText(p) {
  return Object.values(p.by_firmware || {})
    .map((f) => {
      const t = layerTexts(f);
      return `<li>${esc(f.source)} &rarr; ${esc(f.target)}: ${esc([t.acc, t.works].filter(Boolean).join("; "))}</li>`;
    })
    .join("");
}
function pairHtml(p) {
  const kind = pairKind(p);
  const { acc, works } = layerTexts(p);
  const seen = p.seen && p.seen.presses ? `<div class="small"><strong>Watched in use:</strong> ${p.seen.followed} of ${p.seen.presses} presses followed</div>` : "";
  const homes = p.homes ? `, from ${plural(p.homes, "home")}` : "";
  const fws = firmwareText(p);
  return `<div class="device-card wt-pair">
    <div class="wt-pair-head">
      <span class="chip-ev ${KIND_CHIP[kind]}">${esc(KIND_TEXT[kind])}</span>
      <span class="muted small">${p.mode === "group" ? "Through a group" : "Direct binding"}${p.clusters.length ? ` · ${esc(clusterText(p.clusters))}` : ""}</span>
    </div>
    <div class="wt-pair-devices">
      <a href="${esc(deviceUrl(p.source.manufacturer, p.source.model))}">${esc(deviceName(p.source))}</a>
      <span class="wt-arrow" aria-label="controls">&rarr;</span>
      <a href="${esc(deviceUrl(p.target.manufacturer, p.target.model))}">${esc(deviceName(p.target))}</a>
    </div>
    <div class="small"><strong>Accepted by the device:</strong> ${esc(acc || "no reports")}</div>
    <div class="small"><strong>Works when tried:</strong> ${esc(works || "nobody has said yet")}</div>
    ${seen}
    <div class="small muted">${plural(p.reports, "report")}${homes}</div>
    ${fws ? `<details class="small"><summary>By firmware (controller &rarr; controlled)</summary><ul class="partners">${fws}</ul></details>` : ""}
  </div>`;
}

function renderMakerGrid() {
  const box = document.getElementById("wt-maker-grid");
  const g = state.maker ? makerGrid(PAIRS, state.maker) : null;
  if (!g) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = `<details class="wt-maker-details" open><summary><strong>${esc(state.maker)} with ${esc(state.maker)}, model by model</strong></summary>
    <div class="wt-scroll"><table class="wt-grid wt-models">
      <thead><tr><th></th>${g.cols.map((c) => `<th scope="col">${esc(c.model)}</th>`).join("")}</tr></thead>
      <tbody>${g.rows
        .map(
          (r) =>
            `<tr><th scope="row">${esc(r.model)}</th>${g.cols
              .map((c) => {
                const k = g.cell[`${r.key}|${c.key}`];
                return `<td>${k ? `<span class="chip-ev ${KIND_CHIP[k]}" title="${esc(KIND_TEXT[k])}">${esc(KIND_TEXT[k].split(",")[0])}</span>` : `<span class="muted">&ndash;</span>`}</td>`;
              })
              .join("")}</tr>`
        )
        .join("")}</tbody>
    </table></div></details>`;
}

function renderList() {
  const list = filterPairs(PAIRS, state, typeOf);
  const heading = document.getElementById("wt-list-heading");
  const bits = [];
  if (state.from || state.to) bits.push(`${label([...FROM_TYPES, OTHER], state.from || "other")} controlling ${label([...TO_TYPES, OTHER], state.to || "other").toLowerCase()}`);
  if (state.device) bits.push(`with ${deviceName(state.device)}`);
  heading.textContent = bits.length ? bits.join(", ") : "Every pair";
  heading.textContent = heading.textContent.charAt(0).toUpperCase() + heading.textContent.slice(1);

  document.getElementById("wt-count").innerHTML = list.length
    ? `${plural(list.length, "pair")}, strongest evidence first.`
    : "";
  const body = document.getElementById("wt-list");
  if (!list.length) {
    const single = (FROM_TYPES.find(([k]) => k === state.from) || OTHER)[2];
    const what = state.from || state.to ? `a ${single} controlling ${label([...TO_TYPES, OTHER], state.to).toLowerCase()}` : "a pair like that";
    body.innerHTML = `<p class="muted">Nobody has shared ${esc(what)} yet. If you have one working, <a href="contribute.html#test">share it</a> and it shows here.</p>`;
  } else {
    body.innerHTML = list.slice(0, state.shown).map(pairHtml).join("") + (list.length > state.shown ? `<button type="button" class="btn load-more" id="wt-more">Show more</button>` : "");
  }

  document.querySelectorAll(".wt-filters .chip[data-filter]").forEach((b) => b.classList.toggle("selected", !!state[b.dataset.filter]));
  document.getElementById("wt-maker").value = state.maker;
  const q = document.getElementById("wt-q");
  if (document.activeElement !== q) q.value = state.q || (state.device ? deviceName(state.device) : "");
}

function render() {
  writeUrl();
  renderGrid();
  renderMakerGrid();
  renderList();
}

// ---- Events ----
function wire() {
  document.getElementById("wt-grid").addEventListener("click", (ev) => {
    const b = ev.target.closest(".wt-cell");
    if (!b) return;
    const same = state.from === b.dataset.from && state.to === b.dataset.to;
    state.from = same ? "" : b.dataset.from;
    state.to = same ? "" : b.dataset.to;
    state.shown = PAGE;
    render();
    if (!same) document.getElementById("wt-list-section").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.getElementById("wt-friendly").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-device-model]");
    if (!b) return;
    state.device = { manufacturer: b.dataset.deviceM, model: b.dataset.deviceModel };
    state.q = "";
    state.from = state.to = "";
    state.shown = PAGE;
    render();
    document.getElementById("wt-list-section").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  document.querySelectorAll(".wt-filters .chip[data-filter]").forEach((b) =>
    b.addEventListener("click", () => {
      state[b.dataset.filter] = !state[b.dataset.filter];
      state.shown = PAGE;
      render();
    })
  );
  document.getElementById("wt-maker").addEventListener("change", (ev) => {
    state.maker = ev.target.value;
    state.shown = PAGE;
    render();
  });
  document.getElementById("wt-q").addEventListener("input", (ev) => {
    state.q = ev.target.value;
    state.device = null;
    state.shown = PAGE;
    render();
  });
  document.getElementById("wt-clear").addEventListener("click", () => {
    Object.assign(state, { works: false, direct: false, group: false, maker: "", q: "", from: "", to: "", device: null, shown: PAGE });
    render();
  });
  document.getElementById("wt-list").addEventListener("click", (ev) => {
    if (ev.target.id !== "wt-more") return;
    state.shown += PAGE;
    renderList();
  });
}

async function main() {
  readUrl();
  wire();
  try {
    const res = await fetch(PAIRS_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    PAIRS = (await res.json()).pairs || [];
  } catch (e) {
    document.getElementById("stats").textContent = "Couldn't load the pairs just now. Try again in a minute.";
    document.getElementById("wt-grid").textContent = "";
    return;
  }
  // Types come from each device's own scans (and owners' answers), the same
  // way the rest of the site names them. Pairs still show without them.
  try {
    const [index, answers] = await Promise.all([fetchCapabilityIndex(), fetchAnswersDoc().catch(() => ({}))]);
    for (const entries of groupByDevice(index).values()) {
      const key = `${entries[0].manufacturer_slug}/${entries[0].model_slug}`;
      TYPES[key] = typeGroup(deviceType(entries, powerSourceEvidence(entries), answers[key]));
    }
  } catch (e) {
    /* grid falls back to "Other devices" */
  }
  const makers = [...new Set(PAIRS.flatMap((p) => [p.source.manufacturer, p.target.manufacturer]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  document.getElementById("wt-maker").insertAdjacentHTML("beforeend", makers.map((m) => `<option>${esc(m)}</option>`).join(""));
  const models = new Set(PAIRS.flatMap((p) => [p.source.key, p.target.key]));
  const proven = PAIRS.filter((p) => pairKind(p) === "good").length;
  document.getElementById("stats").textContent = `${plural(PAIRS.length, "pair")} of devices bound together, ${proven} proven to work, across ${plural(models.size, "model")}.`;
  renderFriendly();
  render();
}

main();
