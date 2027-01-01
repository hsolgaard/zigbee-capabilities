// Works together (docs/works-together.html): browse the device pairs owners
// have bound and shared, by job (the type grid), by the devices proven with
// the most partners, or as a filtered list. Data: data/pairs.json, built by
// the index rebuild from binding reports.
import { fetchCapabilityIndex, groupByDevice, powerSourceEvidence } from "./capexplorer.js?v=2027.01.01";
import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2027.01.01";
import { escapeHtml as esc, layerTexts, pressesText, kindText, PROVEN_HOMES, fetchBehaviour } from "./issues-data.js?v=2027.01.01";
import { deviceUrl } from "./evidence.js?v=2027.01.01";
import { formatName } from "./firmware-updates.js?v=2027.01.01";
import { fetchAnswersDoc } from "./device-answers.js?v=2027.01.01";
import { deviceType, typeGroup } from "./capabilities.js?v=2027.01.01";
import {
  FROM_TYPES,
  TO_TYPES,
  OTHER,
  pairKind,
  firmwareNote,
  firmwareReader,
  firmwareRows,
  olderTests,
  filterOlder,
  isProven,
  KIND_TEXT,
  KIND_CHIP,
  deviceName,
  filterPairs,
  gridCounts,
  waysText,
  friendliest,
  makerGrid,
  clusterText,
  groupPairs,
  deviceView,
  matchingDevices,
  setupSummary,
  pairUrl,
} from "./works-together-data.js?v=2027.01.01";

const PAIRS_URL = `https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/pairs.json`;
const PAGE = 30;

let PAIRS = [];
// Technical bindings (Identify and similar): never counted as working (UAT 29).
let TECH_PAIRS = [];
// Reads Home Assistant's firmware numbers as names where the maker's
// numbering is known (UAT 18); null until loaded.
let READ_FW = null;
// Older binding tests with no partner model recorded (UAT 16).
let OLDER = [];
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
    // Working pairs: proven ones (2+ homes) and the rest, shown in 1 home.
    const oneHome = c.works - c.proven;
    const proven = c.works
      ? `<span class="wt-proven">${[c.proven ? `${c.proven} proven` : "", oneHome ? `${oneHome} work${oneHome === 1 ? "s" : ""} in 1 home` : ""].filter(Boolean).join(" · ")}</span>`
      : `<span class="wt-proven muted">${esc(KIND_TEXT[c.kind].toLowerCase())}</span>`;
    const ways = c.works ? `<span class="wt-ways muted small">${[c.direct ? `${c.direct} direct` : "", c.group ? `${c.group} through a group` : ""].filter(Boolean).join(" · ")}</span>` : "";
    return `<td><button type="button" class="wt-cell wt-${c.kind}${sel}" data-from="${f}" data-to="${t}" title="${esc(title)}"><strong>${plural(c.pairs, "pair")}</strong>${proven}${ways}</button></td>`;
  };
  document.getElementById("wt-grid").innerHTML = `
    <table class="wt-grid">
      <thead><tr><th scope="col"><span class="muted small">controls &rarr;</span></th>${cols.map(([, l]) => `<th scope="col">${esc(l)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(([f, l]) => `<tr><th scope="row">${esc(l)}</th>${cols.map(([t]) => cellHtml(f, t)).join("")}</tr>`).join("")}</tbody>
    </table>
    <p class="small muted wt-legend"><span class="chip-ev chip-good">Proven</span> works, in ${PROVEN_HOMES} or more homes · <span class="chip-ev chip-good">Works in 1 home</span> waiting for a second home to confirm it (with ", 3 bindings" when it worked on several separate bindings there) · <span class="chip-ev chip-warn">Mixed</span> · <span class="chip-ev chip-part">Accepted, not tried yet</span> · <span class="chip-ev chip-bad">Doesn't work</span></p>`;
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
  return firmwareRows(p, READ_FW)
    .map((f) => {
      const t = layerTexts(f);
      return `<li>${esc(f.source)} &rarr; ${esc(f.target)}: ${esc([t.acc, t.works].filter(Boolean).join("; "))}</li>`;
    })
    .join("");
}
const worksWithBtn = (d) =>
  `<button type="button" class="btn-link small wt-ww" data-device-m="${esc(d.manufacturer)}" data-device-model="${esc(d.model)}" title="Everything ${esc(deviceName(d))} works with">works with&hellip;</button>`;

/** What the working setups had, needed first: the part people ask about. */
function setupLine(p) {
  const items = setupSummary(p);
  if (!items.length) return "";
  const shown = items.slice(0, 3);
  const txt = (i) => `${esc(i.who)}: ${esc(i.text)}`;
  const needed = shown.filter((i) => i.kind === "needed");
  const had = shown.filter((i) => i.kind !== "needed");
  return `<div class="wt-setup small">${needed.length ? `<strong>Needed:</strong> ${needed.map(txt).join(" · ")}` : ""}${needed.length && had.length ? "<br>" : ""}${
    had.length ? `<strong>Working setups had:</strong> ${had.map(txt).join(" · ")}` : ""
  }${items.length > shown.length ? ` <span class="muted">and ${items.length - shown.length} more</span>` : ""}</div>`;
}

/** One way two models were bound (direct, or through a group). */
function modeHtml(p) {
  const kind = pairKind(p);
  const { acc, works } = layerTexts(p);
  const seen = pressesText(p.seen) ? ` · watched in use: ${pressesText(p.seen)}` : "";
  const homes = p.homes ? `, from ${plural(p.homes, "home")}` : "";
  const fws = firmwareText(p);
  return `<div class="wt-mode">
    <div class="wt-mode-head"><span class="chip-ev ${KIND_CHIP[kind]}">${esc(kindText(kind, p.homes, KIND_TEXT, p.separate_working))}</span>
      <strong>${p.mode === "group" ? "Through a group" : "Direct binding"}</strong>${p.clusters.length ? ` <span class="muted small">${esc(clusterText(p.clusters))}</span>` : ""}</div>
    ${firmwareNote(p) ? `<div class="small"><strong>${esc(firmwareNote(p))}</strong></div>` : ""}
    <div class="small">Accepted by the device: ${esc(acc || "no reports")} · Works when tried: ${esc(works || "nobody has said yet")}${esc(seen)}</div>
    <div class="small muted">${plural(p.reports, "report")}${homes}</div>
    ${setupLine(p)}
    ${fws ? `<details class="small"><summary>By firmware (controller &rarr; controlled)</summary><ul class="partners">${fws}</ul></details>` : ""}
  </div>`;
}

/** A pair of models, with one line per way they were bound. */
function pairHtml(g, focus = null) {
  const ww = (d) => (focus && d.key === focus ? "" : worksWithBtn(d));
  const kinds = new Set(g.modes.map((m) => pairKind(m)));
  const depends = g.modes.length > 1 && kinds.size > 1 ? `<span class="muted small">depends on how they're bound</span>` : "";
  const self = g.source.key === g.target.key;
  return `<div class="device-card wt-pair">
    <div class="wt-pair-head"><span class="chip-ev ${KIND_CHIP[g.kind]}">${esc(kindText(g.kind, Math.max(...g.modes.filter((m) => pairKind(m) === "good").map((m) => m.homes || 1), 0), KIND_TEXT, Math.max(0, ...g.modes.filter((m) => pairKind(m) === "good").map((m) => m.separate_working || 0))))}</span> ${waysText(g) ? `<span class="wt-ways small">${esc(waysText(g))}</span>` : ""} ${depends}</div>
    <div class="wt-pair-devices">
      <span><a href="${esc(deviceUrl(g.source.manufacturer, g.source.model))}">${esc(deviceName(g.source))}</a> ${ww(g.source)}</span>
      <span class="wt-arrow" aria-label="controls">&rarr;</span>
      ${self ? `<span class="muted">itself (another of its own relays or buttons)</span>` : `<span><a href="${esc(deviceUrl(g.target.manufacturer, g.target.model))}">${esc(deviceName(g.target))}</a> ${ww(g.target)}</span>`}
    </div>
    ${g.modes.map(modeHtml).join("")}
    <a class="wt-details" href="${esc(pairUrl(g.source, g.target))}">How people set it up &rarr;</a>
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

function renderSuggest() {
  const box = document.getElementById("wt-suggest");
  const list = !state.device && state.q ? matchingDevices(PAIRS, state.q) : [];
  box.innerHTML = list
    .map((d) => `<button type="button" class="chip" data-device-m="${esc(d.manufacturer)}" data-device-model="${esc(d.model)}">Everything ${esc(deviceName(d))} works with</button>`)
    .join("");
  box.hidden = !list.length;
}

function renderDevice(list, body) {
  const d = state.device;
  const view = deviceView(list, d);
  const any = [...view.controls, ...view.controlledBy][0];
  const focusKey = any ? (deviceName(any.source) === deviceName(d) ? any.source.key : any.target.key) : null;
  const proven = [...view.controls, ...view.controlledBy].filter((g) => g.modes.some((m) => isProven(m))).length;
  document.getElementById("wt-count").innerHTML = `Controls ${plural(view.controls.length, "model")}, controlled by ${plural(view.controlledBy.length, "model")}${
    proven ? `, ${proven} proven` : ""
  }. <a href="${esc(deviceUrl(d.manufacturer, d.model))}">Device page</a> · <button type="button" class="btn-link" id="wt-all">Show every pair</button>`;
  const part = (title, hint, groups) =>
    `<h3>${esc(title)}</h3><p class="hint">${esc(hint)}</p>${groups.length ? groups.map((g) => pairHtml(g, focusKey)).join("") : `<p class="muted">Nobody has shared one yet.</p>`}`;
  body.innerHTML =
    part(`It controls`, `${deviceName(d)} as the switch or remote, bound to these.`, view.controls) +
    part(`It's controlled by`, `These bound to ${deviceName(d)}, switching it.`, view.controlledBy);
}

function renderList() {
  const list = filterPairs(PAIRS, state, typeOf);
  const heading = document.getElementById("wt-list-heading");
  const bits = [];
  if (state.from || state.to) bits.push(`${label([...FROM_TYPES, OTHER], state.from || "other")} controlling ${label([...TO_TYPES, OTHER], state.to || "other").toLowerCase()}`);
  heading.textContent = state.device ? `What ${deviceName(state.device)} works with` : bits.length ? bits.join(", ") : "Every pair";
  heading.textContent = heading.textContent.charAt(0).toUpperCase() + heading.textContent.slice(1);
  renderSuggest();

  const body = document.getElementById("wt-list");
  if (state.device) {
    renderDevice(list, body);
  } else {
    const groups = groupPairs(list);
    document.getElementById("wt-count").innerHTML = groups.length ? `${plural(groups.length, "pair")} of models, strongest evidence first.` : "";
    if (!groups.length) {
      const single = (FROM_TYPES.find(([k]) => k === state.from) || OTHER)[2];
      const what = state.from || state.to ? `a ${single} controlling ${label([...TO_TYPES, OTHER], state.to).toLowerCase()}` : "a pair like that";
      const older = !state.from && !state.to && filterOlder(OLDER, state).length;
      body.innerHTML = older
        ? `<p class="muted">Nobody has shared ${esc(what)} with the other device recorded yet, but there are older tests below.</p>`
        : `<p class="muted">Nobody has shared ${esc(what)} yet. If you have one working, <a href="contribute.html#test">share it</a> and it shows here.</p>`;
    } else {
      body.innerHTML = groups.slice(0, state.shown).map((g) => pairHtml(g)).join("") + (groups.length > state.shown ? `<button type="button" class="btn load-more" id="wt-more">Show more</button>` : "");
    }
  }

  document.querySelectorAll(".wt-filters .chip[data-filter]").forEach((b) => b.classList.toggle("selected", !!state[b.dataset.filter]));
  document.getElementById("wt-maker").value = state.maker;
  const q = document.getElementById("wt-q");
  if (document.activeElement !== q) q.value = state.q || (state.device ? deviceName(state.device) : "");
}

function renderOlder() {
  const box = document.getElementById("wt-older");
  // Picking a square in the grid is about pairs of kinds: these have no partner.
  const list = state.from || state.to ? [] : filterOlder(OLDER, state);
  box.hidden = !list.length;
  if (!list.length) return;
  document.getElementById("wt-older-list").innerHTML = list
    .map(
      (t) => `<li><span class="chip-ev ${KIND_CHIP[t.kind]}">${esc(KIND_TEXT[t.kind])}</span>
        <a href="${esc(deviceUrl(t.manufacturer, t.model))}">${esc(deviceName(t))}</a>
        <span class="muted">${t.mode === "group" ? "through a group" : "direct binding"}: ${esc(t.text)}${t.homes ? `, from ${plural(t.homes, "home")}` : ""}</span></li>`
    )
    .join("");
}

function render() {
  writeUrl();
  renderGrid();
  renderMakerGrid();
  renderList();
  renderOlder();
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
  // "works with…" anywhere on the page drills down to that device.
  const drill = (ev) => {
    const b = ev.target.closest("[data-device-model]");
    if (!b) return false;
    state.device = { manufacturer: b.dataset.deviceM, model: b.dataset.deviceModel };
    state.q = "";
    state.from = state.to = "";
    state.shown = PAGE;
    render();
    document.getElementById("wt-list-section").scrollIntoView({ behavior: "smooth", block: "start" });
    return true;
  };
  document.getElementById("wt-friendly").addEventListener("click", drill);
  document.getElementById("wt-suggest").addEventListener("click", drill);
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
    if (drill(ev)) return;
    if (ev.target.id !== "wt-more") return;
    state.shown += PAGE;
    renderList();
  });
  document.getElementById("wt-count").addEventListener("click", (ev) => {
    if (ev.target.id !== "wt-all") return;
    state.device = null;
    state.shown = PAGE;
    render();
  });
}

async function main() {
  readUrl();
  wire();
  try {
    const res = await fetch(PAIRS_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const doc = await res.json();
    PAIRS = doc.pairs || [];
    TECH_PAIRS = doc.technical_pairs || [];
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
  try {
    const formats = await fetch(`https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/firmware-formats.json`, { cache: "no-store" }).then((r) =>
      r.ok ? r.json() : null
    );
    READ_FW = firmwareReader(formats, formatName);
  } catch (e) {
    READ_FW = null;
  }
  try {
    OLDER = olderTests(await fetchBehaviour());
  } catch (e) {
    OLDER = [];
  }
  const makers = [...new Set([...PAIRS.flatMap((p) => [p.source.manufacturer, p.target.manufacturer]), ...OLDER.map((t) => t.manufacturer)].filter(Boolean))].sort((a, b) =>
    a.localeCompare(b)
  );
  document.getElementById("wt-maker").insertAdjacentHTML("beforeend", makers.map((m) => `<option>${esc(m)}</option>`).join(""));
  const models = new Set(PAIRS.flatMap((p) => [p.source.key, p.target.key]));
  // Unique pairs of models, as in the grid and the list (UAT 28).
  const groupsAll = groupPairs(PAIRS);
  const works = groupsAll.filter((g) => g.modes.some((m) => pairKind(m) === "good")).length;
  const proven = groupsAll.filter((g) => g.modes.some((m) => isProven(m))).length;
  document.getElementById("stats").textContent = `${plural(groupsAll.length, "pair")} of devices bound together, across ${plural(models.size, "model")}: ${works} work${
    works === 1 ? "s" : ""
  }, ${proven} of them proven in ${PROVEN_HOMES} or more homes.${
    TECH_PAIRS.length ? ` Not counted: ${plural(TECH_PAIRS.length, "technical binding")} (Identify and similar), which don't control anything.` : ""
  }`;
  renderFriendly();
  render();
}

main();
