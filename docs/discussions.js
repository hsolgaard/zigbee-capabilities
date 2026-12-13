// The Discussions feed (UAT 20): every gathered thread, filtered to the
// device or pair the visitor came from (discussions.html?device=… or
// ?pair=a~b), with that filter shown and removable, plus category, source
// and "answered" filters. See discussions-data.js.

import { escapeHtml as esc } from "./issues-data.js?v=2026.12.13";
import { deviceUrl } from "./evidence.js?v=2026.12.13";
import { fetchDiscussions, threadHtml, aboutPair, aboutDevice, askHtml, kindOf, isOld, checkedLine, whereToAskHtml, aboutDiscussionsHtml } from "./discussions-data.js?v=2026.12.13";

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
  sort: qs.get("sort") || "active",
  kind: ["question", "request", "change"].includes(qs.get("kind")) ? qs.get("kind") : "question",
  older: qs.get("older") === "1",
  shown: PAGE,
};
if (state.pair.length !== 2) state.pair = [];

let DOC = null;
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
  if (state.sort !== "active") p.set("sort", state.sort);
  if (state.kind !== "question") p.set("kind", state.kind);
  if (state.older) p.set("older", "1");
  history.replaceState(null, "", `${location.pathname}${p.toString() ? `?${p}` : ""}`);
}

/** Threads in the current context (device or pair), before the other filters. */
function inContext() {
  const kind = { kind: state.kind };
  if (state.pair.length) {
    const { both, either } = aboutPair(DOC, ...state.pair, kind);
    return state.together ? both : both.concat(either);
  }
  if (state.device) return aboutDevice(DOC, state.device, kind);
  return DOC.threads.filter((t) => kindOf(t) === state.kind);
}

function matches(t, { skipCats = false } = {}) {
  if (!state.older && isOld(t)) return false;
  if (!skipCats && state.cats.size && !t.categories.some((c) => state.cats.has(c))) return false;
  if (state.source && t.source !== state.source) return false;
  if (state.answered && t.status !== "answered") return false;
  if (state.q) {
    const hay = `${t.title} ${t.where} ${t.devices.map(label).join(" ")}`.toLowerCase();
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
  return "";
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
        <option value="active">Latest activity</option>
        <option value="replies"${state.sort === "replies" ? " selected" : ""}>Most replies</option>
        <option value="created"${state.sort === "created" ? " selected" : ""}>Newest</option>
      </select>
      <label class="small"><input type="checkbox" id="disc-answered" ${state.answered ? "checked" : ""}> ${state.kind === "question" ? "Answered only" : "Done only"}</label>
      <label class="small"><input type="checkbox" id="disc-older" ${state.older ? "checked" : ""}> Include older discussions${hiddenOld ? ` (${hiddenOld})` : ""}</label>
    </div>`;

  let list = ctx.filter((t) => matches(t));
  const by = { active: (t) => t.active, created: (t) => t.created };
  list = [...list].sort((a, b) => (state.sort === "replies" ? b.replies - a.replies : String(by[state.sort](b)).localeCompare(String(by[state.sort](a)))));
  const shown = list.slice(0, state.shown);
  const ask = state.pair.length
    ? askHtml({ pair: state.pair, names: state.pair.map(shortName) })
    : state.device
    ? askHtml({ device: state.device, names: [shortName(state.device)] })
    : `<div class="disc-ask"><h3>Want to ask about a device?</h3><p class="small">Open its page, or a pair on <a href="works-together.html">Works together</a>, and use <em>Ask about this</em>: it starts a post on the forum you choose, with the devices filled in, and it shows up here.</p></div>`;
  $("disc-body").innerHTML = `
    <p class="small muted">${list.length === 1 ? "1 shown" : `${list.length} shown`}. ${checkedLine(DOC)}</p>
    ${
      shown.length
        ? `<ul class="disc-list">${shown.map((t) => threadHtml(DOC, t, { withDevices: !state.device && !state.pair.length, deviceLink })).join("")}</ul>`
        : `<p>Nothing matches.${state.cats.size || state.source || state.answered || state.q ? ` <a href="#" data-clear="filters">Clear the filters</a>` : ""}</p>`
    }
    ${list.length > shown.length ? `<p><button type="button" class="btn-secondary" id="disc-more">Show ${Math.min(PAGE, list.length - shown.length)} more</button></p>` : ""}
    ${ask}
    ${whereToAskHtml()}`;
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
  DOC = await fetchDiscussions();
  $("disc-filters").insertAdjacentHTML("beforebegin", aboutDiscussionsHtml(DOC));
  if (!DOC.threads.length) {
    $("disc-body").innerHTML = `<p>No discussions gathered yet. They're collected once a day.</p>`;
    return;
  }
  bind();
  render();
})();
