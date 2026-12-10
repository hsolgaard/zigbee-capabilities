// -----------------------------------------------------------------------
// zigbee-capabilities standalone site - the browser-facing half.
// -----------------------------------------------------------------------
// Everything data-related here comes from capexplorer.js (copied verbatim
// from the ZHA Bindings Manager card's own src/ by build.js - see that
// repo for the source of truth). This file is the part that's genuinely
// new: plain-DOM rendering, since none of card.js's shadow-DOM/dialog
// machinery applies to a normal webpage. No "Explore my devices" mode
// here either - there's no Home Assistant instance to cross-reference
// against on a public site, so Search and Compare (plus the same
// Interesting Discoveries panel) are the whole product.
import {
  fetchCapabilityIndex,
  newestSubmission,
  fetchUnknownCapabilities,
  searchIndex,
  groupSearchResultsByDevice,
  groupCapabilitiesByOutcome,
  firmwareVersions,
  diffFirmware,
  confidenceStars,
  deviceOverview,
  CAPABILITY_ROLE_LABEL,
  CAPABILITY_ROLE_EXPLANATION,
  scansOf,
} from "./capexplorer.js?v=2026.12.10c";
import { makeCtx, cardRows, cardStatus, buildRows, chip, TYPE_FILTERS, typeGroup } from "./capabilities.js?v=2026.12.10c";
import { deviceImageUrl, CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2026.12.10c";
import { fetchQuestions, fetchAnswersDoc, summaryLines, answerCountsText, deviceKey, ISSUE_FORM_URL } from "./device-answers.js?v=2026.12.10c";
import { fetchBehaviour, fetchKnownIssues, bindingTestsHtml, knownIssuesPanelHtml, deviceKeyOf } from "./issues-data.js?v=2026.12.10c";
import { evidenceCounts, ownerRating, ownerRatingHtml, deviceUrl, totalScans, countsLinksHtml, problemsHtml } from "./evidence.js?v=2026.12.10c";

// Binding tests (data/behaviour.json) and known issues
// (data/known-issues.json): what people saw when they used the device.
// Loaded after the index, like the answers; the page works without them.
let BEHAVIOUR = {};
// Product names from Zigbee2MQTT's definitions ("Hue dimmer switch"), by
// device key (data/device-names.json), so devices are found by name.
let NAMES = {};
// One product reported under two model strings (UAT 18): alias key -> the
// device key its results are counted under.
let SAME_AS = {};
let KNOWN = {};

// Device answers (data/questions.json + data/answers.json): how a device
// behaves in real use, per firmware and use. Loaded after the index and
// shown read-only on each device card; never part of the confidence rating.
let QUESTIONS = null;
let ANSWERS = {};

function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function formatDate(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

// ---- Generic Tuya grouping (website-only display/filter convenience) ----
// Tuya modules get reused verbatim across dozens of unrelated rebrands: the
// underscore-prefixed manufacturer string ZHA/Z2M actually see (e.g.
// "_TZ3000_46t1rvdu") is an internal Tuya production code, not a name
// anyone recognizes as their own device. This is display/filter-layer
// only - deliberately does NOT touch capexplorer.js (the card's own
// shared, copied-verbatim source of truth) or the underlying manufacturer
// data anywhere: matching, dedup, and submissions all still need the raw
// string exactly as scanned. See AMBIGUOUS_TUYA_MODELS in
// capexplorer-constants.js for the same "same numbers, different real
// products" problem already accepted for device photos.
const GENERIC_TUYA_LABEL = "Generic Tuya";
const TUYA_MANUFACTURER_PATTERN = /^_T[A-Z0-9]+_/i;
function isGenericTuyaManufacturer(m) {
  return TUYA_MANUFACTURER_PATTERN.test(String(m || ""));
}
// For headings/labels - keeps the raw code visible (still searchable,
// still unambiguous) while giving casual readers context.
function manufacturerDisplayLabel(m) {
  if (!m) return "-";
  return isGenericTuyaManufacturer(m) ? `${GENERIC_TUYA_LABEL} (${m})` : m;
}

let INDEX = [];
const search = { manufacturer: "", model: "", cluster: "", command: "", attribute: "", firmware: "" };
const expandedDevices = new Set(); // keys are `${manufacturer_slug}|${model_slug}`
const compare = { manufacturer: "", model: "", firmwareA: "", firmwareB: "" };

// ---- Device photos ----
// Persisted opt-out, matching the ZHA Bindings Manager card's own "Show
// device photo" toggle (same key naming convention as capexplorer.js's
// index cache) - the photos themselves come from zigbee2mqtt.io, so this
// is both a bandwidth and a privacy-posture choice, not just cosmetic.
const SHOW_PHOTOS_KEY = "zha-capability-explorer:show-photos";
function loadShowPhotos() {
  try {
    const raw = localStorage.getItem(SHOW_PHOTOS_KEY);
    return raw === null ? true : raw === "1";
  } catch (e) {
    return true;
  }
}
function saveShowPhotos(value) {
  try {
    localStorage.setItem(SHOW_PHOTOS_KEY, value ? "1" : "0");
  } catch (e) {
    /* ignore quota/availability errors - this is a nice-to-have, not required */
  }
}
let showPhotos = loadShowPhotos();

// Renders either the device's photo or a generic fallback shape - never a
// broken-image glyph. Failed loads are caught by a single delegated
// 'error' listener (see buildSearch) rather than an inline onerror
// attribute, so this stays plain string templating like the rest of the
// file.
function devicePhotoHtml(model) {
  if (!showPhotos) return "";
  const url = deviceImageUrl(model);
  if (!url) return `<div class="device-photo-fallback" aria-hidden="true"></div>`;
  return `<img class="device-photo" src="${escapeHtml(url)}" alt="" loading="lazy">`;
}

async function init() {
  const statsEl = document.getElementById("stats");
  try {
    INDEX = await fetchCapabilityIndex();
  } catch (err) {
    statsEl.textContent = `Couldn't load the community database: ${err.message || err}. Try reloading.`;
    return;
  }

  const uniqueDevices = new Set(INDEX.map((e) => `${e.manufacturer_slug}|${e.model_slug}`));
  const newest = newestSubmission(INDEX);
  if (statsEl) statsEl.textContent = `${uniqueDevices.size} devices from ${totalScans(INDEX)} community scans.${newest ? ` Newest scan: ${newest}.` : ""}`;

  const photoToggle = document.getElementById("show-photos-toggle");
  if (photoToggle) {
    photoToggle.checked = showPhotos;
    photoToggle.addEventListener("change", () => {
      showPhotos = photoToggle.checked;
      saveShowPhotos(showPhotos);
      runSearch();
    });
  }

  const deepLinked = applyDeepLinkFromQueryString();
  bindExplorerControls();
  buildSearch();
  if (deepLinked) {
    syncSearchSelects();
    const advanced = document.querySelector(".advanced-filters");
    if (advanced) advanced.open = true;
  }
  buildCompare();
  openCompareFromHash();
  Promise.all([fetchQuestions(), fetchAnswersDoc()])
    .then(([q, a]) => {
      QUESTIONS = q;
      ANSWERS = a || {};
      INFO = new Map();
      runSearch();
    })
    .catch(() => {}); // answers are extra: the page works without them
  Promise.all([
    fetchBehaviour().catch(() => ({})),
    fetchKnownIssues().catch(() => ({ devices: {} })),
    fetch(`https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/device-names.json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({})),
  ]).then(([b, k, n]) => {
    BEHAVIOUR = b || {};
    KNOWN = (k && k.devices) || {};
    NAMES = (n && n.names) || {};
    SAME_AS = (n && n.same_as) || {};
    makerWords.cache = null;
    INFO = new Map();
    runSearch();
  });
  renderUnknowns(); // fire-and-forget - its own small section, shouldn't block the rest of the page
}

// Lets an external caller (currently: the ZHA Bindings Manager card's
// Capability Explorer tab - see zha-binding-map-card.js's
// _capExpWebsiteUrl()) deep-link straight to one device's search result
// instead of just the site root, via ?manufacturer=&model=. Sets the raw
// values into `search` before buildSearch()'s own runSearch() call picks
// them up, so the very first render already shows the right device - no
// exact-option match required, since searchIndex()'s manufacturer/model
// facets are substring matches, not select-option equality (this also
// means a raw Tuya manufacturer string like "_TZ3000_xxxx" still filters
// correctly even though the dropdown itself only ever offers "Generic
// Tuya" as an option for that family - see facetValues()/runSearch()).
function applyDeepLinkFromQueryString() {
  const params = new URLSearchParams(window.location.search);
  const manufacturer = params.get("manufacturer");
  const model = params.get("model");
  const cluster = params.get("cluster");
  if (params.get("q")) explorer.query = params.get("q");
  if (params.get("need") && NEEDS[params.get("need")]) explorer.need = params.get("need");
  if (["working", "untested", "conflicting"].includes(params.get("evidence"))) explorer.evidence = params.get("evidence");
  if (TYPE_FILTERS.some(([id]) => id === params.get("type"))) explorer.type = params.get("type");
  if (!manufacturer && !model && !cluster) return false;
  if (manufacturer) search.manufacturer = manufacturer;
  if (model) search.model = model;
  if (cluster) search.cluster = cluster;
  return true;
}

// ---- Unidentified capabilities (the "known unknowns" tracker) ----
function totalSeen(row) {
  return (row.seen_on || []).reduce((sum, s) => sum + (s.count || 0), 0);
}

function unknownsTableHtml(rows, kind) {
  return `<div class="table-scroll"><table>
    <thead><tr><th>${kind === "cluster" ? "Cluster" : "Cluster / Attribute"}</th><th>Seen on</th><th>Times seen</th></tr></thead>
    <tbody>${rows
      .map((r) => {
        const idLabel =
          kind === "cluster" ? escapeHtml(r.id_hex) : `${escapeHtml(r.cluster_id_hex)} / ${escapeHtml(r.id_hex)}`;
        const seenOn = (r.seen_on || [])
          .map((s) => escapeHtml(`${s.manufacturer || "unknown"} ${s.model || "unknown"}`))
          .join(", ");
        return `<tr><td>${idLabel}</td><td>${seenOn}</td><td>${totalSeen(r)}</td></tr>`;
      })
      .join("")}</tbody>
  </table></div>`;
}

async function renderUnknowns() {
  const el = document.getElementById("unknowns-body");
  if (!el) return;
  let data;
  try {
    data = await fetchUnknownCapabilities();
  } catch (err) {
    el.innerHTML = `<p class="muted">Couldn't load this list right now (${escapeHtml(err.message || String(err))}).</p>`;
    return;
  }
  const clusters = data.unresolved_clusters || [];
  const attrs = data.unresolved_attributes || [];
  if (!clusters.length && !attrs.length) {
    el.innerHTML = `<p class="muted">Nothing unidentified right now - every manufacturer-specific cluster and attribute seen so far has a name.</p>`;
    return;
  }
  el.innerHTML = `
    ${clusters.length ? `<h3 class="unknowns-subhead">Clusters (${clusters.length})</h3>${unknownsTableHtml(clusters, "cluster")}` : ""}
    ${attrs.length ? `<h3 class="unknowns-subhead">Attributes (${attrs.length})</h3>${unknownsTableHtml(attrs, "attribute")}` : ""}
    ${data.generated_at ? `<p class="hint muted">Generated ${escapeHtml(formatDate(data.generated_at))} from the current database.</p>` : ""}
  `;
}

// ---- Search ----
const SEARCH_FIELDS = ["manufacturer", "model", "cluster", "command", "attribute", "firmware"];

function facetValues(field) {
  const set = new Set();
  if (field === "manufacturer") {
    let hasGenericTuya = false;
    INDEX.forEach((e) => {
      if (!e.manufacturer) return;
      if (isGenericTuyaManufacturer(e.manufacturer)) hasGenericTuya = true;
      else set.add(e.manufacturer);
    });
    // One "Generic Tuya" entry stands in for every _TZ.../_TY... code so
    // the dropdown isn't dominated by strings nobody recognizes - see
    // runSearch() for how selecting it expands back to all of them.
    if (hasGenericTuya) set.add(GENERIC_TUYA_LABEL);
  } else if (field === "model") INDEX.forEach((e) => e.model && set.add(e.model));
  else if (field === "firmware") INDEX.forEach((e) => set.add(e.firmware || "unknown"));
  else if (field === "cluster") {
    INDEX.forEach((e) => Object.values(e.clusters || {}).forEach((c) => c.name && set.add(c.name)));
  } else if (field === "command") {
    INDEX.forEach((e) =>
      Object.values(e.clusters || {}).forEach((c) =>
        (c.commands_received || []).forEach((row) => {
          if (row.present === true && row.name) set.add(row.name);
        })
      )
    );
  } else if (field === "attribute") {
    INDEX.forEach((e) =>
      Object.values(e.clusters || {}).forEach((c) =>
        (c.attributes_confirmed || []).forEach((a) => {
          if (a.name) set.add(a.name);
        })
      )
    );
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

// ---- What do you need it to do? ----
// Each choice checks one direction: a device that SENDS a command can
// control other devices; a device that RECEIVES it can be controlled.
// Scans record both lists per endpoint (out_clusters / in_clusters).
const NEED_GROUPS = [
  {
    category: "Controls other devices",
    help: "It sends commands to lights, plugs or blinds, for example a remote or a wall switch.",
    needs: [
      ["sends-onoff", "Direct on/off control", "out", "0x0006"],
      ["sends-level", "Direct dimming", "out", "0x0008"],
      ["sends-colour", "Direct colour control", "out", "0x0300"],
      ["sends-scene", "Recalls scenes", "out", "0x0005"],
      ["sends-blind", "Opens and closes blinds", "out", "0x0102"],
    ],
  },
  {
    category: "Can be controlled",
    help: "Other devices or Home Assistant can switch, dim or colour it, for example a light or a plug.",
    needs: [
      ["gets-onoff", "Can be switched on and off", "in", "0x0006"],
      ["gets-level", "Can be dimmed", "in", "0x0008"],
      ["gets-colour", "Colour control", "in", "0x0300"],
      ["gets-group", "Can be controlled through a group", "in", "0x0004"],
      ["gets-blind", "Blind or curtain motor", "in", "0x0102"],
    ],
  },
  {
    category: "Senses",
    help: "It reports what it measures.",
    needs: [
      ["motion", "Motion or presence", "in", "0x0406"],
      ["light", "Light level sensing", "in", "0x0400"],
      ["security", "Security and contact sensing", "in", "0x0500"],
      ["temperature", "Temperature", "in", "0x0402"],
      ["humidity", "Humidity", "in", "0x0405"],
      ["energy", "Energy monitoring", "in", ["0x0702", "0x0b04"]],
    ],
  },
  {
    category: "Other",
    needs: [["ota", "Firmware update support", "out", "0x0019"]],
  },
];
const NEEDS = {};
NEED_GROUPS.forEach((g) => g.needs.forEach(([id, label, dir, cluster]) => (NEEDS[id] = { id, label, dir, clusters: [].concat(cluster) })));

const EVIDENCE_FILTERS = [
  ["", "Any evidence"],
  ["working", "Shown to work in homes"],
  ["untested", "Declared, not tested yet"],
  ["conflicting", "Mixed or conflicting results"],
];

const VIEW_KEY = "zha-capability-explorer:view";
const PAGE = 25;
const explorer = {
  query: "",
  need: "",
  type: "",
  evidence: "",
  limit: PAGE,
  view: (() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "cards" ? "cards" : "list";
    } catch (e) {
      return "list";
    }
  })(),
};

function entryHasNeed(e, need) {
  const list = e[`${need.dir}_clusters`] || [];
  return need.clusters.some((c) => list.includes(c));
}

function renderNeedChips() {
  const el = document.getElementById("search-examples");
  if (!el) return;
  el.innerHTML = NEED_GROUPS.map(
    (g) => `
      <div class="search-example-group">
        <div class="search-example-category">${escapeHtml(g.category)}${g.help ? ` <span class="muted">${escapeHtml(g.help)}</span>` : ""}</div>
        <div class="chip-row">
          ${g.needs
            .map(([id, label]) => `<button type="button" class="chip${explorer.need === id ? " selected" : ""}" aria-pressed="${explorer.need === id}" data-need="${id}">${escapeHtml(label)}</button>`)
            .join("")}
        </div>
      </div>`
  ).join("");
  el.querySelectorAll(".chip").forEach((btn) =>
    btn.addEventListener("click", () => {
      explorer.need = explorer.need === btn.dataset.need ? "" : btn.dataset.need;
      explorer.limit = PAGE;
      renderNeedChips();
      runSearch();
    })
  );
}

function bindExplorerControls() {
  const q = document.getElementById("q");
  if (q) {
    q.value = explorer.query;
    q.addEventListener("input", () => {
      explorer.query = q.value;
      explorer.limit = PAGE;
      runSearch();
    });
  }
  const ev = document.getElementById("evidence-filter");
  if (ev) {
    ev.innerHTML = EVIDENCE_FILTERS.map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join("");
    ev.value = explorer.evidence;
    ev.addEventListener("change", () => {
      explorer.evidence = ev.value;
      explorer.limit = PAGE;
      runSearch();
    });
  }
  document.querySelectorAll("[data-view]").forEach((b) =>
    b.addEventListener("click", () => {
      explorer.view = b.dataset.view;
      try {
        localStorage.setItem(VIEW_KEY, explorer.view);
      } catch (e) {
        /* not essential */
      }
      runSearch();
    })
  );
  const ty = document.getElementById("type-filter");
  if (ty) {
    ty.innerHTML = `<option value="">Any kind</option>` + TYPE_FILTERS.map(([id, l]) => `<option value="${id}">${escapeHtml(l)}</option>`).join("");
    ty.value = explorer.type;
    ty.addEventListener("change", () => {
      explorer.type = ty.value;
      explorer.limit = PAGE;
      runSearch();
    });
  }
  const more = document.getElementById("load-more");
  if (more)
    more.addEventListener("click", () => {
      explorer.limit += PAGE;
      runSearch();
    });
  const clear = document.getElementById("clear-filters");
  if (clear)
    clear.addEventListener("click", () => {
      explorer.query = "";
      explorer.need = "";
      explorer.evidence = "";
      explorer.type = "";
      if (ty) ty.value = "";
      explorer.limit = PAGE;
      SEARCH_FIELDS.forEach((f) => (search[f] = ""));
      if (q) q.value = "";
      if (ev) ev.value = "";
      syncSearchSelects();
      renderNeedChips();
      runSearch();
    });
}

function buildSearch() {
  renderNeedChips();

  SEARCH_FIELDS.forEach((field) => {
    const select = document.getElementById(`f-${field}`);
    if (!select) return;
    const opts = facetValues(field);
    const placeholder = { manufacturer: "All manufacturers", model: "All models", cluster: "All clusters",
      command: "All commands", attribute: "All attributes", firmware: "All firmware" }[field];
    select.innerHTML =
      `<option value="">${escapeHtml(placeholder)}</option>` +
      opts.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
    select.addEventListener("change", (e) => {
      search[field] = e.target.value;
      explorer.limit = PAGE;
      runSearch();
    });
  });

  document.getElementById("results-body").addEventListener("click", (e) => {
    const toggle = e.target.closest(".techtoggle");
    if (!toggle) return;
    const key = toggle.dataset.key;
    if (expandedDevices.has(key)) expandedDevices.delete(key);
    else expandedDevices.add(key);
    runSearch();
  });

  // A failed device photo (zigbee2mqtt.io doesn't have an image for this
  // exact model, network hiccup, etc.) swaps in the same generic fallback
  // shape used when no photo was attempted at all - never a broken-image
  // glyph. 'error' doesn't bubble, so this listens in the capture phase
  // instead of delegating normally.
  document.getElementById("results-body").addEventListener(
    "error",
    (e) => {
      const img = e.target.closest("img.device-photo");
      if (!img) return;
      const fallback = document.createElement("div");
      fallback.className = "device-photo-fallback";
      fallback.setAttribute("aria-hidden", "true");
      img.replaceWith(fallback);
    },
    true
  );

  runSearch();
}

function syncSearchSelects() {
  SEARCH_FIELDS.forEach((f) => {
    const select = document.getElementById(`f-${f}`);
    if (select) select.value = search[f];
  });
}

// ---- Results ----
// Everything a row needs about one device, worked out once per data load.
let INFO = new Map();
function deviceInfo(r) {
  const key = deviceKeyOf(r);
  if (INFO.has(key)) return INFO.get(key);
  const answerDoc = ANSWERS[key];
  const behaviour = BEHAVIOUR[key];
  const ctx = makeCtx({ manufacturer: r.manufacturer, model: r.model, entries: r.entries, answerDoc, behaviour, Q: QUESTIONS });
  const rows = buildRows(ctx);
  const c = evidenceCounts({ entries: r.entries, behaviour, answers: answerDoc });
  const tested = rows.filter((x) => !x.tested.untested);
  let evidence = "";
  if (c.conflicting || tested.some((x) => x.tested.kind === "warn")) evidence = "conflicting";
  else if (tested.some((x) => x.tested.kind === "good")) evidence = "working";
  else if (!c.tests && !c.reports) evidence = "untested";
  const capText = groupCapabilitiesByOutcome(r.entries).map((g) => g.label).join(" ");
  const info = {
    key,
    ctx,
    c,
    evidence,
    top: cardRows(ctx, 3),
    rating: ownerRating(answerDoc),
    haystack: {
      name: String(NAMES[key] || "").toLowerCase(),
      model: String(r.model || "").toLowerCase(),
      modelCompact: String(r.model || "").toLowerCase().replace(/[^a-z0-9]/g, ""),
      maker: manufacturerDisplayLabel(r.manufacturer).toLowerCase(),
      type: String(ctx.typeLabel || "").toLowerCase(),
      caps: `${rows.map((x) => x.need).join(" ")} ${capText}`.toLowerCase(),
    },
  };
  INFO.set(key, info);
  return info;
}

// Ways people write the same thing: "3-gang", "3 gang" and "three-channel".
const NUMBER_WORDS = ["", "one", "two", "three", "four", "five", "six"];
function alternatives(t) {
  const m = t.match(/^(\d)[- ]?(gang|channel|button|way)s?$/);
  if (m) return [t, `${m[1]}-${m[2]}`, `${NUMBER_WORDS[+m[1]]}-${m[2]}`, `${NUMBER_WORDS[+m[1]]} ${m[2]}`, `${NUMBER_WORDS[+m[1]]}-channel`, `${m[1]}c`, `${m[1]} channel`];
  return [t];
}

// A word of a manufacturer's name ("sonoff", "ikea", "philips") filters:
// typing a brand means that brand only (UAT 16).
function makerWords() {
  if (makerWords.cache) return makerWords.cache;
  const words = new Set();
  for (const e of INDEX) {
    if (/^_T[ZY]/.test(e.manufacturer || "")) continue;
    for (const w of manufacturerDisplayLabel(e.manufacturer).toLowerCase().split(/[^a-z0-9]+/)) {
      if (w.length >= 3 && !["the", "and", "ltd", "inc", "gmbh", "products", "generic"].includes(w)) words.add(w);
    }
  }
  for (const b of Object.values(BEHAVIOUR)) {
    for (const w of manufacturerDisplayLabel(b.manufacturer || "").toLowerCase().split(/[^a-z0-9]+/)) if (w.length >= 3) words.add(w);
  }
  return (makerWords.cache = words);
}

// Everyday words around a search, never part of a device's name or kind.
const FILLER = new Set(
  "a an the find me show i im i'm want need looking look for search searching get buy which what that can could would should is are to of in on at with my some any good best cheap please device devices one something thing works work".split(
    " "
  )
);

// How well a device matches the words typed. 0 means not every word matched.
function relevance(info, terms) {
  const h = info.haystack;
  const brands = makerWords();
  let score = 0;
  for (const term of terms) {
    if (brands.has(term)) {
      if (!h.maker.includes(term)) return 0;
      score += 25;
      continue;
    }
    let best = 0;
    for (const t of alternatives(term)) {
      let s = 0;
      // Model codes match whatever the spacing or punctuation (UAT 18):
      // "zbm53c", "ZBM5 3C" and "zbm5-3c" all find the ZBM5-3C-80/86.
      const ct = t.replace(/[^a-z0-9]/g, "");
      if (h.model === t || (ct && h.modelCompact === ct)) s = 100;
      else if (h.model.startsWith(t) || (ct.length >= 3 && h.modelCompact.startsWith(ct))) s = 60;
      else if (h.model.includes(t) || (ct.length >= 3 && h.modelCompact.includes(ct))) s = 40;
      else if (h.name.includes(t)) s = 35;
      else if (h.maker.includes(t)) s = 25;
      else if (h.type.includes(t)) s = 15;
      else if (h.caps.includes(t)) s = 10;
      best = Math.max(best, s);
    }
    if (!best) return 0;
    score += best;
  }
  return score;
}

/** Devices with binding results or owner answers but no scan yet, so the
 *  search finds them too (UAT 16): { manufacturer, model, ..., entries: [] }. */
function evidenceOnlyDevices(scanned) {
  const out = [];
  const seen = new Set(scanned);
  for (const src of [BEHAVIOUR, ANSWERS]) {
    for (const [key, v] of Object.entries(src || {})) {
      if (seen.has(key) || !v || !v.manufacturer || !v.model) continue;
      seen.add(key);
      const [manufacturerSlug, modelSlug] = key.split("/");
      out.push({ manufacturerSlug, modelSlug, manufacturer: v.manufacturer, model: v.model, entries: [], evidenceOnly: true });
    }
  }
  return out;
}

const evidenceVolume = (c) => c.scans + 2 * c.tests + 2 * c.reports;

function writeUrl() {
  const p = new URLSearchParams(window.location.search);
  [["q", explorer.query.trim()], ["type", explorer.type], ["need", explorer.need], ["evidence", explorer.evidence]].forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
  const qs = p.toString();
  history.replaceState(null, "", `${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`);
}

function runSearch() {
  const resultsEl = document.getElementById("results-body");
  const countEl = document.getElementById("search-count");
  const moreEl = document.getElementById("load-more");
  if (!resultsEl) return;
  // "Generic Tuya" isn't a real manufacturer string any entry actually
  // has, so it can't go through capexplorer.js's own (shared, untouched)
  // substring match - ask it for everything else, then expand the
  // sentinel back out to every _TZ/_TY entry here instead.
  const isGenericTuyaFilter = search.manufacturer === GENERIC_TUYA_LABEL;
  const need = NEEDS[explorer.need];
  const matched = searchIndex(INDEX, isGenericTuyaFilter ? { ...search, manufacturer: "" } : search)
    .filter((e) => !isGenericTuyaFilter || isGenericTuyaManufacturer(e.manufacturer))
    .filter((e) => !need || entryHasNeed(e, need));
  const grouped = groupSearchResultsByDevice(matched, INDEX);
  // Devices without a scan can only match a plain search: the advanced
  // filters and "what it needs to do" are about what scans show.
  const plain = !need && !SEARCH_FIELDS.some((f) => search[f]);
  const extra = plain ? evidenceOnlyDevices(new Set(groupSearchResultsByDevice(INDEX, INDEX).map((r) => deviceKeyOf(r)))) : [];
  let devices = [...grouped, ...extra].map((r) => ({ r, info: deviceInfo(r) }));
  // Show a product once: drop the other name when its main one is listed.
  const listed = new Set(devices.map((d) => d.info.key));
  devices = devices.filter((d) => !(SAME_AS[d.info.key] && listed.has(SAME_AS[d.info.key])));
  if (explorer.evidence) devices = devices.filter((d) => d.info.evidence === explorer.evidence);
  if (explorer.type) devices = devices.filter((d) => typeGroup(d.info.ctx.typeLabel) === explorer.type);
  // Words people type around what they want ("find an IKEA remote", "I
  // need a dimmer for my hallway") aren't part of any device: they're left
  // out, and so is any other word no device matches at all, as long as one
  // word still does (UAT 17). Otherwise one extra word gave no results.
  const typed = explorer.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let terms = typed.filter((t) => !FILLER.has(t));
  const ignored = typed.filter((t) => FILLER.has(t));
  // Typed with a space inside a model code ("RWL 021", "SNZB 01M"): try the
  // words joined first.
  if (terms.length > 1) {
    const joined = terms.join("");
    const all0 = [...grouped, ...extra].map((r) => deviceInfo(r));
    if (all0.some((info) => info.haystack.modelCompact.includes(joined.replace(/[^a-z0-9]/g, "")))) terms = [joined];
  }
  if (terms.length > 1) {
    const all = [...grouped, ...extra].map((r) => deviceInfo(r));
    const useful = terms.filter((t) => all.some((info) => relevance(info, [t]) > 0));
    if (useful.length) {
      ignored.push(...terms.filter((t) => !useful.includes(t)));
      terms = useful;
    }
  }
  if (terms.length) {
    devices = devices
      .map((d) => ({ ...d, score: relevance(d.info, terms) }))
      .filter((d) => d.score > 0)
      .sort((a, b) => b.score - a.score || evidenceVolume(b.info.c) - evidenceVolume(a.info.c));
  } else {
    devices.sort((a, b) => evidenceVolume(b.info.c) - evidenceVolume(a.info.c));
  }
  writeUrl();
  document.querySelectorAll("[data-view]").forEach((b) => {
    b.classList.toggle("selected", b.dataset.view === explorer.view);
    b.setAttribute("aria-pressed", String(b.dataset.view === explorer.view));
  });
  resultsEl.className = `device-list view-${explorer.view}`;

  const filtersOn = terms.length || need || explorer.evidence || explorer.type || SEARCH_FIELDS.some((f) => search[f]);
  if (!devices.length) {
    countEl.textContent = "";
    if (moreEl) moreEl.hidden = true;
    resultsEl.innerHTML = `<div class="empty-search">
      <p>No device in the database matches this yet.</p>
      <p class="muted">That doesn't mean no device can do it: only that nobody has shared a scan that shows it.</p>
      <p>${filtersOn ? `<button type="button" class="btn" id="empty-clear">Clear the filters</button> ` : ""}<a class="btn" href="find.html">Answer a few questions instead</a> <a class="btn" href="contribute.html">Share a scan</a></p>
    </div>`;
    const b = document.getElementById("empty-clear");
    if (b) b.addEventListener("click", () => document.getElementById("clear-filters").click());
    return;
  }

  const shown = devices.slice(0, explorer.limit);
  const typeName = explorer.type ? TYPE_FILTERS.find(([id]) => id === explorer.type)[1].toLowerCase() : "";
  const what = [typeName ? `(${typeName})` : "", terms.length ? `matching "${explorer.query.trim()}"` : "", need ? `with ${need.label.toLowerCase()}` : "", explorer.evidence ? `(${EVIDENCE_FILTERS.find(([v]) => v === explorer.evidence)[1].toLowerCase()})` : ""].filter(Boolean).join(" ");
  countEl.textContent = `${devices.length} device${devices.length === 1 ? "" : "s"}${what ? ` ${what}` : ""}. ${terms.length ? "Best match first." : "Most evidence first."}${shown.length < devices.length ? ` Showing ${shown.length}.` : ""}`;
  const notUsed = ignored.filter((t) => !FILLER.has(t));
  if (notUsed.length) countEl.textContent += ` No device matched "${notUsed.join('", "')}", so ${notUsed.length === 1 ? "that word was" : "those words were"} left out.`;
  // Sent here by Find the right device when it recognised no capability.
  if (terms.length && new URLSearchParams(location.search).get("from") === "find") {
    countEl.textContent = `Nothing in your description matched something a device does, so these match its words: name, brand or kind. ${countEl.textContent}`;
  }
  if (moreEl) {
    moreEl.hidden = shown.length >= devices.length;
    moreEl.textContent = `Show ${Math.min(PAGE, devices.length - shown.length)} more (${devices.length - shown.length} not shown yet)`;
  }
  resultsEl.innerHTML = shown.map(({ r, info }) => deviceRowHtml(r, info)).join("");
}

function deviceRowHtml(r, info) {
  const url = deviceUrl(r.manufacturer, r.model);
  const caps = info.top.length
    ? `<ul class="xr-caps">${info.top
        .map((row) => {
          const st = cardStatus(row);
          return `<li><span class="xr-cap">${escapeHtml(row.need)}</span> ${chip(st.kind, st.text)}</li>`;
        })
        .join("")}</ul>`
    : `<p class="muted small">${r.evidenceOnly ? "Nobody has scanned it yet: see its page for binding results and owner answers." : "Its scans don't show any of the everyday capabilities yet."}</p>`;
  return `<article class="xr-row">
      ${devicePhotoHtml(r.model)}
      <div class="xr-main">
        <div class="xr-title"><a href="${escapeHtml(url)}">${escapeHtml(manufacturerDisplayLabel(r.manufacturer))} ${escapeHtml(r.model || "-")}</a>${info.ctx.typeLabel ? ` <span class="xr-type">${escapeHtml(info.ctx.typeLabel)}</span>` : ""}</div>
        ${NAMES[info.key] ? `<div class="muted small">${escapeHtml(NAMES[info.key])}</div>` : ""}
        ${caps}
      </div>
      <div class="xr-meta">
        <div class="xr-counts">${countsLinksHtml(info.c, url)}</div>
        ${ownerRatingHtml(info.rating)}
        ${problemsHtml(KNOWN[info.key], url)}
      </div>
    </article>`;
}

// ---- Compare firmware ----
// device.html links here with ?manufacturer=&model=#compare-section: open
// the panel with that device already picked.
function openCompareFromHash() {
  if (location.hash !== "#compare-section") return;
  const box = document.querySelector("#compare-section details");
  if (box) box.open = true;
  const p = new URLSearchParams(location.search);
  const pickOpt = (id, v) => {
    const sel = document.getElementById(id);
    if (!sel || !v) return;
    const opt = [...sel.options].find((o) => o.value === v);
    if (!opt) return;
    sel.value = v;
    sel.dispatchEvent(new Event("change"));
  };
  pickOpt("c-manufacturer", p.get("manufacturer"));
  pickOpt("c-model", p.get("model"));
  const sec = document.getElementById("compare-section");
  if (sec) sec.scrollIntoView({ block: "start" });
}

function buildCompare() {
  const manufacturers = [...new Set(INDEX.map((e) => e.manufacturer).filter(Boolean))].sort();
  const mSelect = document.getElementById("c-manufacturer");
  mSelect.innerHTML = `<option value="">Select…</option>` + manufacturers.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("");

  mSelect.addEventListener("change", (e) => {
    compare.manufacturer = e.target.value;
    compare.model = "";
    compare.firmwareA = "";
    compare.firmwareB = "";
    renderCompareModelOptions();
    renderCompareFirmwareOptions();
    renderCompareResult();
  });
  document.getElementById("c-model").addEventListener("change", (e) => {
    compare.model = e.target.value;
    compare.firmwareA = "";
    compare.firmwareB = "";
    renderCompareFirmwareOptions();
    renderCompareResult();
  });
  document.getElementById("c-fwa").addEventListener("change", (e) => {
    compare.firmwareA = e.target.value;
    renderCompareResult();
  });
  document.getElementById("c-fwb").addEventListener("change", (e) => {
    compare.firmwareB = e.target.value;
    renderCompareResult();
  });

  renderCompareModelOptions();
  renderCompareFirmwareOptions();
  renderCompareResult();
}

function renderCompareModelOptions() {
  const models = compare.manufacturer
    ? [...new Set(INDEX.filter((e) => e.manufacturer === compare.manufacturer).map((e) => e.model).filter(Boolean))].sort()
    : [];
  const select = document.getElementById("c-model");
  select.innerHTML = `<option value="">Select…</option>` + models.map((m) => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join("");
  select.value = compare.model;
  select.disabled = !compare.manufacturer;
}

function entriesForCompareModel() {
  return compare.manufacturer && compare.model
    ? INDEX.filter((e) => e.manufacturer === compare.manufacturer && e.model === compare.model)
    : [];
}

function renderCompareFirmwareOptions() {
  const entries = entriesForCompareModel();
  const fwOptions = firmwareVersions(entries).map((f) => (f === null ? "unknown" : f));
  ["c-fwa", "c-fwb"].forEach((id) => {
    const select = document.getElementById(id);
    select.innerHTML = `<option value="">Select…</option>` + fwOptions.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join("");
    select.value = id === "c-fwa" ? compare.firmwareA : compare.firmwareB;
    select.disabled = !entries.length;
  });
}

function pickEntry(entries, fw) {
  return entries
    .filter((e) => (e.firmware || "unknown") === fw)
    .sort((a, b) => Object.keys(b.clusters || {}).length - Object.keys(a.clusters || {}).length)[0];
}

function renderCompareResult() {
  const el = document.getElementById("compare-result");
  const entries = entriesForCompareModel();
  const entryA = compare.firmwareA ? pickEntry(entries, compare.firmwareA) : null;
  const entryB = compare.firmwareB ? pickEntry(entries, compare.firmwareB) : null;

  if (!entryA || !entryB) {
    el.innerHTML = `<p class="muted">Pick a manufacturer, model, and two firmware versions to compare.</p>`;
    return;
  }
  if (compare.firmwareA === compare.firmwareB) {
    el.innerHTML = `<p class="muted">Pick two different firmware versions to compare.</p>`;
    return;
  }

  const diff = diffFirmware(entryA, entryB);
  if (!diff.length) {
    el.innerHTML = `<p class="muted">No confirmed differences between these two firmware versions.</p>`;
    return;
  }

  el.innerHTML = diff
    .map((row) => {
      if (row.onlyIn) {
        return `<div class="diff-row">${escapeHtml(row.name)}: only confirmed on firmware ${escapeHtml(
          row.onlyIn === "A" ? compare.firmwareA : compare.firmwareB
        )}.</div>`;
      }
      const parts = [];
      if (row.addedCommands.length)
        parts.push(`<span class="diff-added">+ ${escapeHtml(row.addedCommands.join(", "))}</span>`);
      if (row.removedCommands.length)
        parts.push(`<span class="diff-removed">− ${escapeHtml(row.removedCommands.join(", "))}</span>`);
      row.attributeChanges.forEach((a) => {
        parts.push(
          `<span class="${a.change === "added" ? "diff-added" : "diff-removed"}">${
            a.change === "added" ? "+" : "−"
          } ${escapeHtml(a.name)} (attribute)</span>`
        );
      });
      return `<div class="diff-row"><strong>${escapeHtml(row.name)}</strong><br>${parts.join(" &nbsp; ")}</div>`;
    })
    .join("");
}

// Exported (not just called) so a test harness can `await` startup
// completing before asserting on rendered DOM - harmless in the browser,
// where nothing imports this module's exports.
export const ready = init();
