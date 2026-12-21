// The Discussions feed (UAT 20): every gathered thread, filtered to the
// device or pair the visitor came from (discussions.html?device=… or
// ?pair=a~b), with that filter shown and removable, plus category, source
// and "answered" filters. See discussions-data.js.

import { escapeHtml as esc } from "./issues-data.js?v=2026.12.21";
import { deviceUrl } from "./evidence.js?v=2026.12.21";
import { brandOf } from "./opportunities-data.js?v=2026.12.21";
import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2026.12.21";
import { fetchDiscussions, threadHtml, aboutPair, aboutDevice, askHtml, kindOf, isOld, checkedLine, whereToAskHtml, aboutDiscussionsHtml, externalSearchHtml, trackDiscussions, countEvent } from "./discussions-data.js?v=2026.12.21";

const PAGE = 40;
const qs = new URLSearchParams(location.search);
const state = {
  device: qs.get("device") || "",
  pair: (qs.get("pair") || "").split("~").filter(Boolean),
  together: qs.get("either") !== "1",
  cats: new Set((qs.get("cat") || "").split(",").filter(Boolean)),
  source: qs.get("source") || "",
  answered: qs.get("answered") === "1",
  q: qs.get("q") || "",
  // "relevant" is the default whenever there's something to be relevant to
  // (a device, pair, search or topic); otherwise latest activity (UAT 22).
  sort: ["relevant", "active", "replies", "created"].includes(qs.get("sort")) ? qs.get("sort") : null,
  kind: ["question", "request", "change"].includes(qs.get("kind")) ? qs.get("kind") : "question",
  older: qs.get("older") === "1",
  // A manufacturer's devices (UAT 26), from its page's "see all".
  maker: qs.get("m") || "",
  shown: PAGE,
};
if (state.pair.length !== 2) state.pair = [];

let DOC = null;
let BRANDS = {};
const makerOfKey = (k) => brandOf(k, ((DOC.models || {})[k] || [])[0], BRANDS);
const $ = (id) => document.getElementById(id);
const label = (k) => (DOC.labels || {})[k] || k;
const deviceLink = (k) => {
  const m = (DOC.models || {})[k];
  return m ? deviceUrl(m[0], m[1]) : `discussions.html?device=${encodeURIComponent(k)}`;
};
const shortName = (k) => {
  const m = (DOC.models || {})[k];
  return m ? `${m[0]} ${m[1]}` : label(k);
};

function writeUrl() {
  const p = new URLSearchParams();
  if (state.device) p.set("device", state.device);
  if (state.pair.length) p.set("pair", state.pair.join("~"));
  if (state.pair.length && !state.together) p.set("either", "1");
  if (state.cats.size) p.set("cat", [...state.cats].join(","));
  if (state.source) p.set("source", state.source);
  if (state.answered) p.set("answered", "1");
  if (state.q) p.set("q", state.q);
  if (state.sort) p.set("sort", state.sort);
  if (state.kind !== "question") p.set("kind", state.kind);
  if (state.older) p.set("older", "1");
  if (state.maker && !state.device && !state.pair.length) p.set("m", state.maker);
  history.replaceState(null, "", `${location.pathname}${p.toString() ? `?${p}` : ""}`);
}

/** Threads in the current context (device or pair), before the other filters. */
function inContext() {
  const kind = { kind: state.kind };
  if (state.pair.length) {
    const { asked, both, either } = aboutPair(DOC, ...state.pair, kind);
    return state.together ? asked.concat(both) : asked.concat(both, either);
  }
  if (state.device) return aboutDevice(DOC, state.device, kind);
  if (state.maker) return DOC.threads.filter((t) => kindOf(t) === state.kind && t.devices.some((k) => makerOfKey(k) === state.maker));
  return DOC.threads.filter((t) => kindOf(t) === state.kind);
}

function matches(t, { skipCats = false } = {}) {
  if (!state.older && isOld(t)) return false;
  if (!skipCats && state.cats.size && !t.categories.some((c) => state.cats.has(c))) return false;
  if (state.source && t.source !== state.source) return false;
  // Questions: an accepted answer. Support items: merged, or closed as done.
  if (state.answered && !(state.kind === "question" ? t.status === "answered" : ["merged", "done"].includes(t.status))) return false;
  if (state.q) {
    // Devices match by name, model and product codes (E2201 finds the
    // RODRET's threads), as well as the thread's title (UAT 23).
    const names = t.devices.map((k) => [label(k), ...((DOC.models || {})[k] || []), ...((DOC.aliases || {})[k] || [])].join(" "));
    const hay = `${t.title} ${t.where} ${names.join(" ")}`.toLowerCase();
    if (!state.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

function contextHtml() {
  if (state.pair.length) {
    const [a, b] = state.pair;
    return `<div class="disc-context">
      <span class="disc-filter-chip">About <strong>${esc(shortName(a))}</strong> with <strong>${esc(shortName(b))}</strong>
        <button type="button" class="disc-x" data-clear="context" aria-label="Show discussions about every device">✕</button></span>
      <label class="small"><input type="checkbox" id="disc-either" ${state.together ? "" : "checked"}> Include posts about either device on its own</label>
      <a class="small" href="pair.html?${esc(new URLSearchParams({ source: a, target: b }).toString())}">Back to the pair</a>
    </div>`;
  }
  if (state.device) {
    return `<div class="disc-context">
      <span class="disc-filter-chip">About <strong>${esc(label(state.device))}</strong>
        <button type="button" class="disc-x" data-clear="context" aria-label="Show discussions about every device">✕</button></span>
      <a class="small" href="${esc(deviceLink(state.device))}">Back to the device</a>
    </div>`;
  }
  if (state.maker) {
    return `<div class="disc-context">
      <span class="disc-filter-chip">About <strong>${esc(state.maker)}</strong> devices
        <button type="button" class="disc-x" data-clear="context" aria-label="Show discussions about every device">✕</button></span>
      <a class="small" href="manufacturers.html?m=${esc(encodeURIComponent(state.maker))}#discussions">Back to ${esc(state.maker)}</a>
    </div>`;
  }
  return "";
}

let lastCounted = null;
let countTimer = null;
const contextKeys = () => (state.pair.length ? [...state.pair] : state.device ? [state.device] : []);

/** The sort in use: chosen, or "relevant" when there's a device, pair, search or topic. */
function sortBy() {
  if (state.sort) return state.sort;
  return state.device || state.pair.length || state.q || state.cats.size ? "relevant" : "active";
}

/**
 * Relevance, roughly in this order (UAT 22): asked about this very pair,
 * names the device or pair in its title, matches the search words, has an
 * accepted answer, is about binding, then recent activity and replies. An
 * old thread with the answer beats a recent one without.
 */
function relevance(t) {
  let score = 0;
  const title = t.title.toLowerCase();
  const squash = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const named = (k) => {
    const m = (DOC.models || {})[k];
    const names = [m && m[1], ...((DOC.aliases || {})[k] || [])].filter(Boolean);
    return names.some((n) => squash(n).length >= 3 && squash(title).includes(squash(n)));
  };
  if (state.pair.length) {
    if (t.pairs.includes(state.pair.join("~"))) score += 100;
    else if (t.devices.includes(state.pair[0]) && t.devices.includes(state.pair[1])) score += 40;
    score += state.pair.filter(named).length * 15;
  } else if (state.device && named(state.device)) score += 30;
  if (state.q) score += state.q.toLowerCase().split(/\s+/).filter((w) => w && title.includes(w)).length * 20;
  if (t.status === "answered") score += 35;
  else if (t.status === "merged" || t.status === "done") score += 15;
  if (t.categories.includes("binding")) score += 10;
  const years = (Date.now() - Date.parse(t.active || 0)) / (365 * 864e5);
  score += Math.max(0, 15 - years * 5);
  score += Math.min(8, Math.log2((t.replies || 0) + 1) * 2);
  return score;
}

/** How many threads of a kind are in the current device or pair context. */
function countKind(kind) {
  const saved = state.kind;
  state.kind = kind;
  const n = inContext().filter((t) => state.older || !isOld(t)).length;
  state.kind = saved;
  return n;
}

function render() {
  const ctx = inContext();
  const hiddenOld = state.older ? 0 : ctx.filter((t) => isOld(t)).length;
  const forCounts = ctx.filter((t) => matches(t, { skipCats: true }));
  const counts = new Map();
  for (const t of forCounts) for (const c of t.categories) counts.set(c, (counts.get(c) || 0) + 1);
  const cats = (DOC.categories || []).filter((c) => counts.get(c.id) || state.cats.has(c.id));

  $("disc-filters").innerHTML = `
    ${contextHtml()}
    <div class="disc-kinds" role="group" aria-label="What to show"><span class="disc-row-label small muted">Show</span>
      ${(DOC.kinds || [{ id: "question", label: "Questions & problems" }])
        .map((k) => {
          const n = countKind(k.id);
          return `<button type="button" class="chip${state.kind === k.id ? " selected" : ""}" aria-pressed="${state.kind === k.id}" data-kind="${esc(k.id)}">${esc(k.label)} <span class="muted">${n}</span></button>`;
        })
        .join("")}
    </div>
    ${state.kind === "question" ? "" : `<p class="small muted">${state.kind === "change" ? "Code changes to how Zigbee2MQTT or ZHA support these devices." : "Requests on GitHub to support a device, or to add features for it."}</p>`}
    <div class="chip-row" role="group" aria-label="Topics"${state.kind === "question" ? "" : " hidden"}><span class="disc-row-label small muted">Topic</span>
      ${cats
        .map(
          (c) =>
            `<button type="button" class="chip${state.cats.has(c.id) ? " selected" : ""}" aria-pressed="${state.cats.has(c.id)}" data-cat="${esc(c.id)}">${esc(c.label)} <span class="muted">${counts.get(c.id) || 0}</span></button>`
        )
        .join("")}
    </div>
    <div class="filter-form">
      <input type="search" id="disc-q" placeholder="Search titles and devices" value="${esc(state.q)}" aria-label="Search titles and devices">
      <select id="disc-source" aria-label="Where">
        <option value="">Everywhere</option>
        <option value="ha_forum"${state.source === "ha_forum" ? " selected" : ""}>Home Assistant forum</option>
        <option value="github"${state.source === "github" ? " selected" : ""}>GitHub</option>
      </select>
      <select id="disc-sort" aria-label="Sort">
        <option value="relevant"${sortBy() === "relevant" ? " selected" : ""}>Most relevant</option>
        <option value="active"${sortBy() === "active" ? " selected" : ""}>Latest activity</option>
        <option value="replies"${sortBy() === "replies" ? " selected" : ""}>Most replies</option>
        <option value="created"${sortBy() === "created" ? " selected" : ""}>Newest</option>
      </select>
      <label class="small"><input type="checkbox" id="disc-answered" ${state.answered ? "checked" : ""}> ${state.kind === "question" ? "Answered only" : "Done only"}</label>
      <label class="small"><input type="checkbox" id="disc-older" ${state.older ? "checked" : ""}> Include older discussions${hiddenOld ? ` (${hiddenOld})` : ""}</label>
    </div>`;

  let list = ctx.filter((t) => matches(t));
  const by = { active: (t) => t.active, created: (t) => t.created };
  const sort = sortBy();
  list =
    sort === "relevant"
      ? [...list].sort((a, b) => relevance(b) - relevance(a) || String(b.active).localeCompare(String(a.active)))
      : [...list].sort((a, b) => (sort === "replies" ? b.replies - a.replies : String(by[sort](b)).localeCompare(String(by[sort](a)))));
  const shown = list.slice(0, state.shown);
  const ask = state.pair.length
    ? askHtml({ pair: state.pair, names: state.pair.map(shortName) })
    : state.device
    ? askHtml({ device: state.device, names: [shortName(state.device)] })
    : `<div class="disc-ask"><h3>Want to ask about a device?</h3><p class="small">Open its page, or a pair on <a href="works-together.html">Works together</a>, and use <em>Ask about this</em>: it starts a post on the forum you choose, with the devices filled in.</p></div>`;
  $("disc-body").innerHTML = `
    <p class="small muted">${
      list.length > shown.length ? `Showing ${shown.length} of ${list.length} matching` : `${list.length} matching`
    }${hiddenOld ? `; ${hiddenOld} older ${hiddenOld === 1 ? "one" : "ones"} hidden (<a href="#" data-older="1">show</a>)` : ""}. ${checkedLine(DOC)}</p>
    ${
      shown.length
        ? `<ul class="disc-list">${shown.map((t) => threadHtml(DOC, t, { withDevices: !state.device && !state.pair.length, deviceLink, context: contextKeys() })).join("")}</ul>`
        : `<p>Nothing matches.${state.cats.size || state.source || state.answered || state.q ? ` <a href="#" data-clear="filters">Clear the filters</a>` : ""}</p>`
    }
    ${list.length > shown.length ? `<p><button type="button" class="btn-secondary" id="disc-more">Show ${Math.min(PAGE, list.length - shown.length)} more</button></p>` : ""}
    ${externalSearchHtml(DOC, contextKeys(), state.q)}
    ${ask}
    ${whereToAskHtml()}`;
  // Searches are counted once each, after typing stops, and whether they
  // found anything; never what was searched for (UAT 24).
  if (state.q && state.q !== lastCounted) {
    clearTimeout(countTimer);
    const q = state.q;
    const found = list.length;
    countTimer = setTimeout(() => {
      if (state.q !== q || q === lastCounted) return;
      lastCounted = q;
      countEvent("search/feed");
      if (!found) countEvent("no-results/feed");
    }, 1500);
  }
  writeUrl();
}

function bind() {
  document.addEventListener("click", (e) => {
    const cat = e.target.closest("[data-cat]");
    if (cat) {
      const id = cat.dataset.cat;
      state.cats.has(id) ? state.cats.delete(id) : state.cats.add(id);
      state.shown = PAGE;
      return render();
    }
    if (e.target.closest("[data-older]")) {
      e.preventDefault();
      state.older = true;
      return render();
    }
    const kind = e.target.closest("[data-kind]");
    if (kind) {
      state.kind = kind.dataset.kind;
      state.cats.clear();
      state.answered = false;
      state.shown = PAGE;
      return render();
    }
    const clear = e.target.closest("[data-clear]");
    if (clear) {
      e.preventDefault();
      if (clear.dataset.clear === "context") {
        state.device = "";
        state.pair = [];
        state.maker = "";
      } else {
        state.cats.clear();
        state.source = "";
        state.answered = false;
        state.q = "";
      }
      state.shown = PAGE;
      return render();
    }
    if (e.target.id === "disc-more") {
      state.shown += PAGE;
      render();
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "disc-source") state.source = e.target.value;
    else if (e.target.id === "disc-sort") state.sort = e.target.value;
    else if (e.target.id === "disc-answered") state.answered = e.target.checked;
    else if (e.target.id === "disc-either") state.together = !e.target.checked;
    else if (e.target.id === "disc-older") state.older = e.target.checked;
    else return;
    state.shown = PAGE;
    render();
  });
  let timer = null;
  document.addEventListener("input", (e) => {
    if (e.target.id !== "disc-q") return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = e.target.value.trim();
      state.shown = PAGE;
      render();
      const box = $("disc-q");
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }, 250);
  });
}

(async () => {
  const [doc, names] = await Promise.all([
    fetchDiscussions(),
    fetch(`https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/device-names.json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);
  DOC = doc;
  BRANDS = (names && names.brands) || {};
  $("disc-filters").insertAdjacentHTML("beforebegin", aboutDiscussionsHtml(DOC));
  // A failed load is said as such, never as "no discussions" (UAT 22).
  if (DOC.failed) {
    // The direct searches still work without the data (UAT 24).
    $("disc-body").innerHTML = `<p>Discussions couldn't be loaded just now. Try again in a little while, or search the communities directly.</p>${externalSearchHtml(DOC, contextKeys(), state.q)}`;
    trackDiscussions("feed");
    return;
  }
  if (!DOC.threads.length) {
    $("disc-body").innerHTML = `<p>No discussions gathered yet. They're collected once a day.</p>`;
    return;
  }
  bind();
  trackDiscussions("feed");
  render();
})();
