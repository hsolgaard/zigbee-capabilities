// Discussions (UAT 20): what people have asked and answered about these
// devices on the Home Assistant forum and GitHub, from data/discussions.json
// (gathered daily by .github/scripts/discussions.cjs). Nothing is posted
// here: every item opens the original, and "Ask about this" opens a new post
// on the forum the visitor picks, with a link back to the page it came from.

import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2026.12.13";
import { escapeHtml as esc } from "./issues-data.js?v=2026.12.13";

const URL_ = `https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/discussions.json`;
const LIVE = "https://zigbee.solgaard.uk/";
// Must match ASK_MARK in .github/scripts/discussions.cjs: it's how a post
// made from here is tied back to its page.
export const ASK_MARK = "Asked from the Zigbee Capabilities Database";

let cached = null;
export function fetchDiscussions() {
  if (!cached)
    cached = fetch(URL_, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => d || { threads: [], categories: [], labels: {}, generated_at: null });
  return cached;
}

export const pairKey = (a, b) => `${a}~${b}`;

// UAT 21: GitHub also holds code changes and new-device requests. They're
// kept apart from questions: kind "question" | "request" | "change".
export const kindOf = (t) => t.kind || "question";
export const isQuestion = (t) => kindOf(t) === "question";

/** No activity in two years and never answered: hidden unless asked for. */
const TWO_YEARS = 2 * 365 * 24 * 3600 * 1000;
export const isOld = (t) => t.status !== "answered" && Date.parse(t.active || 0) < Date.now() - TWO_YEARS;

/** Threads about one device, or a pair: { both, either } for a pair (both first). */
export function aboutDevice(doc, key, { kind = "question" } = {}) {
  return doc.threads.filter((t) => t.devices.includes(key) && (kind === "any" || kindOf(t) === kind));
}
export function aboutPair(doc, a, b, { kind = "question" } = {}) {
  const pk = pairKey(a, b);
  const ofKind = doc.threads.filter((t) => kind === "any" || kindOf(t) === kind);
  const both = ofKind.filter((t) => t.pairs.includes(pk) || (t.devices.includes(a) && t.devices.includes(b)));
  const ids = new Set(both.map((t) => t.id));
  const either = ofKind.filter((t) => !ids.has(t.id) && (t.devices.includes(a) || t.devices.includes(b)));
  return { both, either };
}

/** Support requests and changes for one device, newest first. */
export function supportFor(doc, key) {
  return doc.threads.filter((t) => t.devices.includes(key) && !isQuestion(t)).sort((a, b) => String(b.active).localeCompare(String(a.active)));
}

/** The snapshot line: when this was checked, and that the live thread may differ. */
export function checkedLine(doc) {
  if (!doc.generated_at) return "";
  return `Checked ${esc(date(doc.generated_at))}: reply counts and answers may have changed since. Each title opens the live thread.`;
}

const STATUS = { answered: "Answered", closed: "Closed" };
const KIND_LABEL = { request: "Support request", change: "Support change" };
const date = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const catLabel = (doc, id) => ((doc.categories || []).find((c) => c.id === id) || { label: id }).label;

/** One thread as a list item. withDevices adds which devices it's about (the feed). */
export function threadHtml(doc, t, { withDevices = false, deviceLink = null } = {}) {
  // Reply counts are as of the last check (see checkedLine), so the date is
  // the last post we saw, not "active".
  const meta = [esc(t.where), t.replies === 1 ? "1 reply" : `${t.replies} replies`, `last post ${esc(date(t.active))}`].join(" · ");
  const doneLabel = !isQuestion(t) && t.status === "answered" ? (kindOf(t) === "change" ? "Merged" : "Done") : STATUS[t.status];
  const status = doneLabel ? `<span class="disc-status disc-${t.status}">${t.status === "answered" ? "✓ " : ""}${doneLabel}</span>` : "";
  const kindChip = KIND_LABEL[kindOf(t)] ? `<span class="disc-cat disc-kind">${KIND_LABEL[kindOf(t)]}</span>` : "";
  const cats = (t.categories || []).map((c) => `<span class="disc-cat">${esc(catLabel(doc, c))}</span>`).join("");
  const asked = t.asked_here ? `<span class="disc-cat disc-asked" title="Asked with this site's Ask about this button">Asked from here</span>` : "";
  const devs =
    withDevices && t.devices.length
      ? `<div class="disc-devs small muted">About: ${t.devices
          .slice(0, 4)
          .map((k) => (deviceLink ? `<a href="${esc(deviceLink(k))}">${esc((doc.labels || {})[k] || k)}</a>` : esc((doc.labels || {})[k] || k)))
          .join(", ")}${t.devices.length > 4 ? ` and ${t.devices.length - 4} more` : ""}</div>`
      : "";
  return `<li class="disc-item">
    <a class="disc-title" href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.title)}</a> ${status}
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
  const body = `(Write your question here: what you tried, and what happened.)\n\n---\nDevices: ${about}\n${ASK_MARK}: ${pageUrl({ device, pair })}\n`;
  const q = (o) => new URLSearchParams(o).toString();
  const ha = { id: "ha", label: "Home Assistant forum", url: `https://community.home-assistant.io/new-topic?${q({ title, body, category: "configuration/zigbee" })}` };
  const z2m = { id: "z2m", label: "Zigbee2MQTT discussions", url: `https://github.com/Koenkk/zigbee2mqtt/discussions/new?${q({ category: "q-a", title, body })}` };
  const reddit = { id: "reddit", label: "Reddit r/homeassistant", url: `https://www.reddit.com/r/homeassistant/submit?${q({ type: "TEXT", title, text: body })}` };
  return prefer === "z2m" ? [z2m, ha, reddit] : [ha, z2m, reddit];
}

export function askHtml(opts) {
  const links = askLinks(opts);
  return `<div class="disc-ask">
    <h3>Ask about this</h3>
    <p class="small">Opens a new post on the forum you choose, with ${opts.pair ? "both devices" : "the device"} filled in and a link back here. You post it there, with your own account. It shows on this page within a day.</p>
    <p class="disc-ask-links">${links
      .map((l, i) => `<a class="${i ? "btn-secondary" : "btn"}" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`)
      .join(" ")}</p>
  </div>`;
}

/**
 * The Discussions section for a device or pair page.
 * { device } or { pair: [a, b] }, names, prefer.
 */
export async function discussionsSectionHtml(opts, { max = 5 } = {}) {
  const doc = await fetchDiscussions();
  const feed = opts.pair ? `discussions.html?pair=${encodeURIComponent(pairKey(...opts.pair))}` : `discussions.html?device=${encodeURIComponent(opts.device)}`;
  // Older unanswered threads stay out of the page's short list; the feed
  // has them behind "Include older discussions".
  const recent = (list) => list.filter((t) => !isOld(t));
  let list = "";
  let more = "";
  if (opts.pair) {
    const all = aboutPair(doc, ...opts.pair);
    const both = recent(all.both);
    const either = recent(all.either);
    const total = all.both.length + all.either.length;
    list = both.length
      ? `<ul class="disc-list">${both.slice(0, max).map((t) => threadHtml(doc, t)).join("")}</ul>`
      : `<p class="small muted">Nobody has asked about these two together yet${either.length ? ". About either of them:" : "."}</p>${
          either.length ? `<ul class="disc-list">${either.slice(0, 3).map((t) => threadHtml(doc, t)).join("")}</ul>` : ""
        }`;
    const shown = both.length ? Math.min(both.length, max) : Math.min(either.length, 3);
    if (total > shown) more = `<p><a href="${esc(feed)}">See all ${total} about these devices in Discussions &rarr;</a></p>`;
  } else {
    const all = aboutDevice(doc, opts.device);
    const fresh = recent(all);
    list = fresh.length
      ? `<ul class="disc-list">${fresh.slice(0, max).map((t) => threadHtml(doc, t)).join("")}</ul>`
      : `<p class="small muted">${all.length ? "No recent discussions about this device." : "No discussions found about this device yet."}</p>`;
    if (all.length > Math.min(fresh.length, max)) more = `<p><a href="${esc(feed)}">See all ${all.length} in Discussions &rarr;</a></p>`;
  }
  // A device's support history: requests to support it, and code changes
  // to its support in Zigbee2MQTT or ZHA, kept apart from the questions.
  const support = opts.device ? supportFor(doc, opts.device) : [];
  const history = support.length
    ? `<details class="disc-support"><summary>Support history in Zigbee2MQTT and ZHA (${support.length})</summary>
        <p class="small muted">Requests to support this device, and changes to that support, from GitHub.</p>
        <ul class="disc-list">${support.map((t) => threadHtml(doc, t)).join("")}</ul></details>`
    : "";
  return `<section class="disc-section" id="discussions">
    <h2>Discussions</h2>
    <p class="hint">What people have asked and answered on the Home Assistant forum and GitHub. Nothing is posted here: each opens the original.</p>
    ${doc.generated_at ? `<p class="small muted">${checkedLine(doc)}</p>` : ""}
    ${list}${more}
    ${history}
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
      <li><strong>Where they come from:</strong> the Home Assistant forum, and GitHub (Zigbee2MQTT, its device definitions, ZHA's quirks and Home Assistant). Reddit isn't included: it doesn't allow automated searches.</li>
      <li><strong>How often:</strong> each device is searched about once a week, and posts made with <em>Ask about this</em> are picked up within a day. Last checked ${when}.</li>
      <li><strong>How threads are matched:</strong> automatically, by the device's model or Tuya code in the title or opening post. Some will be missed, and now and then one will be matched that isn't really about the device.</li>
      <li><strong>How they're sorted:</strong> topics are worked out from the wording, so some will be in the wrong place. Code changes and new-device requests on GitHub are kept apart from questions, as a device's support history.</li>
      <li><strong>What it doesn't do:</strong> nothing is posted, hosted, moderated or answered here. Reply counts and "answered" are as of the last check. Open a thread to see where it's got to.</li>
      <li><strong>Older threads</strong> with no activity in two years and no answer are hidden unless you ask for them.</li>
    </ul>
  </details>`;
}
