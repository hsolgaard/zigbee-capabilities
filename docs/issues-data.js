// Binding tests (data/behaviour.json) and known issues
// (data/known-issues.json): what people saw when they actually used a
// device, as opposed to what its signature declares. Both files are built
// by the index rebuild; this module only fetches and renders them.

import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2027.01.01";
import { byFirmwareName } from "./firmware-updates.js?v=2027.01.01";

const RAW = `https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data`;
export const BEHAVIOUR_URL = `${RAW}/behaviour.json`;
export const KNOWN_ISSUES_URL = `${RAW}/known-issues.json`;
export const ISSUE_URL = (n) => `https://github.com/${CAPABILITY_DB_REPO}/issues/${n}`;

export function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

async function getJson(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export const fetchBehaviour = () => getJson(BEHAVIOUR_URL);
export const fetchKnownIssues = () => getJson(KNOWN_ISSUES_URL);

/** Device key used by both files: "<manufacturer_slug>/<model_slug>". */
export const deviceKeyOf = (r) => `${r.manufacturerSlug || r.manufacturer_slug}/${r.modelSlug || r.model_slug}`;

// ---- Binding tests ----

export const RESULT_LABEL = {
  works: "worked",
  partial: "partly worked",
  stored_ignored: "accepted but ignored",
  rejected: "refused",
};
const BEHAVIOUR_TEXT = {
  direct_binding: { label: "Direct binding", phrase: "binding it directly to lights" },
  group_binding: { label: "Group binding", phrase: "binding it to a group" },
};
const RESULT_ORDER = ["works", "partial", "stored_ignored", "rejected"];

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function countsText(counts) {
  return RESULT_ORDER.filter((r) => counts[r])
    .map((r) => `${RESULT_LABEL[r]} for ${counts[r]}`)
    .join(", ");
}

/** One line a buyer can act on, e.g. "3 tests binding it to a group: it worked for 2, accepted but ignored for 1." */
export function bindingSentence(behaviour, b) {
  const total = Object.values(b.counts || {}).reduce((s, n) => s + n, 0);
  const t = BEHAVIOUR_TEXT[behaviour] || { phrase: behaviour.replace(/_/g, " ") };
  if (total === 1) {
    const r = Object.keys(b.counts)[0];
    return `1 test ${t.phrase}: it ${RESULT_LABEL[r] || r}.`;
  }
  return `${total} tests ${t.phrase}: it ${countsText(b.counts)}.`;
}

// ---- Binding evidence in layers (1.17.0) ----
// dev.binding.direct|group: when this device controls others; dev.controlled_by.direct|group:
// when others control it. Each: { accepted, refused, works: {yes, some, no, not_sure}, reports,
// homes, by_firmware: {fw: same layers}, models: {"mfr/model": n}, seen: {presses, followed, missed} }.

const MODE_TEXT = {
  binding: { direct: "Controls other devices directly", group: "Controls a group" },
  controlled_by: { direct: "Controlled directly by another device", group: "Controlled through a group" },
};

/** "accepted 12 · refused 1" and "works 7 · some of the time 1 · doesn't 2 · not sure 2". */
export function layerTexts(l) {
  const acc = [l.accepted ? `accepted ${l.accepted}` : "", l.refused ? `refused ${l.refused}` : ""].filter(Boolean).join(" · ");
  const w = l.works || {};
  const works = [w.yes ? `works ${w.yes}` : "", w.some ? `some of the time ${w.some}` : "", w.no ? `doesn't work ${w.no}` : "", w.not_sure ? `not sure ${w.not_sure}` : ""]
    .filter(Boolean)
    .join(" · ");
  return { acc, works };
}

/** Watched presses in words (UAT 16): only presses that could be judged
 *  count. A press that asked for the state the light was already in (an
 *  On when it was on) can't show whether the binding worked, so it's left
 *  out: "followed 9 of 10 presses (11 couldn't be judged)". "" when none. */
export function pressesText(seen) {
  if (!seen || !seen.presses) return "";
  const followed = seen.followed || 0;
  const judged = followed + (seen.missed || 0);
  const unjudged = seen.presses - judged;
  if (!judged) return `${plural(seen.presses, "press", "presses")} watched, none could be judged`;
  return `followed ${followed} of ${plural(judged, "press", "presses")}${unjudged > 0 ? ` (${unjudged} couldn't be judged)` : ""}`;
}

/** Homes needed before a result that works is "Proven" (UAT 16): one home
 *  could have answered wrongly. */
export const PROVEN_HOMES = 2;
/** The verdict's words: "Works in 1 home" until a second home agrees.
 *  In between (UAT 32): several separate bindings of the pair working in
 *  that one home, which rules out a single odd device but not the setup. */
export function kindText(kind, homes, texts, separate = 0) {
  if (kind === "good") {
    if ((homes || 0) >= PROVEN_HOMES) return "Proven";
    if ((homes || 1) === 1) return (separate || 0) >= 2 ? `Works in 1 home, ${separate} bindings` : "Works in 1 home";
    return "Works";
  }
  return texts[kind];
}

/** A verdict for a set of layers: good, warn, bad or part (accepted, not tried). */
export function layerKind(l) {
  const w = l.works || {};
  const tried = (w.yes || 0) + (w.some || 0) + (w.no || 0);
  if (!l.accepted && l.refused) return "bad";
  if (tried) return w.yes === tried && !l.refused ? "good" : w.yes || w.some ? "warn" : "bad";
  return l.accepted ? "part" : "none";
}


function layeredRow(part, mode, l, nameOf = null) {
  const { acc, works } = layerTexts(l);
  const kind = layerKind(l);
  const cls = { good: "test-ok", warn: "test-mixed", bad: "test-bad", part: "test-mixed", none: "test-mixed" }[kind];
  const fws = Object.entries(byFirmwareName(l.by_firmware, nameOf))
    .map(([fw, f]) => {
      const t = layerTexts(f);
      return `${escapeHtml(fw)}: ${escapeHtml([t.acc, t.works].filter(Boolean).join("; "))}`;
    })
    .join("<br>");
  // The devices it was bound with, each with its own verdict, linked to its page.
  const partners = Object.entries(l.partners || {})
    .sort((a, b) => (b[1].works.yes || 0) - (a[1].works.yes || 0) || b[1].reports - a[1].reports)
    .slice(0, 12)
    .map(([, p]) => {
      const k = layerKind(p);
      const chip = { good: "works", warn: "mixed", bad: p.accepted ? "doesn't work" : "refused", part: "accepted, not tried", none: "" }[k];
      const cls = { good: "test-ok", warn: "test-mixed", bad: "test-bad", part: "test-mixed", none: "test-mixed" }[k];
      const href = `device.html?manufacturer=${encodeURIComponent(p.manufacturer || "")}&model=${encodeURIComponent(p.model || "")}`;
      return `<li><a href="${href}">${escapeHtml([p.manufacturer, p.model].filter(Boolean).join(" "))}</a> <span class="test-badge ${cls}">${escapeHtml(chip)}</span> <span class="muted small">${escapeHtml(plural(p.reports, "report"))}</span></li>`;
    })
    .join("");
  const homes = l.homes ? `, from ${plural(l.homes, "home")}` : "";
  return `<li><span class="test-badge ${cls}">${escapeHtml(MODE_TEXT[part][mode])}</span>
    <div><strong>${part === "binding" ? "Accepted by the device" : "Accepted by the device controlling it"}:</strong> ${escapeHtml(acc || "no reports")}</div>
    <div><strong>Works when tried:</strong> ${escapeHtml(works || "nobody has said yet")}</div>
    <div class="muted small">${plural(l.reports || 0, "report")}${homes}${pressesText(l.seen) ? `. Lost-binding watching: ${pressesText(l.seen)}` : ""}.</div>
    ${partners ? `<div class="small"><strong>${part === "binding" ? "Bound to" : "Bound from"}:</strong><ul class="partners">${partners}</ul></div>` : ""}
    ${setupHtml(l)}
    ${fws ? `<details class="small"><summary>By firmware</summary>${fws}</details>` : ""}</li>`;
}

/**
 * What setup the device had when bindings worked or didn't (schema 2
 * reports, ZHA Bindings Manager 1.18.0+): each setting's results by value,
 * and where the setting comes from (the quirk ZHA loads for it). Shown as
 * working with how many homes, not as percentages; "needed" only once a
 * value has worked in at least 2 homes and another value hasn't.
 */
const valueText = (kind, v) => (kind === "on_off" ? (v === "on" ? "On" : v === "off" ? "Off" : v) : v);
function strengthText(c) {
  const k = layerKind(c);
  const homes = c.homes || 0;
  const where = homes > 1 ? `${homes} homes` : homes === 1 ? "1 home" : plural(c.reports || 0, "report");
  if (k === "good") return homes > 1 ? `works (${where})` : "worked once";
  if (k === "warn") return `mixed results (${where})`;
  if (k === "bad") return c.accepted ? `didn't work (${where})` : `refused (${where})`;
  if (k === "part") return `accepted, not tried yet (${where})`;
  return where;
}
function quirkSource(names, byQuirk) {
  const real = Object.keys(names || {}).filter((n) => n !== "none");
  if (!real.length || Object.keys(names).length !== real.length || real.length > 1) return "";
  const q = (byQuirk || {})[real[0]] || {};
  const kind = q.builtin === true ? "built into ZHA, loaded automatically" : q.builtin === false ? "a custom quirk you need to add" : "ZHA";
  return `from the ${real[0]} quirk (${kind})`;
}
export function setupHtml(l) {
  const settings = Object.entries(l.by_setting || {});
  const quirks = Object.entries(l.by_quirk || {});
  if (!settings.length && !quirks.length) return "";
  const rows = settings.map(([key, st]) => {
    const vals = Object.entries(st.values || {}).sort((a, b) => (b[1].homes || 0) - (a[1].homes || 0));
    const kinds = vals.map(([, c]) => layerKind(c));
    const good = vals.filter(([, c]) => layerKind(c) === "good" && (c.homes || 0) >= 2);
    const differs = vals.length > 1 && new Set(kinds).size > 1 && kinds.includes("good");
    const needed = good.length === 1 && vals.some(([v, c]) => v !== good[0][0] && layerKind(c) === "bad");
    const src = quirkSource(st.quirks, l.by_quirk);
    const text = vals.map(([v, c]) => `${escapeHtml(valueText(st.kind, v))}: ${escapeHtml(strengthText(c))}`).join(" · ");
    return {
      differs,
      html: `<li>${needed ? `<span class="test-badge test-ok">Needed: ${escapeHtml(st.label)} ${escapeHtml(valueText(st.kind, good[0][0]).toLowerCase())}</span> ` : ""}<strong>${escapeHtml(
        st.label || key
      )}</strong>${src ? ` <span class="muted small">${escapeHtml(src)}</span>` : ""}<div class="small">${text}</div></li>`,
    };
  });
  const key = rows.filter((r) => r.differs);
  const rest = rows.filter((r) => !r.differs);
  const quirkLine = quirks.length
    ? `<div class="small"><strong>Quirk:</strong> ${quirks
        .map(([n, q]) =>
          escapeHtml(
            `${n === "none" ? "none" : n}${q.builtin === true ? " (built into ZHA)" : q.builtin === false ? " (custom)" : ""}: ${strengthText(q)}`
          )
        )
        .join(" · ")}</div>`
    : "";
  return `<div class="setup-block">
    ${key.length ? `<div class="small"><strong>What made the difference:</strong><ul class="partners">${key.map((r) => r.html).join("")}</ul></div>` : ""}
    ${quirkLine}
    ${rest.length ? `<details class="small"><summary>Settings these devices had (${rest.length})</summary><ul class="partners">${rest.map((r) => r.html).join("")}</ul></details>` : ""}
  </div>`;
}

/** Link to the "Works together" page, filtered to this device, when it has partners. */
function worksWithLink(dev) {
  const any = ["binding", "controlled_by"].some((part) => Object.values(dev[part] || {}).some((b) => Object.keys(b.partners || {}).length));
  if (!any || !dev.model) return "";
  const q = new URLSearchParams({ manufacturer: dev.manufacturer || "", model: dev.model });
  return `<p class="small"><a href="works-together.html?${escapeHtml(q.toString())}">See everything it works with &rarr;</a></p>`;
}

/** "Tested by users" panel for a device card; empty string when nobody has
 *  tested it. nameOf shows each firmware by the device's own name. */
export function bindingTestsHtml(dev, { nameOf = null } = {}) {
  if (!dev) return "";
  if (dev.binding || dev.controlled_by) {
    const rows = [];
    for (const part of ["binding", "controlled_by"])
      for (const mode of ["direct", "group"]) if (dev[part] && dev[part][mode]) rows.push(layeredRow(part, mode, dev[part][mode], nameOf));
    if (rows.length)
      return `<div class="tests-panel"><div class="tests-head"><strong>Binding results</strong>
        <span class="muted">two kinds of evidence: whether the device accepted the binding (read from its own binding table), and whether it worked when owners tried it</span></div>
        <ul class="layered-tests">${rows.join("")}</ul>${worksWithLink(dev)}</div>`;
  }
  const rows = Object.keys(BEHAVIOUR_TEXT)
    .filter((k) => dev[k] && dev[k].counts)
    .map((k) => {
      const b = dev[k];
      const fws = Object.entries(byFirmwareName(b.by_firmware, nameOf))
        .map(([fw, c]) => `${escapeHtml(fw)}: ${escapeHtml(countsText(c))}`)
        .join(" · ");
      const ok = Object.keys(b.counts).every((r) => r === "works");
      const bad = !b.counts.works;
      return `<li><span class="test-badge ${ok ? "test-ok" : bad ? "test-bad" : "test-mixed"}">${escapeHtml(
        BEHAVIOUR_TEXT[k].label
      )}</span> ${escapeHtml(bindingSentence(k, b))}${fws ? `<div class="muted small">By firmware: ${fws}</div>` : ""}</li>`;
    });
  if (!rows.length) return "";
  return `<div class="tests-panel"><div class="tests-head"><strong>Tested by users</strong>
    <span class="muted">what actually happened when people bound it, with ZHA Bindings Manager's test</span></div>
    <ul>${rows.join("")}</ul></div>`;
}

/** Short badge for search results, e.g. "Group binding worked (2)". */
export function bindingBadgesHtml(dev) {
  if (!dev) return "";
  return Object.keys(BEHAVIOUR_TEXT)
    .filter((k) => dev[k] && dev[k].counts)
    .map((k) => {
      const c = dev[k].counts;
      const total = Object.values(c).reduce((s, n) => s + n, 0);
      const cls = c.works === total ? "test-ok" : c.works ? "test-mixed" : "test-bad";
      const text = c.works === total ? "worked" : c.works ? "mixed results" : RESULT_LABEL[RESULT_ORDER.find((r) => c[r])];
      return `<span class="test-badge ${cls}" title="${escapeHtml(bindingSentence(k, dev[k]))}">${escapeHtml(
        `Tested: ${BEHAVIOUR_TEXT[k].label.toLowerCase()} ${text} (${total})`
      )}</span>`;
    })
    .join(" ");
}

// ---- Known issues ----

export const KIND = {
  contradicts_declaration: {
    label: "Differs from what it declares",
    help: "Its own signature lists this, but when people tried it, it didn't work. That can be the device, its firmware or the setup; the evidence below shows which homes and firmware.",
  },
  signature_fault: {
    label: "Unexpected entry in its signature",
    help: "Its own signature lists something that devices like it don't normally list, and that affects other devices on the network.",
  },
  removed_in_update: {
    label: "Removed by an update",
    help: "A newer firmware no longer lists something an older one did.",
  },
  reported_problem: {
    label: "Reported by owners",
    help: "Owners reported this from using the device.",
  },
  not_supported: {
    label: "Not supported",
    help: "The device doesn't declare it can do this, so this is likely how it's designed rather than a fault.",
  },
  not_scanned: {
    label: "Not supported, or a fault?",
    help: "Nobody has shared a scan of this device yet, so it isn't known whether it should be able to do this. A scan would tell.",
  },
};
export const SOURCE_LABEL = {
  binding: "Binding test",
  answers: "Device answers",
  scan: "Device scan",
  firmware: "Firmware comparison",
  network: "Network reports",
};

const fwList = (list) => list.map((f) => `<code>${escapeHtml(f)}</code>`).join(", ");

const verParts = (v) => {
  const m = String(v || "").match(/^v?(\d+(?:\.\d+)+)$/);
  return m ? m[1].split(".").map(Number) : null;
};
const olderThan = (a, b) => {
  const x = verParts(a);
  const y = verParts(b);
  if (!x || !y) return false;
  for (let k = 0; k < Math.max(x.length, y.length); k++) if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) < (y[k] || 0);
  return false;
};

/** The firmware story of one issue, in words. On a device page, readFw
 *  shows a version known only by Home Assistant's number by its name, and
 *  latestFw (the newest scanned) says when the problem wasn't checked on it. */
export function firmwareStoryHtml(i, { readFw = null, latestFw = null } = {}) {
  const fl = readFw
    ? (list) =>
        list
          .map((f) => {
            const n = readFw(f);
            return n !== f ? `<code title="${escapeHtml(f)}">${escapeHtml(n)}</code>` : `<code>${escapeHtml(f)}</code>`;
          })
          .join(", ")
    : fwList;
  return storyParts(i, fl, readFw, latestFw);
}

function storyParts(i, fl, readFw, latestFw) {
  const parts = [];
  const seen = (i.firmware || []).filter((f) => f.bad > 0).map((f) => f.firmware);
  if (seen.length) parts.push(`Seen on ${fl(seen)}.`);
  // Results on different firmware usually come from different homes, so a
  // difference is an observation, not proof an update fixed or broke it.
  if (i.fixed_in) {
    parts.push(
      `<span class="fw-fixed">Worked on <code>${escapeHtml(i.fixed_in.firmware)}</code></span> <span class="muted">(${plural(
        i.fixed_in.reports,
        "report"
      )}; earlier firmware didn't. These results come from different homes, so this isn't confirmed as a fix)</span>.`
    );
  }
  if (i.broke_in) {
    parts.push(
      `<span class="fw-broke">Observed difference: not working on <code>${escapeHtml(i.broke_in.firmware)}</code></span>` +
        (i.worked_on ? ` <span class="muted">(worked on <code>${escapeHtml(i.worked_on.firmware)}</code>)</span>` : "") +
        "."
    );
  }
  if (i.mixed && i.mixed.length) parts.push(`Mixed results on ${fl(i.mixed)}.`);
  if (i.different_on && i.different_on.length) {
    parts.push(`A different result on ${fl(i.different_on)} (these versions can't be put in order, so it isn't clear which is newer).`);
  }
  if (!i.fixed_in && i.newer_untested && i.newer_untested.length) {
    parts.push(`Not checked on newer firmware yet: ${fl(i.newer_untested)}.`);
  } else if (!i.fixed_in && latestFw && seen.length) {
    const named = seen.map((f) => (readFw ? readFw(f) : f));
    if (named.every((f) => olderThan(f, latestFw))) parts.push(`Not checked on newer firmware yet: <code>${escapeHtml(latestFw)}</code>.`);
  }
  if (i.source === "network") parts.push("Network reports don't record each remote's firmware yet.");
  return parts.join(" ");
}

/** One issue as a list item; deviceLabel adds the device's name (for the all-issues page). */
export function issueHtml(i, { deviceLabel = "", readFw = null, latestFw = null } = {}) {
  const kind = KIND[i.kind] || { label: i.kind, help: "" };
  const strength = i.source === "network" ? "" : i.confirmed ? "seen by 2 or more" : "seen once";
  const evidence = (i.evidence || [])
    .map((n) => `<a href="${escapeHtml(ISSUE_URL(n))}" target="_blank" rel="noopener">#${n}</a>`)
    .join(" ");
  const links = (i.links || [])
    .map((l) => `<a href="${escapeHtml(l.url)}" target="_blank" rel="noopener">${escapeHtml(l.label)} ↗</a>`)
    .join(" · ");
  return `<li class="issue issue-${escapeHtml(i.kind)}">
    <div class="issue-head">${deviceLabel ? `<span class="issue-device">${deviceLabel}</span> ` : ""}<strong>${escapeHtml(
      i.title
    )}</strong></div>
    <div class="issue-tags"><span class="issue-kind" title="${escapeHtml(kind.help)}">${escapeHtml(kind.label)}</span>
      <span class="muted">${escapeHtml(SOURCE_LABEL[i.source] || i.source)}${strength ? ` · ${strength}` : ""}</span></div>
    <p>${escapeHtml(i.summary)}</p>
    <p class="issue-fw">${firmwareStoryHtml(i, { readFw, latestFw })}</p>
    ${evidence || links ? `<p class="muted small">${evidence ? `Evidence: ${evidence}` : ""}${evidence && links ? " · " : ""}${links ? `More: ${links}` : ""}</p>` : ""}
  </li>`;
}

/** Observed problems panel for a device card; empty string when there are none. */
export function knownIssuesPanelHtml(entry, key) {
  if (!entry || !entry.issues || !entry.issues.length) return "";
  return `<div class="issues-panel"><div class="tests-head"><strong>Observed problems</strong>
    <span class="muted">from people who own one · <a href="insights.html#${escapeHtml(key)}">in Real-world insights</a></span></div>
    <ul class="issue-list">${entry.issues.map((i) => issueHtml(i)).join("")}</ul></div>`;
}
