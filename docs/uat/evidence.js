// How sure we are about a device, in words rather than stars. Stars on this
// site only ever mean owner ratings (device answers). Counts are always shown
// next to the words so nobody has to trust the label alone.
//
// Until submissions carry an installation ID (schema 2), the site can't tell
// homes apart, so these levels use scans, binding tests and owner reports.

export const CURRENT_SCHEMA = 1; // raise to 2 when the schema update ships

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
  // Index rows are per endpoint and firmware, and one scan covers every
  // endpoint, so count the busiest endpoint per firmware, not every row.
  const perFw = new Map();
  entries.forEach((e) => {
    const k = String(e.firmware || "unknown");
    perFw.set(k, Math.max(perFw.get(k) || 0, e.scan_count || 0));
  });
  const scans = [...perFw.values()].reduce((s, n) => s + n, 0);
  const firmware = new Set(entries.map((e) => e.firmware).filter(Boolean));
  if (answers && answers.by_firmware) Object.keys(answers.by_firmware).forEach((f) => firmware.add(f));
  let tests = 0;
  if (behaviour) {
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
  if (c.tests) parts.push(plural(c.tests, "binding test"));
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
  const p = new URLSearchParams({ manufacturer: manufacturer || "", model: model || "" });
  return `device.html?${p.toString()}`;
}

/** True when every submission for a device predates the current schema. */
export function onlyOlderData(entries) {
  if (CURRENT_SCHEMA < 2) return false;
  return !entries.some((e) => (e.schema || 1) >= CURRENT_SCHEMA);
}
