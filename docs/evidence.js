// How sure we are about a device, in words rather than stars. Stars on this
// site only ever mean owner ratings (device answers). Counts are always shown
// next to the words so nobody has to trust the label alone.
//
// Until submissions carry an installation ID (schema 2), the site can't tell
// homes apart, so these levels use scans, binding tests and owner reports.

import { scansOf, slugify } from "./capexplorer.js?v=2026.12.10b";

export const CURRENT_SCHEMA = 2; // ZHA Bindings Manager 1.14.0+ sends schema 2

// The live site has a static page per device (d/<maker>/<model>.html, built
// by tools/build-static-pages.mjs). The UAT copy doesn't, so it links to the
// dynamic page. tools/release.mjs sets this to true in the live copy.
export const STATIC_PAGES = true;

/** Address of a device's own static page, relative to the site root. */
export function staticDevicePath(manufacturer, model) {
  return `d/${slugify(manufacturer)}/${slugify(model)}.html`;
}

export function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Counts behind a device: scans (index), binding tests (behaviour.json), owner reports (answers.json). */
export function evidenceCounts({ entries = [], behaviour = null, answers = null } = {}) {
  const scans = scansOf(entries);
  const firmware = new Set(entries.map((e) => e.firmware).filter(Boolean));
  if (answers && answers.by_firmware) Object.keys(answers.by_firmware).forEach((f) => firmware.add(f));
  let tests = 0;
  if (behaviour && (behaviour.binding || behaviour.controlled_by)) {
    // 1.17.0: binding results for both ends, older tests included. A
    // binding counts once for this device whichever end it's on.
    ["binding", "controlled_by"].forEach((part) =>
      Object.values(behaviour[part] || {}).forEach((b) => (tests += (b && b.reports) || 0))
    );
  } else if (behaviour) {
    ["direct_binding", "group_binding"].forEach((k) => {
      const c = behaviour[k] && behaviour[k].counts;
      if (c) tests += Object.values(c).reduce((s, n) => s + n, 0);
    });
  }
  const reports = (answers && answers.total) || 0;
  const conflicting = entries.some((e) =>
    Object.values(e.clusters || {}).some((c) => (c.commands_received || []).some((r) => r.conflicting))
  );
  return { scans, tests, reports, firmware: firmware.size, conflicting };
}

/** "a lot" / "some" / "a little" / "nothing yet", or mixed when scans disagree. */
export function evidenceLevel(c) {
  if (c.conflicting) return { key: "mixed", words: "Mixed evidence: scans disagree", short: "Mixed evidence" };
  const tried = c.tests + c.reports;
  if (c.scans >= 10 || (c.scans >= 5 && tried >= 3)) return { key: "lot", words: "We know a lot about this device", short: "Known well" };
  if (c.scans >= 3 || c.scans + tried >= 4) return { key: "some", words: "We know some things about this device", short: "Some evidence" };
  if (c.scans + tried > 0) return { key: "little", words: "We know a little about this device", short: "A little evidence" };
  return { key: "none", words: "Nobody has shared anything about this device yet", short: "No evidence yet" };
}

export function countsText(c) {
  const parts = [];
  if (c.scans) parts.push(plural(c.scans, "scan"));
  if (c.firmware) parts.push(plural(c.firmware, "firmware version"));
  if (c.tests) parts.push(plural(c.tests, "binding result"));
  if (c.reports) parts.push(plural(c.reports, "owner report"));
  return parts.join(" · ");
}

/** Compact evidence line for cards and search results. */
export function evidenceBadgeHtml(c) {
  const lvl = evidenceLevel(c);
  return `<span class="ev ev-${lvl.key}" title="${escapeHtml(lvl.words)}">${escapeHtml(lvl.short)}</span>
    <span class="muted ev-counts">${escapeHtml(countsText(c))}</span>`;
}

/** Owner rating, the only stars on the site. Empty when nobody has rated. */
export function ownerRating(answers) {
  if (!answers || !answers.by_firmware) return null;
  let sum = 0;
  let n = 0;
  Object.values(answers.by_firmware).forEach((fw) =>
    Object.values(fw.by_use || {}).forEach((u) =>
      Object.entries(u.ratings || {}).forEach(([stars, count]) => {
        sum += Number(stars) * count;
        n += count;
      })
    )
  );
  return n ? { average: sum / n, count: n } : null;
}

export function ownerRatingHtml(r) {
  if (!r) return "";
  const full = Math.round(r.average);
  const stars = "★".repeat(full) + "☆".repeat(5 - full);
  return `<span class="owner-rating"><span role="img" aria-label="${r.average.toFixed(1)} out of 5 stars">${stars}</span>
    <strong>${r.average.toFixed(1)} out of 5</strong> <span class="muted">from ${plural(r.count, "owner")}</span></span>`;
}

export function deviceUrl(manufacturer, model) {
  if (STATIC_PAGES && manufacturer && model) return staticDevicePath(manufacturer, model);
  const p = new URLSearchParams({ manufacturer: manufacturer || "", model: model || "" });
  return `device.html?${p.toString()}`;
}

/** True when every submission for a device predates the current schema. */
export function onlyOlderData(entries) {
  if (CURRENT_SCHEMA < 2) return false;
  return !entries.some((e) => (e.schema || 1) >= CURRENT_SCHEMA);
}

/** Scans across many devices: counted per device, then added up. */
export function totalScans(index) {
  const byDevice = new Map();
  (index || []).forEach((e) => {
    const k = `${e.manufacturer_slug}|${e.model_slug}`;
    if (!byDevice.has(k)) byDevice.set(k, []);
    byDevice.get(k).push(e);
  });
  let n = 0;
  byDevice.forEach((entries) => (n += scansOf(entries)));
  return n;
}

/** Scans, binding tests and owner reports, each linking to its part of the device page. */
export function countsLinksHtml(c, url) {
  const link = (n, one, anchor) => (n ? `<a href="${escapeHtml(url)}#${anchor}">${n} ${n === 1 ? one : one + "s"}</a>` : "");
  return [link(c.scans, "scan", "scans"), link(c.tests, "binding result", "tests"), link(c.reports, "owner report", "owners")].filter(Boolean).join(" · ");
}


// Problems read as what happened, not as a scary number.
export function problemsHtml(entry, url) {
  const list = ((entry && entry.issues) || []).filter((i) => i.kind !== "not_supported");
  if (!list.length) return "";
  const one = (i) => {
    const who = i.source === "network" ? "from network reports" : i.confirmed ? "seen by 2 or more" : "seen once";
    const fws = (i.firmware || []).filter((f) => f.bad > 0).map((f) => f.firmware);
    const fixed = i.fixed_in ? `, worked on ${i.fixed_in.firmware}` : i.worked_on ? `, worked on ${i.worked_on.firmware}` : "";
    return `<li><a href="${escapeHtml(url)}#problems">${escapeHtml(i.title)}</a> <span class="muted">${escapeHtml(who)}${fws.length ? `, firmware ${escapeHtml(fws.join(", "))}` : ""}${escapeHtml(fixed)}</span></li>`;
  };
  const extra = list.length > 2 ? `<li><a href="${escapeHtml(url)}#problems">${list.length - 2} more</a></li>` : "";
  return `<ul class="xr-problems" aria-label="Problems people found">${list.slice(0, 2).map(one).join("")}${extra}</ul>`;
}

