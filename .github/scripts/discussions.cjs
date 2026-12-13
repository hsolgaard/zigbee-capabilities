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
// UAT 22: the prefilled post's last line is now neutral and useful in its
// own right ("Device specifications and community test results: <link>").
// Posts made before still carry ASK_MARK, so both are recognised.
const LINK_LINE = "Device specifications and community test results";
const ASK_MARKS = [LINK_LINE, ASK_MARK];

// ---------------------------------------------------------------------------
// Kinds (UAT 21). Not everything found is a discussion: GitHub also holds
// code changes (pull requests adding or fixing a device's support) and
// requests to support a new device. Those are kept apart from questions, so
// the feed stays about people's questions and the device page can show a
// short support history instead.
const CHANGE_TITLE = /^(feat|fix|chore|refactor|docs|build|perf|revert)(\([^)]*\))?!?:|^(add(ed|s)?|bump|initial support|update[ds]?|support) |whitelabel/i;
const REQUEST_TITLE = /new device support|device support request|support request|^\[?request\]?|add support for|please add|^\[?(feature|device) request/i;

/** "question" | "request" | "change". Only GitHub items can be the last two. */
function kindOf({ source, title, isPullRequest }) {
  if (source !== "github") return "question";
  if (isPullRequest || CHANGE_TITLE.test(String(title || ""))) return "change";
  if (REQUEST_TITLE.test(String(title || ""))) return "request";
  return "question";
}

/**
 * The opening text with GitHub's issue-template scaffolding taken out: its
 * headings ("### What happened?"), prompts, checkboxes, HTML comments and
 * fenced code. Left in, a template that mentions binding or configuring
 * made every new-device request look like a binding or settings question.
 */
function openingText(body, max = 600) {
  return String(body || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .split(/\r?\n/)
    .filter((l) => !/^\s*(#{1,6}\s|\*\*[^*]+\*\*\s*:?\s*$|[-*]\s*\[[ xX]\]|_?no response_?$|>)/i.test(l))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

// ---------------------------------------------------------------------------
// Topics, for questions: from words in the title first, then the opening
// text. A question gets up to two, in this order of priority. Nothing is
// categorised by hand.
const CATEGORIES = [
  {
    id: "binding",
    label: "Binding & working together",
    re: /\b(un)?bind(s|ing|ed)?\b|\bbindings?\b|two[- ]way|multi[- ]?way|work(s|ing)? together|\bin sync\b|keep .* in sync|direct(ly)? control|\bzigbee groups?\b|\bgroups? binding|without (home assistant|ha|the hub|a hub|the coordinator)|even when (home assistant|ha) is (down|off)|control(s|ling)? (the |a |my )?(light|lights|bulb|bulbs|relay|switch)|(remote|switch|button|dimmer)s? (with|to control) /i,
  },
  {
    id: "pairing",
    label: "Pairing & adding",
    re: /\bpair(s|ing|ed)?\b|\bre-?pair|\bjoin(s|ing|ed)?\b|interview|factory reset|\breset(ting)?\b|add(ing)? (the |a |my |new )?device|can'?t (add|find|detect|see)|not (detected|discovered|found|showing)|won'?t (pair|join|connect)|detected as|wrong (device|model|image)/i,
  },
  {
    id: "settings",
    label: "Settings & modes",
    re: /detach|decoupl|relay mode|switch (type|mode)|operat(ion|ing) mode|power[- ]on (behaviou?r|state)|\bsettings?\b|configur|parameter|indicator|backlight|\bled (mode|light)|calibrat|sensitivity|reporting interval|child lock|inching|countdown/i,
  },
  {
    id: "lights",
    label: "Lights: brightness & colour",
    re: /colou?rs?\b|colou?r (mode|temp)|brightness|\bdimming\b|\bdim(s|med)?\b|colour temperature|color temperature|\bcct\b|flicker|transition|\bwarm white\b/i,
  },
  {
    id: "readings",
    label: "Readings & state",
    re: /wrong (value|reading|data|unit)|\breadings?\b|\bvalues?\b|power (usage|consumption|monitoring|measurement)|\benergy\b|\bvoltage\b|\bcurrent\b|\bwatts?\b|summation|temperature|humidity|\blux\b|illuminance|battery (level|percent|%)|occupancy|presence|(state|status) (not|never|doesn.?t|isn.?t|stays|always)|not updat|doesn.?t update|unknown state|wrong state/i,
  },
  {
    id: "automations",
    label: "Buttons & automations",
    re: /automation|blueprint|node[- ]?red|\btriggers?\b|button press|(short|double|long|triple)[ _-]?press|\bpress(es)?\b|\bactions?\b|\bevents?\b|\bscenes?\b|controllerx/i,
  },
  {
    id: "reliability",
    label: "Drop-outs & reliability",
    re: /unavailable|drop(s|ping|ped)? (off|out)|disconnect|offline|keeps? (losing|dropping|disconnecting)|stops? (working|responding|reporting)|\brange\b|\bmesh\b|\brouters?\b|repeater|\blqi\b|interference|\bdelay|\bslow\b|\blag|unreliable|\blost\b|randomly|chatty/i,
  },
  {
    id: "firmware",
    label: "Firmware & updates",
    re: /firmware|\bota\b|over[- ]the[- ]air|update (file|available|failed)|\bupgrad|\bfw\b/i,
  },
  {
    id: "choosing",
    label: "Choosing & compatibility",
    re: /advice|recommend|looking for|which (one|device|switch|sensor|bulb)|does (it|this|the|anyone)|works? for anyone|will .{1,40} work|work(s)? with|out of the box|compatib|anyone (use|using|tried|have)|experiences?|\breview\b|alternative|worth (it|buying)|\bvs\.?\b|planning/i,
  },
];
const OTHER = { id: "other", label: "Other" };
const KINDS = [
  { id: "question", label: "Questions & problems" },
  { id: "request", label: "Support requests" },
  { id: "change", label: "Support changes" },
];

/** Topics for a question: the title's first, then the opening text's. */
function categorise(title, opening = "") {
  const fromTitle = CATEGORIES.filter((c) => c.re.test(String(title || ""))).map((c) => c.id);
  const fromText = CATEGORIES.filter((c) => !fromTitle.includes(c.id) && c.re.test(String(opening || ""))).map((c) => c.id);
  const hits = [...fromTitle, ...fromText];
  return hits.length ? hits.slice(0, 2) : [OTHER.id];
}

/** kind + categories for one thread (categories only for questions). */
function classify({ source, title, opening, isPullRequest }) {
  const kind = kindOf({ source, title, isPullRequest });
  return { kind, categories: kind === "question" ? categorise(title, opening) : [] };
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

const mentionsAny = (text, needles) => [].concat(needles).some((n) => mentions(text, n));

// ---------------------------------------------------------------------------
// Links back to this site, in a post's text: which device pages and pairs it
// points at. Device keys are "<manufacturer slug>/<model slug>".
const slugify = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function linksBack(text) {
  if (!ASK_MARKS.some((m) => String(text || "").includes(m))) return { devices: [], pairs: [] };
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
//   status: "answered" | "merged" | "done" | "closed" | "open" (see
//   githubStatus), categories, devices, pairs,
//   asked_here }.

function emptyDoc() {
  return { generated_at: null, sources: [], kinds: KINDS, categories: [...CATEGORIES.map(({ id, label }) => ({ id, label })), OTHER], labels: {}, models: {}, searched: {}, threads: [] };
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
      ...classify({ source: "ha_forum", title: t.title, opening: `${t.excerpt || ""} ${blurbs.get(t.id) || ""}` }),
      text: `${t.title} ${t.excerpt || ""} ${blurbs.get(t.id) || ""}`,
    }));
}

// Opening posts only: a model named once deep inside a 1,000-reply thread
// doesn't make the thread about that device.
async function searchForum(http, sleep, term, needles, max) {
  const json = await getJson(http, `${FORUM}/search.json?q=${encodeURIComponent(`${term} in:first`)}`, { headers: { Accept: "application/json" } }, sleep);
  return forumThreads(json)
    .filter((t) => mentionsAny(t.text, needles))
    .slice(0, max);
}

/**
 * What a GitHub issue or pull request's state really means (UAT 22). A
 * closed issue isn't an answered question, and a closed pull request isn't
 * a merged one:
 *   pull request: "merged" (merged_at set), "closed" (closed unmerged), "open";
 *   issue: "done" (closed as completed), "closed" (closed otherwise), "open".
 * "answered" is kept for an accepted answer: the forum's solved mark, or a
 * GitHub discussion marked answered.
 */
function githubStatus(i) {
  if (i.pull_request) return i.pull_request.merged_at ? "merged" : i.state === "closed" ? "closed" : "open";
  if (i.state !== "closed") return "open";
  return i.state_reason === "completed" ? "done" : "closed";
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
    status: githubStatus(i),
    ...classify({ source: "github", title: i.title, opening: openingText(i.body), isPullRequest: !!i.pull_request }),
    text: `${i.title} ${i.body || ""}`,
  };
}

async function searchGithubIssues(http, sleep, token, term, needles, max) {
  if (!token) return [];
  const repos = Object.keys(GITHUB_REPOS).map((r) => `repo:${r}`).join(" ");
  const url = `https://api.github.com/search/issues?per_page=${max}&q=${encodeURIComponent(`${term} ${repos}`)}`;
  const json = await getJson(http, url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } }, sleep);
  return (json.items || []).map(githubIssueThread).filter((t) => mentionsAny(t.text, needles));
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
      ...classify({ source: "github", title: d.title, opening: openingText(d.body) }),
      body: d.body,
      text: `${d.title} ${d.body || ""}`,
    }));
}

const PER_DEVICE = 10;
const PER_DEVICE_SUPPORT = 4;

/** Most useful first: binding questions, then answered, then most recent. */
function rank(threads) {
  return [...threads].sort(
    (a, b) =>
      (b.categories.includes("binding") ? 1 : 0) - (a.categories.includes("binding") ? 1 : 0) ||
      (b.status === "answered" ? 2 : b.status === "done" ? 1 : 0) - (a.status === "answered" ? 2 : a.status === "done" ? 1 : 0) ||
      String(b.active).localeCompare(String(a.active))
  );
}

async function run({ doc, devices, http, sleep, token, limit = 50, log = console.log, now = new Date(), exclusions = null }) {
  doc = doc && Array.isArray(doc.threads) ? doc : emptyDoc();
  doc.categories = emptyDoc().categories;
  doc.kinds = KINDS;
  doc.sources = ["Home Assistant forum", ...(token ? Object.values(GITHUB_REPOS) : [])];
  // Threads stored before kinds existed: classified from their titles until
  // their device's next search brings the opening text too.
  // Until then, a question keeps the topics its text gave it before, behind
  // its title's; "support" is no longer a topic.
  const ids = new Set(CATEGORIES.map((c) => c.id));
  for (const t of doc.threads) {
    if (t.kind) continue;
    const prev = (t.categories || []).filter((c) => ids.has(c));
    const r = classify({ source: t.source, title: t.title });
    if (r.kind === "question") {
      const merged = [...r.categories.filter((c) => c !== OTHER.id), ...prev.filter((c) => !r.categories.includes(c))];
      r.categories = merged.length ? merged.slice(0, 2) : [OTHER.id];
    }
    Object.assign(t, r);
  }
  // Statuses stored before UAT 22 counted any closed GitHub issue or pull
  // request as answered. Until their device is searched again: an issue
  // closed as done is "done", a pull request is just "closed" (whether it
  // was merged isn't known yet), and discussions keep "answered".
  // Why "done" is exact for issues, not a guess: the old code only marked an
  // issue "answered" when GitHub's state_reason was "completed" (closed for
  // any other reason, it was stored as "closed"), so every stored answered
  // issue was closed as completed. Pull requests were "answered" whenever
  // closed, merged or not, so for them "closed" is the honest fallback.
  if ((doc.status_version || 1) < 2) {
    for (const t of doc.threads) {
      if (t.source !== "github" || t.status !== "answered") continue;
      if (/\/pull\//.test(t.url)) t.status = "closed";
      else if (/\/issues\//.test(t.url)) t.status = "done";
    }
    doc.status_version = 2;
  }
  doc.models = doc.models || {};
  doc.aliases = {};
  for (const d of devices) {
    if (d.aliases && d.aliases.length) doc.aliases[d.key] = d.aliases;
    doc.labels[d.key] = d.label;
    doc.models[d.key] = [d.manufacturer, d.model];
  }

  // Posts made from the site's "Ask about this" button.
  try {
    const found = [];
    for (const mark of ASK_MARKS) {
      const forum = await getJson(http, `${FORUM}/search.json?q=${encodeURIComponent(`"${mark}" order:latest`)}`, { headers: { Accept: "application/json" } }, sleep);
      for (const t of forumThreads(forum)) if (!found.some((f) => f.id === t.id)) found.push(t);
      await sleep(2500);
    }
    for (const t of found) {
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
    for (const mark of ASK_MARKS)
      for (const t of await searchGithubDiscussions(http, sleep, token, `"${mark}"`, 20)) {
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
      // A thread counts if it names the device by its model (or Tuya code)
      // or by a known product code (aliases, see devicesFrom).
      const needles = [d.needle, ...(d.aliases || [])];
      const plain = await searchForum(http, sleep, d.term, needles, 8);
      await sleep(3000);
      const binding = await searchForum(http, sleep, `${d.term} bind`, needles, 5);
      let byAlias = [];
      for (const alias of d.aliases || []) {
        await sleep(3000);
        byAlias = byAlias.concat(await searchForum(http, sleep, alias, needles, 5));
      }
      let gh = [];
      if (token) {
        for (const term of [d.term, ...(d.aliases || [])]) {
          await sleep(2200);
          gh = gh.concat(await searchGithubIssues(http, sleep, token, term, needles, 6));
          await sleep(2200);
          gh = gh.concat((await searchGithubDiscussions(http, sleep, token, term, 4)).filter((t) => mentionsAny(t.text, needles)));
        }
      }
      const seen = new Set();
      // Excluded threads are dropped before ranking, so they never take one
      // of the device's places (UAT 24).
      const exLib = exclusions ? require("./discussion-exclusions.cjs") : null;
      const found = [...binding, ...plain, ...byAlias, ...gh].filter(
        (t) => !seen.has(t.id) && seen.add(t.id) && !(exLib && exLib.excludedFor(exclusions, t.id, d.key))
      );
      // Up to 10 questions, plus a few support requests and changes for the
      // device page's support history.
      const all = [
        ...rank(found.filter((t) => t.kind === "question")).slice(0, PER_DEVICE),
        ...found.filter((t) => t.kind !== "question").sort((a, b) => String(b.active).localeCompare(String(a.active))).slice(0, PER_DEVICE_SUPPORT),
      ].map(({ text, body, ...t }) => t);
      setDeviceThreads(doc, d.key, all);
      doc.searched[d.key] = now.toISOString();
      done++;
    } catch (e) {
      log(`${d.key}: ${e.message}; stopping here, the next run carries on.`);
      break;
    }
  }
  // Threads taken off the site after a report stay off (UAT 23).
  if (exclusions) require("./discussion-exclusions.cjs").apply(doc, exclusions);
  doc.threads.sort((a, b) => String(b.active).localeCompare(String(a.active)));
  doc.generated_at = now.toISOString();
  // How long a full round of searches takes at this size, for the site's
  // wording ("each device is searched about every N days").
  doc.searchable_devices = devices.filter((d) => d.term).length;
  doc.per_run = limit;
  log(`Searched ${done} device(s); ${doc.threads.length} threads on file.`);
  return doc;
}

/** The devices to search, from the database's own files. */
/**
 * Other names a device goes by in discussions (UAT 22): the product code
 * Zigbee2MQTT knows it by when that differs from what it reports, e.g. IKEA
 * "RODRET Dimmer" is sold as E2201. Not for Tuya-style devices, whose codes
 * are shared by many products, and never a generic or very short code.
 */
function aliasesOf(manufacturer, model, z2mModels) {
  if (TUYA_CODE.test(String(manufacturer || "")) || !z2mModels) return [];
  const code = z2mModels[model];
  if (!code || GENERIC_MODEL.test(code) || squash(code) === squash(model)) return [];
  // A usable search term: letters and digits, at least 5 characters, not a
  // wildcard ("E22xx") or a list ("E2001/E2002").
  const c = squash(code);
  if (c.length < 5 || !/[a-z]/.test(c) || !/\d/.test(c) || /x{2}|\dx\d/i.test(code) || /[/,]/.test(code)) return [];
  return [code];
}

function devicesFrom({ index, behaviour, answers, names, z2mModels }) {
  const out = new Map();
  const add = (key, manufacturer, model) => {
    if (!key || out.has(key) || !manufacturer || !model) return;
    const name = names && names[key];
    out.set(key, {
      key,
      manufacturer,
      model,
      label: name ? `${name} (${manufacturer} ${model})` : `${manufacturer} ${model}`,
      term: searchTerm(manufacturer, model),
      needle: needleOf(manufacturer, model),
      aliases: aliasesOf(manufacturer, model, z2mModels),
    });
  };
  for (const e of index || []) add(`${e.manufacturer_slug}/${e.model_slug}`, e.manufacturer, e.model);
  for (const src of [behaviour, answers])
    for (const [k, v] of Object.entries((src && (src.devices || src)) || {})) if (v && typeof v === "object") add(k, v.manufacturer, v.model);
  return [...out.values()];
}

module.exports = { githubStatus, aliasesOf, LINK_LINE, ASK_MARKS, mentionsAny, kindOf, openingText, classify, KINDS, mentions, needleOf, ASK_MARK, SITE, CATEGORIES, OTHER, categorise, searchTerm, linksBack, setDeviceThreads, addLinkBack, pickDevices, forumThreads, githubIssueThread, rank, run, devicesFrom, emptyDoc };
