// Binding tests (data/behaviour.json) and known issues
// (data/known-issues.json): what people saw when they actually used a
// device, as opposed to what its signature declares. Both files are built
// by the index rebuild; this module only fetches and renders them.

import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2026.12.04-2";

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

/** "Tested by users" panel for a device card; empty string when nobody has tested it. */
export function bindingTestsHtml(dev) {
  if (!dev) return "";
  const rows = Object.keys(BEHAVIOUR_TEXT)
    .filter((k) => dev[k] && dev[k].counts)
    .map((k) => {
      const b = dev[k];
      const fws = Object.entries(b.by_firmware || {})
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

/** The firmware story of one issue, in words. */
export function firmwareStoryHtml(i) {
  const parts = [];
  const seen = (i.firmware || []).filter((f) => f.bad > 0).map((f) => f.firmware);
  if (seen.length) parts.push(`Seen on ${fwList(seen)}.`);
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
  if (i.mixed && i.mixed.length) parts.push(`Mixed results on ${fwList(i.mixed)}.`);
  if (i.different_on && i.different_on.length) {
    parts.push(`A different result on ${fwList(i.different_on)} (these versions can't be put in order, so it isn't clear which is newer).`);
  }
  if (!i.fixed_in && i.newer_untested && i.newer_untested.length) {
    parts.push(`Not checked on newer firmware yet: ${fwList(i.newer_untested)}.`);
  }
  if (i.source === "network") parts.push("Network reports don't record each remote's firmware yet.");
  return parts.join(" ");
}

/** One issue as a list item; deviceLabel adds the device's name (for the all-issues page). */
export function issueHtml(i, { deviceLabel = "" } = {}) {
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
    <p class="issue-fw">${firmwareStoryHtml(i)}</p>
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
