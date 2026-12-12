// Discussions (UAT 20): questions and answers about the database's devices
// that already exist elsewhere, gathered into data/discussions.json so each
// device and pair page can show them. Nothing is posted or stored here
// except each thread's title, where it is, dates, reply count and whether it
// was answered: every item links to the original.
//
// Sources:
// - the Home Assistant forum (community.home-assistant.io, Discourse search);
// - GitHub issues and discussions in Zigbee2MQTT, its device definitions
//   (zigbee-herdsman-converters), ZHA's quirks (zha-device-handlers) and
//   Home Assistant core.
// Reddit isn't searched: it doesn't answer automated searches.
//
// Posts made from the site's "Ask about this" button carry a link back to
// the page they came from; those are found by searching for the site's
// address and tied to that device or pair exactly.
//
// Each run searches the devices searched longest ago (new ones first), so
// every device is refreshed about weekly without hammering the forum.
"use strict";

const SITE = "zigbee.solgaard.uk";
// The "Ask about this" button ends every post with this line and the page's
// address. Only posts with it are tied to a page by their link: a post that
// merely mentions the site (an announcement, say) isn't about that device.
const ASK_MARK = "Asked from the Zigbee Capabilities Database";

// ---------------------------------------------------------------------------
// Categories: from words in the title and opening text. A thread gets up to
// two, in this order of priority. Nothing is categorised by hand.
const CATEGORIES = [
  {
    id: "binding",
    label: "Binding & direct control",
    re: /\b(un)?bind(s|ing|ed)?\b|\bbindings?\b|direct(ly)? control|\bzigbee groups?\b|\bgroups? binding|without (home assistant|ha|the hub|a hub|the coordinator)|even when (home assistant|ha) is (down|off)|control(s|ling)? (the |a |my )?(light|lights|bulb|bulbs|relay|switch)/i,
  },
  {
    id: "pairing",
    label: "Pairing & adding",
    re: /\bpair(s|ing|ed)?\b|\bre-?pair|\bjoin(s|ing|ed)?\b|interview|factory reset|\breset(ting)?\b|add(ing)? (the |a |my |new )?device|can'?t (add|find|detect|see)|not (detected|discovered|found|showing)|won'?t (pair|join|connect)/i,
  },
  {
    id: "settings",
    label: "Settings & modes",
    re: /detach|decoupl|relay mode|switch (type|mode)|operat(ion|ing) mode|power[- ]on (behaviou?r|state)|\bsettings?\b|configur|parameter|indicator|backlight|\bled (mode|light)|calibrat|sensitivity|reporting interval|child lock|inching|countdown/i,
  },
  {
    id: "support",
    label: "Support, quirks & converters",
    re: /\bquirks?\b|converter|not supported|unsupported|support for|device handler|new device|missing (entit|feature|option|button|sensor)|no entities|zhaquirks|definition|not recogni[sz]ed|unknown device/i,
  },
  {
    id: "firmware",
    label: "Firmware & updates",
    re: /firmware|\bota\b|over[- ]the[- ]air|update (file|available|failed)|\bupgrad/i,
  },
  {
    id: "readings",
    label: "Readings & values",
    re: /wrong (value|reading|data|unit)|\breadings?\b|\bvalues?\b|power (usage|consumption|monitoring|measurement)|\benergy\b|\bvoltage\b|\bcurrent\b|\bwatts?\b|temperature|humidity|\blux\b|illuminance|battery (level|percent|%)|occupancy|presence/i,
  },
  {
    id: "automations",
    label: "Buttons & automations",
    re: /automation|blueprint|node[- ]?red|\btriggers?\b|button press|(short|double|long|triple)[ _-]?press|\bpress(es)?\b|\bactions?\b|\bevents?\b|\bscenes?\b|controllerx/i,
  },
  {
    id: "reliability",
    label: "Drop-outs & reliability",
    re: /unavailable|drop(s|ping|ped)? (off|out)|disconnect|offline|keeps? (losing|dropping|disconnecting)|stops? (working|responding|reporting)|\brange\b|\bmesh\b|\brouters?\b|repeater|\blqi\b|interference|\bdelay|\bslow\b|\blag|unreliable|\blost\b|randomly/i,
  },
  {
    id: "choosing",
    label: "Choosing & experiences",
    re: /advice|recommend|looking for|which (one|device|switch|sensor|bulb)|does (it|this|the|anyone)|works? for anyone|anyone (use|using|tried|have)|experiences?|\breview\b|alternative|worth (it|buying)|\bvs\.?\b|compatible|planning/i,
  },
];
const OTHER = { id: "other", label: "Other" };

function categorise(text) {
  const t = String(text || "");
  const hits = CATEGORIES.filter((c) => c.re.test(t)).map((c) => c.id);
  return hits.length ? hits.slice(0, 2) : [OTHER.id];
}

// ---------------------------------------------------------------------------
// What to search for, per device. Tuya-style devices by their manufacturer
// code (the model, TS011F and the like, is shared by hundreds of products);
// others by model, with the maker's name added when the model alone is too
// short to mean one product.
const GENERIC_MODEL = /^(ts\d{3,4}[a-z]?|unk.*|unknown|none|null)$/i;
const TUYA_CODE = /^_T[ZY]/;

function searchTerm(manufacturer, model) {
  const m = String(model || "").trim();
  const maker = String(manufacturer || "").trim();
  if (TUYA_CODE.test(maker)) return maker;
  if (!m || GENERIC_MODEL.test(m) || m.length < 3) return null;
  const quoted = /[^A-Za-z0-9]/.test(m) ? `"${m}"` : m;
  if (m.replace(/[^a-z0-9]/gi, "").length < 6) {
    const word = maker.split(/[\s,]+/)[0];
    return word && !/^unknown$/i.test(word) ? `${quoted} ${word}` : null;
  }
  return quoted;
}

/** The part of a search term that must really appear: the model or Tuya code. */
function needleOf(manufacturer, model) {
  return TUYA_CODE.test(String(manufacturer || "")) ? String(manufacturer) : String(model || "");
}
const squash = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Does this text really name the device (ignoring case, spaces and punctuation)? */
function mentions(text, needle) {
  const n = squash(needle);
  return n.length >= 3 && squash(text).includes(n);
}

// ---------------------------------------------------------------------------
// Links back to this site, in a post's text: which device pages and pairs it
// points at. Device keys are "<manufacturer slug>/<model slug>".
const slugify = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function linksBack(text) {
  if (!String(text || "").includes(ASK_MARK)) return { devices: [], pairs: [] };
  const devices = new Set();
  const pairs = new Set();
  const re = new RegExp(`https?://${SITE.replace(/\./g, "\\.")}/[^\\s"'<>)\\]]+`, "gi");
  for (const raw of String(text || "").match(re) || []) {
    let u;
    try {
      u = new URL(raw.replace(/&amp;/g, "&"));
    } catch (e) {
      continue;
    }
    const p = u.pathname.replace(/^\/uat\//, "/");
    const q = u.searchParams;
    if (/\/pair\.html$/.test(p) && q.get("source") && q.get("target")) {
      pairs.add(`${q.get("source")}~${q.get("target")}`);
      devices.add(q.get("source"));
      devices.add(q.get("target"));
    } else if (/\/device\.html$/.test(p) && q.get("manufacturer") && q.get("model")) {
      devices.add(`${slugify(q.get("manufacturer"))}/${slugify(q.get("model"))}`);
    } else {
      const m = p.match(/^\/d\/([^/]+)\/([^/]+?)(?:\.html|\/)?$/);
      if (m) devices.add(`${m[1]}/${m[2]}`);
    }
  }
  return { devices: [...devices], pairs: [...pairs] };
}

// ---------------------------------------------------------------------------
// The file: { generated_at, sources, categories, labels, searched, threads }.
// threads: { id, source, where, url, title, created, active, replies,
//   status: "answered" | "closed" | "open", categories, devices, pairs,
//   asked_here }.

function emptyDoc() {
  return { generated_at: null, sources: [], categories: [...CATEGORIES.map(({ id, label }) => ({ id, label })), OTHER], labels: {}, models: {}, searched: {}, threads: [] };
}

/** Replace what one device's search found. Threads no device points at any more are dropped. */
function setDeviceThreads(doc, key, found) {
  const byId = new Map(doc.threads.map((t) => [t.id, t]));
  for (const t of doc.threads) t.devices = t.devices.filter((d) => d !== key || t.asked_here);
  for (const f of found) {
    const t = byId.get(f.id);
    if (t) {
      Object.assign(t, { ...f, devices: t.devices, pairs: t.pairs, asked_here: t.asked_here });
      if (!t.devices.includes(key)) t.devices.push(key);
    } else {
      const n = { pairs: [], asked_here: false, ...f, devices: [key] };
      byId.set(n.id, n);
      doc.threads.push(n);
    }
  }
  doc.threads = doc.threads.filter((t) => t.devices.length || t.pairs.length);
}

/** Add a post that links back here: tied to exactly the devices and pairs it links to. */
function addLinkBack(doc, thread, back) {
  if (!back.devices.length && !back.pairs.length) return;
  const { text, body, ...clean } = thread;
  thread = clean;
  let t = doc.threads.find((x) => x.id === thread.id);
  if (!t) {
    t = { pairs: [], devices: [], ...thread };
    doc.threads.push(t);
  } else Object.assign(t, { ...thread, devices: t.devices, pairs: t.pairs });
  t.asked_here = true;
  for (const d of back.devices) if (!t.devices.includes(d)) t.devices.push(d);
  for (const p of back.pairs) if (!t.pairs.includes(p)) t.pairs.push(p);
}

/** Devices to search this run: never searched first, then longest ago. */
function pickDevices(devices, searched, limit) {
  return [...devices]
    .filter((d) => d.term)
    .sort((a, b) => String(searched[a.key] || "").localeCompare(String(searched[b.key] || "")) || a.key.localeCompare(b.key))
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// Fetching. `http` is fetch (injected for tests); `sleep` likewise.

const FORUM = "https://community.home-assistant.io";
const GITHUB_REPOS = {
  "Koenkk/zigbee2mqtt": "Zigbee2MQTT",
  "Koenkk/zigbee-herdsman-converters": "Zigbee2MQTT devices",
  "zigpy/zha-device-handlers": "ZHA quirks",
  "home-assistant/core": "Home Assistant",
};

async function getJson(http, url, opts = {}, sleep, tries = 4) {
  for (let i = 0; i < tries; i++) {
    const res = await http(url, opts);
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers && res.headers.get && res.headers.get("retry-after")) || 15 * (i + 1);
      await sleep(wait * 1000);
      continue;
    }
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json();
  }
  throw new Error(`${url}: still rate-limited after ${tries} tries`);
}

function forumThreads(json) {
  const blurbs = new Map((json.posts || []).map((p) => [p.topic_id, p.blurb || ""]));
  return (json.topics || [])
    .filter((t) => t.archetype !== "private_message" && t.visible !== false)
    .map((t) => ({
      id: `ha:${t.id}`,
      source: "ha_forum",
      where: "Home Assistant forum",
      url: `${FORUM}/t/${t.slug}/${t.id}`,
      title: t.title,
      created: t.created_at,
      active: t.last_posted_at || t.bumped_at || t.created_at,
      replies: Math.max(0, (t.posts_count || 1) - 1),
      status: t.has_accepted_answer ? "answered" : t.closed ? "closed" : "open",
      categories: categorise(`${t.title} ${t.excerpt || ""} ${blurbs.get(t.id) || ""}`),
      text: `${t.title} ${t.excerpt || ""} ${blurbs.get(t.id) || ""}`,
    }));
}

// Opening posts only: a model named once deep inside a 1,000-reply thread
// doesn't make the thread about that device.
async function searchForum(http, sleep, term, needle, max) {
  const json = await getJson(http, `${FORUM}/search.json?q=${encodeURIComponent(`${term} in:first`)}`, { headers: { Accept: "application/json" } }, sleep);
  return forumThreads(json)
    .filter((t) => mentions(t.text, needle))
    .slice(0, max);
}

function githubIssueThread(i) {
  const repo = (i.repository_url || "").split("/repos/")[1] || "";
  return {
    id: `gh:${repo}#${i.number}`,
    source: "github",
    where: GITHUB_REPOS[repo] || repo,
    url: i.html_url,
    title: i.title,
    created: i.created_at,
    active: i.updated_at,
    replies: i.comments || 0,
    status: i.state === "closed" ? (i.state_reason === "completed" || i.pull_request ? "answered" : "closed") : "open",
    categories: categorise(`${i.title} ${String(i.body || "").slice(0, 600)}`),
    text: `${i.title} ${i.body || ""}`,
  };
}

async function searchGithubIssues(http, sleep, token, term, needle, max) {
  if (!token) return [];
  const repos = Object.keys(GITHUB_REPOS).map((r) => `repo:${r}`).join(" ");
  const url = `https://api.github.com/search/issues?per_page=${max}&q=${encodeURIComponent(`${term} ${repos}`)}`;
  const json = await getJson(http, url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } }, sleep);
  return (json.items || []).map(githubIssueThread).filter((t) => mentions(t.text, needle));
}

async function searchGithubDiscussions(http, sleep, token, term, max) {
  if (!token) return [];
  const query = `query($q:String!,$n:Int!){search(query:$q,type:DISCUSSION,first:$n){nodes{... on Discussion{number title url createdAt updatedAt isAnswered closed body comments{totalCount} repository{nameWithOwner}}}}}`;
  const repos = Object.keys(GITHUB_REPOS).map((r) => `repo:${r}`).join(" ");
  const json = await getJson(
    http,
    "https://api.github.com/graphql",
    { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ query, variables: { q: `${term} ${repos}`, n: max } }) },
    sleep
  );
  return (((json.data || {}).search || {}).nodes || [])
    .filter((d) => d && d.url)
    .map((d) => ({
      id: `gh:${d.repository.nameWithOwner}#${d.number}`,
      source: "github",
      where: GITHUB_REPOS[d.repository.nameWithOwner] || d.repository.nameWithOwner,
      url: d.url,
      title: d.title,
      created: d.createdAt,
      active: d.updatedAt,
      replies: (d.comments || {}).totalCount || 0,
      status: d.isAnswered ? "answered" : d.closed ? "closed" : "open",
      categories: categorise(`${d.title} ${String(d.body || "").slice(0, 600)}`),
      body: d.body,
      text: `${d.title} ${d.body || ""}`,
    }));
}

const PER_DEVICE = 10;

/** Most useful first: binding questions, then answered, then most recent. */
function rank(threads) {
  return [...threads].sort(
    (a, b) =>
      (b.categories.includes("binding") ? 1 : 0) - (a.categories.includes("binding") ? 1 : 0) ||
      (b.status === "answered" ? 1 : 0) - (a.status === "answered" ? 1 : 0) ||
      String(b.active).localeCompare(String(a.active))
  );
}

async function run({ doc, devices, http, sleep, token, limit = 50, log = console.log, now = new Date() }) {
  doc = doc && Array.isArray(doc.threads) ? doc : emptyDoc();
  doc.categories = emptyDoc().categories;
  doc.sources = ["Home Assistant forum", ...(token ? Object.values(GITHUB_REPOS) : [])];
  doc.models = doc.models || {};
  for (const d of devices) {
    doc.labels[d.key] = d.label;
    doc.models[d.key] = [d.manufacturer, d.model];
  }

  // Posts made from the site's "Ask about this" button.
  try {
    const forum = await getJson(http, `${FORUM}/search.json?q=${encodeURIComponent(`"${ASK_MARK}" order:latest`)}`, { headers: { Accept: "application/json" } }, sleep);
    for (const t of forumThreads(forum)) {
      const id = t.id.slice(3);
      await sleep(2500);
      const topic = await getJson(http, `${FORUM}/t/${id}.json`, { headers: { Accept: "application/json" } }, sleep).catch(() => null);
      const first = topic && topic.post_stream && topic.post_stream.posts && topic.post_stream.posts[0];
      if (first) addLinkBack(doc, t, linksBack(first.cooked));
    }
  } catch (e) {
    log(`Links back (forum): ${e.message}`);
  }
  try {
    for (const t of await searchGithubDiscussions(http, sleep, token, `"${ASK_MARK}"`, 20)) {
      const { body, ...thread } = t;
      addLinkBack(doc, thread, linksBack(body));
    }
  } catch (e) {
    log(`Links back (GitHub): ${e.message}`);
  }

  let done = 0;
  for (const d of pickDevices(devices, doc.searched, limit)) {
    try {
      await sleep(3000);
      const plain = await searchForum(http, sleep, d.term, d.needle, 8);
      await sleep(3000);
      const binding = await searchForum(http, sleep, `${d.term} bind`, d.needle, 5);
      let gh = [];
      if (token) {
        await sleep(2200);
        gh = await searchGithubIssues(http, sleep, token, d.term, d.needle, 6);
        await sleep(2200);
        gh = gh.concat((await searchGithubDiscussions(http, sleep, token, d.term, 4)).filter((t) => mentions(t.text, d.needle)));
      }
      const seen = new Set();
      const all = rank([...binding, ...plain, ...gh].filter((t) => !seen.has(t.id) && seen.add(t.id)))
        .slice(0, PER_DEVICE)
        .map(({ text, body, ...t }) => t);
      setDeviceThreads(doc, d.key, all);
      doc.searched[d.key] = now.toISOString();
      done++;
    } catch (e) {
      log(`${d.key}: ${e.message}; stopping here, the next run carries on.`);
      break;
    }
  }
  doc.threads.sort((a, b) => String(b.active).localeCompare(String(a.active)));
  doc.generated_at = now.toISOString();
  log(`Searched ${done} device(s); ${doc.threads.length} threads on file.`);
  return doc;
}

/** The devices to search, from the database's own files. */
function devicesFrom({ index, behaviour, answers, names }) {
  const out = new Map();
  const add = (key, manufacturer, model) => {
    if (!key || out.has(key) || !manufacturer || !model) return;
    const name = names && names[key];
    out.set(key, { key, manufacturer, model, label: name ? `${name} (${manufacturer} ${model})` : `${manufacturer} ${model}`, term: searchTerm(manufacturer, model), needle: needleOf(manufacturer, model) });
  };
  for (const e of index || []) add(`${e.manufacturer_slug}/${e.model_slug}`, e.manufacturer, e.model);
  for (const src of [behaviour, answers])
    for (const [k, v] of Object.entries((src && (src.devices || src)) || {})) if (v && typeof v === "object") add(k, v.manufacturer, v.model);
  return [...out.values()];
}

module.exports = { mentions, needleOf, ASK_MARK, SITE, CATEGORIES, OTHER, categorise, searchTerm, linksBack, setDeviceThreads, addLinkBack, pickDevices, forumThreads, githubIssueThread, rank, run, devicesFrom, emptyDoc };
