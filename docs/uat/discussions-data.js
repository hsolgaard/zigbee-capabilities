// Discussions (UAT 20): what people have asked and answered about these
// devices on the Home Assistant forum and GitHub, from data/discussions.json
// (gathered daily by .github/scripts/discussions.cjs). Nothing is posted
// here: every item opens the original, and "Ask about this" opens a new post
// on the forum the visitor picks, with a link back to the page it came from.

import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=uat20";
import { escapeHtml as esc } from "./issues-data.js?v=uat20";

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

/** Threads about one device, or a pair: { both, either } for a pair (both first). */
export function aboutDevice(doc, key) {
  return doc.threads.filter((t) => t.devices.includes(key));
}
export function aboutPair(doc, a, b) {
  const pk = pairKey(a, b);
  const both = doc.threads.filter((t) => t.pairs.includes(pk) || (t.devices.includes(a) && t.devices.includes(b)));
  const ids = new Set(both.map((t) => t.id));
  const either = doc.threads.filter((t) => !ids.has(t.id) && (t.devices.includes(a) || t.devices.includes(b)));
  return { both, either };
}

const STATUS = { answered: "Answered", closed: "Closed" };
const date = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const catLabel = (doc, id) => ((doc.categories || []).find((c) => c.id === id) || { label: id }).label;

/** One thread as a list item. withDevices adds which devices it's about (the feed). */
export function threadHtml(doc, t, { withDevices = false, deviceLink = null } = {}) {
  const meta = [esc(t.where), t.replies === 1 ? "1 reply" : `${t.replies} replies`, `active ${esc(date(t.active))}`].join(" · ");
  const status = STATUS[t.status] ? `<span class="disc-status disc-${t.status}">${t.status === "answered" ? "✓ " : ""}${STATUS[t.status]}</span>` : "";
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
    <div class="disc-cats">${asked}${cats}</div>${devs}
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
  let list = "";
  let more = "";
  if (opts.pair) {
    const { both, either } = aboutPair(doc, ...opts.pair);
    const total = both.length + either.length;
    list = both.length
      ? `<ul class="disc-list">${both.slice(0, max).map((t) => threadHtml(doc, t)).join("")}</ul>`
      : `<p class="small muted">Nobody has asked about these two together yet${either.length ? ". About either of them:" : "."}</p>${
          either.length ? `<ul class="disc-list">${either.slice(0, 3).map((t) => threadHtml(doc, t)).join("")}</ul>` : ""
        }`;
    if (total > Math.min(both.length, max) + (both.length ? 0 : Math.min(either.length, 3)))
      more = `<p><a href="${esc(feed)}">See all ${total} about these devices in Discussions &rarr;</a></p>`;
  } else {
    const all = aboutDevice(doc, opts.device);
    list = all.length ? `<ul class="disc-list">${all.slice(0, max).map((t) => threadHtml(doc, t)).join("")}</ul>` : `<p class="small muted">No discussions found about this device yet.</p>`;
    if (all.length > max) more = `<p><a href="${esc(feed)}">See all ${all.length} in Discussions &rarr;</a></p>`;
  }
  return `<section class="disc-section" id="discussions">
    <h2>Discussions</h2>
    <p class="hint">What people have asked and answered on the Home Assistant forum and GitHub. Nothing is posted here: each opens the original.</p>
    ${list}${more}
    ${askHtml(opts)}
  </section>`;
}
