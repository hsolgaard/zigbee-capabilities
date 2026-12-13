// Discussions (UAT 20): what people have asked and answered about these
// devices on the Home Assistant forum and GitHub, from data/discussions.json
// (gathered daily by .github/scripts/discussions.cjs). Nothing is posted
// here: every item opens the original, and "Ask about this" opens a new post
// on the forum the visitor picks, with a link back to the page it came from.

import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2026.12.13b";
import { escapeHtml as esc } from "./issues-data.js?v=2026.12.13b";

const URL_ = `https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/discussions.json`;
const LIVE = "https://zigbee.solgaard.uk/";
// Must match ASK_MARK in .github/scripts/discussions.cjs: it's how a post
// made from here is tied back to its page.
export const ASK_MARK = "Asked from the Zigbee Capabilities Database";
// UAT 22: the line a prefilled post ends with: neutral, useful on its own,
// and recognised by the collector (LINK_LINE in discussions.cjs).
export const LINK_LINE = "Device specifications and community test results";

const EXCLUSIONS_URL = `https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/discussion-exclusions.json`;

/**
 * Threads taken off the site after a report (UAT 23). Applied here as the
 * page loads, so a removal takes effect straight away; the next gathering
 * run applies it to the data too (discussion-exclusions.cjs).
 */
function applyExclusions(doc, ex) {
  const removed = ex.removed || {};
  const unlinked = ex.unlinked || {};
  const unpaired = ex.unpaired || {};
  doc.threads = doc.threads
    .filter((t) => !removed[t.id])
    .map((t) => {
      const no = new Set(((unlinked[t.id] || {}).devices) || []);
      const notPairs = ((unpaired[t.id] || {}).pairs) || [];
      let out = t;
      if (no.size) out = { ...out, devices: out.devices.filter((k) => !no.has(k)), pairs: (out.pairs || []).filter((p) => !p.split("~").some((k) => no.has(k))) };
      if (notPairs.length) out = { ...out, pairs: (out.pairs || []).filter((p) => !notPairs.includes(p)), not_pairs: [...new Set([...(out.not_pairs || []), ...notPairs])] };
      return out;
    })
    .filter((t) => t.devices.length || (t.pairs || []).length);
  return doc;
}

let cached = null;
export function fetchDiscussions() {
  if (!cached) {
    const get = (u) =>
      fetch(u, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    cached = Promise.all([get(URL_), get(EXCLUSIONS_URL)]).then(([d, ex]) => {
      // A failed load must never read as "no discussions" (UAT 22). And if
      // the list of removed threads can't be loaded, the discussions aren't
      // shown either, so a removed thread can't reappear (UAT 24). Device
      // names are kept, for the direct-search links.
      if (d && ex) return applyExclusions(d, ex);
      return { failed: true, threads: [], categories: [], labels: {}, searched: {}, generated_at: null, models: (d && d.models) || {}, aliases: (d && d.aliases) || {} };
    });
  }
  return cached;
}

/**
 * About how many days a full round of searches takes at the current size
 * (devices that can be searched, at the gathering run's daily limit). Said
 * in the site's wording instead of a fixed "weekly" (UAT 23).
 */
export function cycleDays(doc) {
  const n = doc.searchable_devices || Object.keys(doc.labels || {}).length;
  const per = doc.per_run || 50;
  return n ? Math.max(1, Math.ceil(n / per)) : null;
}
export function cycleText(doc) {
  const days = cycleDays(doc);
  return days ? `devices are searched in turn, each about every ${days} day${days === 1 ? "" : "s"} at the current size` : "devices are searched in turn";
}

export const pairKey = (a, b) => `${a}~${b}`;

// UAT 21: GitHub also holds code changes and new-device requests. They're
// kept apart from questions: kind "question" | "request" | "change".
export const kindOf = (t) => t.kind || "question";
export const isQuestion = (t) => kindOf(t) === "question";

/** No activity in two years and never answered: hidden unless asked for. */
const TWO_YEARS = 2 * 365 * 24 * 3600 * 1000;
// Only questions without an accepted answer, and support requests still
// unresolved, are hidden for age. Support changes, and requests that were
// completed, are history worth keeping whatever their age (UAT 23).
export const isOld = (t) => {
  if (Date.parse(t.active || 0) >= Date.now() - TWO_YEARS) return false;
  const kind = kindOf(t);
  if (kind === "change") return false;
  if (kind === "request") return !["done", "merged"].includes(t.status);
  return t.status !== "answered";
};

/** Threads about one device, or a pair: { both, either } for a pair (both first). */
export function aboutDevice(doc, key, { kind = "question" } = {}) {
  return doc.threads.filter((t) => t.devices.includes(key) && (kind === "any" || kindOf(t) === kind));
}
/**
 * Threads for a pair, in three groups (UAT 22):
 *  asked:  posted with "Ask about this" from this pair's page, so certainly
 *          about using the two together;
 *  both:   mention both devices, which may or may not be about using them
 *          together;
 *  either: about one of the two.
 */
export function aboutPair(doc, a, b, { kind = "question" } = {}) {
  const pk = pairKey(a, b);
  const ofKind = doc.threads.filter((t) => kind === "any" || kindOf(t) === kind);
  const asked = ofKind.filter((t) => t.pairs.includes(pk));
  const seen = new Set(asked.map((t) => t.id));
  // A thread reported as not about this pair stays out of its "both" group.
  const both = ofKind.filter((t) => !seen.has(t.id) && t.devices.includes(a) && t.devices.includes(b) && !(t.not_pairs || []).includes(pk));
  both.forEach((t) => seen.add(t.id));
  const either = ofKind.filter((t) => !seen.has(t.id) && (t.devices.includes(a) || t.devices.includes(b)));
  return { asked, both, either };
}

/** When a device was last searched, or null if it hasn't been yet. */
export const searchedOn = (doc, key) => ((doc.searched || {})[key] ? date(doc.searched[key]) : null);

/** Support requests and changes for one device, newest first. */
export function supportFor(doc, key) {
  return doc.threads.filter((t) => t.devices.includes(key) && !isQuestion(t)).sort((a, b) => String(b.active).localeCompare(String(a.active)));
}

/** The snapshot line: when this was checked, and that the live thread may differ. */
export function checkedLine(doc, { run = true } = {}) {
  const tail = "Reply counts and answers are as of each device's last search and may have changed since. Each title opens the live thread.";
  if (!run) return tail;
  return doc.generated_at ? `Last collection run ${esc(date(doc.generated_at))}. ${tail}` : tail;
}

// What each status really means (UAT 22): an accepted answer, a merged
// change, an issue closed as done, or just closed.
const STATUS = { answered: "✓ Answered", merged: "✓ Merged", done: "Closed as done", closed: "Closed" };
const STATUS_TIP = {
  answered: "Has an accepted answer",
  merged: "This change was merged. It may not be in a release yet.",
  done: "Closed as completed on GitHub. That isn't the same as an accepted answer.",
  closed: "Closed without being marked done or merged",
};
const KIND_LABEL = { request: "Support request", change: "Support change" };
const date = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const catLabel = (doc, id) => ((doc.categories || []).find((c) => c.id === id) || { label: id }).label;

/**
 * A prefilled GitHub issue to report a wrong match, topic or status, a dead
 * link, or ask for a thread to be removed (UAT 22). Reuses the database's
 * own issue flow: nothing new to run.
 */
export function reportUrl(doc, t, { context = [] } = {}) {
  const about = (t.devices || []).map((k) => (doc.labels || {})[k] || k).join(", ");
  const body = [
    "What's wrong? (tick one)",
    "- [ ] Not about this device or pair",
    "- [ ] Wrong topic or status",
    "- [ ] Broken link",
    "- [ ] Please remove this thread from the site",
    "",
    "Details (optional):",
    "",
    "---",
    `Thread: ${t.title}`,
    `Link: ${t.url}`,
    `Listed under: ${about || "(no device)"}`,
    `Topic: ${(t.categories || []).join(", ") || "-"} · Status: ${t.status} · Kind: ${kindOf(t)}`,
    // Read by the Discussion reports workflow when the issue is labelled
    // remove-listing or wrong-match (UAT 23): keep these two lines as they are.
    `Thread ID: ${t.id}`,
    ...(context.length ? [`Reported from: ${context.join(", ")}`] : []),
  ].join("\n");
  return `https://github.com/${CAPABILITY_DB_REPO}/issues/new?${new URLSearchParams({ title: `Discussion listing: ${t.title}`.slice(0, 120), body, labels: "discussion-report" })}`;
}

/** One thread as a list item. withDevices adds which devices it's about (the feed). */
export function threadHtml(doc, t, { withDevices = false, deviceLink = null, context = [] } = {}) {
  // Reply counts are as of the last check (see checkedLine), so the date is
  // the last post we saw, not "active".
  const meta = [esc(t.where), t.replies === 1 ? "1 reply" : `${t.replies} replies`, `last post ${esc(date(t.active))}`].join(" · ") +
    ` · <a class="disc-report" data-track="report" href="${esc(reportUrl(doc, t, { context }))}" target="_blank" rel="noopener" title="Wrong device, wrong topic or status, a broken link, or remove it">Report</a>`;
  const status = STATUS[t.status] ? `<span class="disc-status disc-${esc(t.status)}" title="${esc(STATUS_TIP[t.status])}">${STATUS[t.status]}</span>` : "";
  const kindChip = KIND_LABEL[kindOf(t)] ? `<span class="disc-cat disc-kind">${KIND_LABEL[kindOf(t)]}</span>` : "";
  const cats = (t.categories || []).map((c) => `<span class="disc-cat">${esc(catLabel(doc, c))}</span>`).join("");
  // In a pair's context, say how the thread relates to the pair (UAT 23).
  // Being asked about the pair isn't evidence that the two work together.
  let asked = "";
  if (context.length === 2 && t.pairs.includes(pairKey(context[0], context[1])))
    asked = `<span class="disc-cat disc-asked" title="Posted with Ask about this from this pair's page. A question, not evidence that they work together.">Asked about this pair</span>`;
  else if (context.length === 2 && context.every((k) => t.devices.includes(k)) && !(t.not_pairs || []).includes(pairKey(context[0], context[1])))
    asked = `<span class="disc-cat" title="Names both devices, but may not be about using them together">Mentions both</span>`;
  else if (context.length === 2) {
    // About just one of the pair: say which (UAT 24).
    const short = (k) => {
      const m = (doc.models || {})[k];
      return m ? m[1] : (doc.labels || {})[k] || k;
    };
    asked = context
      .filter((k) => t.devices.includes(k))
      .map((k) => `<span class="disc-cat" title="About this device on its own">About ${esc(short(k))}</span>`)
      .join("");
  }
  else if (t.asked_here) asked = `<span class="disc-cat disc-asked" title="Asked with this site's Ask about this button">Asked from here</span>`;
  const devs =
    withDevices && t.devices.length
      ? `<div class="disc-devs small muted">About: ${t.devices
          .slice(0, 4)
          .map((k) => (deviceLink ? `<a href="${esc(deviceLink(k))}">${esc((doc.labels || {})[k] || k)}</a>` : esc((doc.labels || {})[k] || k)))
          .join(", ")}${t.devices.length > 4 ? ` and ${t.devices.length - 4} more` : ""}</div>`
      : "";
  return `<li class="disc-item">
    <a class="disc-title" data-track="open-thread" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.title)}</a> ${status}
    <div class="disc-meta small muted">${meta}</div>
    <div class="disc-cats">${asked}${kindChip}${cats}</div>${devs}
  </li>`;
}

// ---------------------------------------------------------------------------
// Ask about this: a new post on the visitor's forum, filled in, linking back.

/** Live address of a device page or pair page, for the link back. */
export function pageUrl({ device, pair }) {
  if (pair) return `${LIVE}pair.html?${new URLSearchParams({ source: pair[0], target: pair[1] })}`;
  return `${LIVE}d/${device}.html`;
}

/**
 * Links to start a post: { label, url }[] in the order to offer them.
 * names: ["SONOFF ZBM5-2C", "Repenic RS-R03AZG"] (one for a device page).
 * prefer: "z2m" puts Zigbee2MQTT first.
 */
export function askLinks({ names, device, pair, prefer }) {
  const title = pair ? `${names[0]} with ${names[1]}: ` : `${names[0]}: `;
  const about = pair ? `${names[0]} (the one doing the switching) and ${names[1]} (the one being switched)` : names[0];
  // Neutral technical context only; the visitor can edit or remove any of it
  // before posting. The last line is how the post finds its way back here.
  const body = `(Write your question here: what you tried, and what happened.)\n\nDevices: ${about}\n${LINK_LINE}: ${pageUrl({ device, pair })}\n`;
  const q = (o) => new URLSearchParams(o).toString();
  const ha = { id: "ha", label: "Home Assistant forum", url: `https://community.home-assistant.io/new-topic?${q({ title, body, category: "configuration/zigbee" })}` };
  const z2m = { id: "z2m", label: "Zigbee2MQTT discussions", url: `https://github.com/Koenkk/zigbee2mqtt/discussions/new?${q({ category: "q-a", title, body })}` };
  const reddit = { id: "reddit", label: "Reddit r/homeassistant", url: `https://www.reddit.com/r/homeassistant/submit?${q({ type: "TEXT", title, text: body })}` };
  return prefer === "z2m" ? [z2m, ha, reddit] : [ha, z2m, reddit];
}

// ---------------------------------------------------------------------------
// Searching the communities directly (UAT 23): the index is a selection, so
// before asking anything new, search the places themselves. Also the way
// to reach Reddit, which isn't collected.

/**
 * What to search for: a device's Tuya code or model, both for a pair, plus
 * any search words. models: [[maker, model], ...] from the page itself, used
 * when the discussions data couldn't be loaded (UAT 24).
 */
const termOf = ([maker, model]) => (/^_T[ZY]/.test(maker) ? maker : /\s/.test(model) ? `"${model}"` : model);
export function searchTermsFor(doc, keys, words = "", models = null) {
  const pairs = models || keys.map((k) => (doc.models || {})[k]).filter(Boolean);
  return [...pairs.map(termOf), String(words || "").trim()].filter(Boolean).join(" ");
}

const searchLinks = (q) => {
  const enc = encodeURIComponent;
  const repos = "repo:Koenkk/zigbee2mqtt repo:Koenkk/zigbee-herdsman-converters repo:zigpy/zha-device-handlers repo:home-assistant/core";
  return [
    { id: "ha", label: "Home Assistant forum", url: `https://community.home-assistant.io/search?q=${enc(q)}` },
    { id: "github", label: "GitHub issues", url: `https://github.com/search?type=issues&q=${enc(`${q} ${repos}`)}` },
    { id: "github-discussions", label: "GitHub discussions", url: `https://github.com/search?type=discussions&q=${enc(`${q} ${repos}`)}` },
    { id: "reddit", label: "Reddit", url: `https://www.reddit.com/search/?q=${enc(q)}` },
  ];
};

export function externalSearchHtml(doc, keys, words = "", models = null) {
  const q = searchTermsFor(doc, keys, words, models);
  if (!q) return "";
  // Other names a device is sold under (E2201 for the RODRET), as a second
  // try rather than folded into one narrow search (UAT 24). One device only:
  // for a pair, the combinations would multiply.
  const aliases = keys.length === 1 ? (doc.aliases || {})[keys[0]] || [] : [];
  const alt = aliases
    .map((a) => {
      const aq = [a, String(words || "").trim()].filter(Boolean).join(" ");
      return `<p class="small">Also sold as <code>${esc(a)}</code>: ${searchLinks(aq)
        .map((l) => `<a data-track="search-${l.id}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`)
        .join(" · ")}</p>`;
    })
    .join("");
  return `<div class="disc-external">
    <h3>Couldn't find it? Search the communities directly</h3>
    <p class="small">The list here is a selection, not everything. These open each site's own search for <code>${esc(q)}</code>.</p>
    <p class="disc-ask-links">${searchLinks(q)
      .map((l) => `<a class="btn-secondary" data-track="search-${l.id}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`)
      .join(" ")}</p>
    ${alt}
  </div>`;
}

/**
 * Count clicks on discussion links with GoatCounter (UAT 23), as events
 * named by what was clicked and where: "discussions/open-thread/device".
 * Counts only: no search words, devices or threads are recorded.
 */
let tracking = false;
export function trackDiscussions(where) {
  if (tracking) return;
  tracking = true;
  document.addEventListener(
    "click",
    (e) => {
      const a = e.target.closest("[data-track]");
      if (a) countEvent(`${a.dataset.track}/${where}`);
    },
    true
  );
}
export function countEvent(name) {
  try {
    if (window.goatcounter && window.goatcounter.count) window.goatcounter.count({ path: `discussions/${name}`, title: name, event: true });
  } catch (e) {
    /* counting never gets in the way */
  }
}

export function askHtml(opts) {
  const links = askLinks(opts);
  return `<div class="disc-ask">
    <h3>Ask about this</h3>
    <p class="small">If neither the discussions above nor a direct search answers it, this opens a new post on the forum you choose, with ${opts.pair ? "both devices" : "the device"} and a link to this page filled in. Edit anything you like; nothing is sent until you post it there, with your own account.</p>
    <p class="small muted">Posts on the Home Assistant forum or in Zigbee2MQTT's discussions that keep the link line are usually listed here after the next daily check. Reddit isn't searched, so a Reddit post won't appear here.</p>
    <p class="disc-ask-links">${links
      .map((l, i) => `<a class="${i ? "btn-secondary" : "btn"}" data-track="ask-${esc(l.id)}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`)
      .join(" ")}</p>
  </div>`;
}

/**
 * The Discussions section for a device or pair page.
 * { device } or { pair: [a, b] }, names, prefer.
 */
export async function discussionsSectionHtml(opts, { max = 5 } = {}) {
  const doc = await fetchDiscussions();
  const head = `<h2>Community discussions</h2>
    <p class="hint">Questions and answers about ${opts.pair ? "these devices" : "this device"} on the Home Assistant forum and GitHub. Nothing is posted here: each opens the original conversation.</p>`;
  // A failed load is said as such, never as "no discussions" (UAT 22).
  if (doc.failed) {
    return `<section class="disc-section" id="discussions">${head}
      <p class="small">Discussions couldn't be loaded just now. Try again in a little while, or search the communities directly.</p>
      ${externalSearchHtml(doc, opts.pair ? [...opts.pair] : [opts.device], "", opts.models || null)}
      ${askHtml(opts)}</section>`;
  }
  const keys = opts.pair || [opts.device];
  const unsearched = keys.filter((k) => !searchedOn(doc, k));
  const freshness = keys
    .map((k) => {
      const on = searchedOn(doc, k);
      const m = (doc.models || {})[k];
      const name = keys.length > 1 ? `${esc(m ? `${m[0]} ${m[1]}` : (doc.labels || {})[k] || k)}: ` : "";
      return on ? `${name}searched ${esc(on)}` : `${name}not searched yet (${cycleText(doc)})`;
    })
    .join(" · ");
  const recent = (list) => list.filter((t) => !isOld(t));
  // The feed opens showing exactly what a link's count counts: these counts
  // include older threads, so the feed opens with them shown (UAT 23).
  const feed = (extra = {}) =>
    `discussions.html?${new URLSearchParams(opts.pair ? { pair: pairKey(...opts.pair), older: "1", ...extra } : { device: opts.device, older: "1", ...extra })}`;
  const context = opts.pair ? [...opts.pair] : [opts.device];
  const ul = (list) => `<ul class="disc-list">${list.map((t) => threadHtml(doc, t, { context })).join("")}</ul>`;
  let body = "";
  if (opts.pair) {
    const g = aboutPair(doc, ...opts.pair);
    const asked = recent(g.asked);
    const both = recent(g.both);
    const either = recent(g.either);
    const together = g.asked.length + g.both.length;
    const total = together + g.either.length;
    if (asked.length) body += `<h3 class="disc-sub">Asked about this pair</h3>${ul(asked.slice(0, max))}`;
    if (both.length)
      body += `<h3 class="disc-sub">Mention both devices</h3><p class="small muted">These name both devices, but may not be about using them together.</p>${ul(
        both.slice(0, Math.max(0, max - asked.length) || 2)
      )}`;
    if (!asked.length && !both.length) {
      body += `<p class="small muted">Nobody has asked about these two together yet${either.length ? ". About either of them:" : "."}</p>`;
      if (either.length) body += ul(either.slice(0, 3));
    }
    // The link opens the feed showing exactly what the count counts.
    if (total)
      body += `<p><a href="${esc(feed({ either: "1" }))}">See all ${total} about either device in Community discussions &rarr;</a>${
        together ? ` · <a href="${esc(feed())}">${together} about both</a>` : ""
      }</p>`;
  } else {
    const all = aboutDevice(doc, opts.device);
    const fresh = recent(all);
    body = fresh.length
      ? ul(fresh.slice(0, max))
      : `<p class="small muted">${
          all.length ? "No recent discussions about this device." : unsearched.length ? "This device hasn't been searched yet." : "No discussions found about this device in the last search. That doesn't mean there are none elsewhere."
        }</p>`;
    if (all.length > Math.min(fresh.length, max)) body += `<p><a href="${esc(feed())}">See all ${all.length} in Community discussions &rarr;</a></p>`;
  }
  const support = opts.device ? supportFor(doc, opts.device) : [];
  const history = support.length
    ? `<details class="disc-support"><summary>Support history in Zigbee2MQTT and ZHA (${support.length})</summary>
        <p class="small muted">Requests to support this device, and changes to that support, from GitHub, newest first. A merged change may not be in a release yet.</p>
        ${ul(support)}</details>`
    : "";
  return `<section class="disc-section" id="discussions">${head}
    <p class="small muted">${freshness.charAt(0).toUpperCase() + freshness.slice(1)}. ${checkedLine(doc, { run: false })}</p>
    ${body}
    ${history}
    ${externalSearchHtml(doc, context, "", opts.models || null)}
    ${askHtml(opts)}
  </section>`;
}

// ---------------------------------------------------------------------------
// Where to ask, and how this works (UAT 21).

const PLACES = [
  {
    name: "Home Assistant forum, Zigbee category",
    url: "https://community.home-assistant.io/c/configuration/zigbee/39",
    for: "General help with any Zigbee device, for both ZHA and Zigbee2MQTT. The biggest audience, and where most how-to answers are.",
    account: "Free forum account",
  },
  {
    name: "Zigbee2MQTT discussions",
    url: "https://github.com/Koenkk/zigbee2mqtt/discussions",
    for: "Questions about using a device with Zigbee2MQTT.",
    account: "GitHub account",
  },
  {
    name: "Zigbee2MQTT new device support",
    url: "https://github.com/Koenkk/zigbee2mqtt/issues/new/choose",
    for: "A device Zigbee2MQTT doesn't recognise, or that's missing features there.",
    account: "GitHub account",
  },
  {
    name: "ZHA device support (quirks)",
    url: "https://github.com/zigpy/zha-device-handlers/issues",
    for: "A device ZHA doesn't fully support: missing buttons, settings or readings.",
    account: "GitHub account",
  },
  {
    name: "Reddit: r/homeassistant",
    url: "https://www.reddit.com/r/homeassistant/",
    extra: { label: "r/zigbee2mqtt", url: "https://www.reddit.com/r/zigbee2mqtt/" },
    for: "Quick questions and experiences from other owners.",
    account: "Reddit account",
  },
];

export function whereToAskHtml() {
  return `<section class="disc-where" id="where-to-ask">
    <h2>Where to ask</h2>
    <ul class="disc-places">${PLACES.map(
      (p) => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener"><strong>${esc(p.name)}</strong></a>${
        p.extra ? ` (also <a href="${esc(p.extra.url)}" target="_blank" rel="noopener">${esc(p.extra.label)}</a>)` : ""
      }<br><span class="small">${esc(p.for)}</span> <span class="small muted">· ${esc(p.account)}</span></li>`
    ).join("")}</ul>
  </section>`;
}

export function aboutDiscussionsHtml(doc) {
  const when = doc && doc.generated_at ? esc(date(doc.generated_at)) : "once a day";
  return `<details class="disc-about"><summary>About these discussions: how it works and what it doesn't do</summary>
    <ul class="small">
      <li><strong>What it is:</strong> a way to find existing questions and answers about a device, and go to the original conversation. It isn't a forum: nothing is posted, hosted, moderated or answered here.</li>
      <li><strong>Where they come from:</strong> the Home Assistant forum, and GitHub (Zigbee2MQTT, its device definitions, ZHA's quirks and Home Assistant). Reddit isn't included: it doesn't allow automated searches.</li>
      <li><strong>How they're found:</strong> automatically, by the device's model or Tuya code, or a product code it's sold under (IKEA's E2201 for the RODRET, say), in the title or opening post. Some will be missed, and now and then one will be matched that isn't really about the device.</li>
      <li><strong>How much:</strong> up to 10 questions and 4 support items per device, the most useful first. It's a selection, not an archive: no listing here doesn't mean nobody has discussed it. Each page has links to search the Home Assistant forum, GitHub and Reddit directly.</li>
      <li><strong>How often:</strong> ${doc ? cycleText(doc) : "devices are searched in turn"}, and each device page says when it last was. The last collection run was ${when}. Reply counts and statuses are as of each device's last search.</li>
      <li><strong>What the statuses mean:</strong> <em>Answered</em> has an accepted answer; <em>Merged</em> is a change merged on GitHub (it may not be in a release yet); <em>Closed as done</em> is a GitHub issue closed as completed, which isn't the same as an answer; <em>Closed</em> is closed without either.</li>
      <li><strong>How they're sorted:</strong> topics are worked out from the wording, so some will be in the wrong place. Code changes and new-device requests on GitHub are kept apart from questions, as a device's support history. Questions with no activity in two years and no answer, and requests never resolved, are hidden unless you ask for them; support changes are always kept.</li>
      <li><strong>Not evidence:</strong> discussions never count towards a device's scan results, binding results or owner reports. Those come only from what owners share.</li>
      <li><strong>Something wrong?</strong> Every thread has a <em>Report</em> link: for a wrong device, topic or status, a broken link, or to ask for a thread to be removed. A thread that's removed stays removed.</li>
    </ul>
  </details>`;
}
