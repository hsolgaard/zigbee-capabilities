// Discussion exclusions (UAT 23): threads taken off the site after a
// report, so the next search doesn't bring them back.
//
// data/discussion-exclusions.json:
//   removed:  { "<thread id>": { url, issue, at } }
//     a removal request: the thread is never listed again, for any device;
//   unlinked: { "<thread id>": { devices: ["<key>", ...], issue, at } }
//     a wrong match for a device: the thread is no longer listed for those
//     devices, but may still be listed for others;
//   unpaired: { "<thread id>": { pairs: ["<a>~<b>", ...], issue, at } }
//     a wrong match for a pair (UAT 24): no longer listed as about that pair
//     (asked about it, or mentioning both), but still listed on each
//     device's own page.
// Either can be reversed by deleting its entry.
//
// Entries are added by the "Discussion reports" workflow when a report
// issue (from a thread's Report link) is labelled remove-listing or
// wrong-match. Nothing here is edited by hand in the normal course.
"use strict";

function empty() {
  return { removed: {}, unlinked: {}, unpaired: {} };
}

function normalise(ex) {
  const out = empty();
  if (ex && typeof ex === "object") {
    Object.assign(out.removed, ex.removed || {});
    Object.assign(out.unlinked, ex.unlinked || {});
    Object.assign(out.unpaired, ex.unpaired || {});
  }
  return out;
}

/** Is this thread kept off the site entirely? */
const isRemoved = (ex, id) => !!(ex && ex.removed && ex.removed[id]);

/** Devices this thread must not be listed under. */
const unlinkedFrom = (ex, id) => new Set(((ex && ex.unlinked && ex.unlinked[id]) || {}).devices || []);

/** Pairs this thread must not be listed under. */
const unpairedFrom = (ex, id) => new Set(((ex && ex.unpaired && ex.unpaired[id]) || {}).pairs || []);

/**
 * Should this thread be kept out of one device's search results? Used
 * before ranking (UAT 24), so an excluded thread never takes one of the
 * device's limited places.
 */
const excludedFor = (ex, id, key) => isRemoved(ex, id) || unlinkedFrom(ex, id).has(key);

/**
 * Apply the exclusions to a discussions file in place. A thread unpaired
 * from a pair keeps its devices but records not_pairs, so the pair page
 * doesn't count it as mentioning both. Threads left about nothing are
 * dropped.
 */
function apply(doc, ex) {
  if (!doc || !Array.isArray(doc.threads)) return doc;
  doc.threads = doc.threads.filter((t) => !isRemoved(ex, t.id));
  for (const t of doc.threads) {
    const no = unlinkedFrom(ex, t.id);
    if (no.size) {
      t.devices = t.devices.filter((k) => !no.has(k));
      t.pairs = (t.pairs || []).filter((p) => !p.split("~").some((k) => no.has(k)));
    }
    const notPairs = unpairedFrom(ex, t.id);
    if (notPairs.size) {
      t.pairs = (t.pairs || []).filter((p) => !notPairs.has(p));
      t.not_pairs = [...notPairs].sort();
    } else delete t.not_pairs;
  }
  doc.threads = doc.threads.filter((t) => t.devices.length || (t.pairs || []).length);
  return doc;
}

/**
 * The thread a report issue is about, from the lines the Report link fills
 * in: "Thread ID: ha:123", "Link: …", and "Reported from: key, key" (the
 * device or pair page it was reported from, if any).
 */
function parseReport(body) {
  const line = (name) => {
    const m = String(body || "").match(new RegExp(`^${name}:\\s*(.+)$`, "mi"));
    return m ? m[1].trim() : "";
  };
  const id = line("Thread ID");
  if (!/^(ha:\d+|gh:[\w.-]+\/[\w.-]+#\d+)$/.test(id)) return null;
  const from = line("Reported from")
    .split(/[,\s]+/)
    .filter((k) => /^[a-z0-9-]+\/[a-z0-9-]+$/.test(k));
  return { id, url: line("Link"), from, listedUnder: line("Listed under") };
}

/**
 * Record what a labelled report asks for. remove-listing: never list the
 * thread again. wrong-match: stop listing it under the device(s) it was
 * reported from, or under every device it's listed under when it wasn't
 * reported from a device page. Returns a one-line summary, or null.
 */
function record(ex, { label, report, issue, at, currentDevices = [] }) {
  if (!report) return null;
  if (label === "remove-listing") {
    ex.removed[report.id] = { url: report.url, issue, at };
    return `Removed ${report.id} from the site; it won't be listed again.`;
  }
  // Reported from a pair page: wrong for the pair, not for each device.
  if (label === "wrong-match" && report.from.length === 2) {
    const pair = `${report.from[0]}~${report.from[1]}`;
    const prev = (ex.unpaired[report.id] || {}).pairs || [];
    ex.unpaired[report.id] = { pairs: [...new Set([...prev, pair])].sort(), issue, at };
    return `No longer listed as about the pair ${report.from[0]} and ${report.from[1]}; still listed on each device's own page.`;
  }
  if (label === "wrong-match") {
    const devices = report.from.length ? report.from : currentDevices;
    if (!devices.length) return null;
    const prev = (ex.unlinked[report.id] || {}).devices || [];
    ex.unlinked[report.id] = { devices: [...new Set([...prev, ...devices])].sort(), issue, at };
    return `No longer listed under ${devices.join(", ")}.`;
  }
  return null;
}

module.exports = { empty, normalise, isRemoved, unlinkedFrom, unpairedFrom, excludedFor, apply, parseReport, record };
