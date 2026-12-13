// Discussion exclusions (UAT 23): threads taken off the site after a
// report, so the next search doesn't bring them back.
//
// data/discussion-exclusions.json:
//   removed:  { "<thread id>": { url, issue, at } }
//     a removal request: the thread is never listed again, for any device;
//   unlinked: { "<thread id>": { devices: ["<key>", ...], issue, at } }
//     a wrong match: the thread is no longer listed for those devices, but
//     may still be listed for others.
// Either can be reversed by deleting its entry.
//
// Entries are added by the "Discussion reports" workflow when a report
// issue (from a thread's Report link) is labelled remove-listing or
// wrong-match. Nothing here is edited by hand in the normal course.
"use strict";

function empty() {
  return { removed: {}, unlinked: {} };
}

function normalise(ex) {
  const out = empty();
  if (ex && typeof ex === "object") {
    Object.assign(out.removed, ex.removed || {});
    Object.assign(out.unlinked, ex.unlinked || {});
  }
  return out;
}

/** Is this thread kept off the site entirely? */
const isRemoved = (ex, id) => !!(ex && ex.removed && ex.removed[id]);

/** Devices this thread must not be listed under. */
const unlinkedFrom = (ex, id) => new Set(((ex && ex.unlinked && ex.unlinked[id]) || {}).devices || []);

/** Apply the exclusions to a discussions file in place. Threads left about nothing are dropped. */
function apply(doc, ex) {
  if (!doc || !Array.isArray(doc.threads)) return doc;
  doc.threads = doc.threads.filter((t) => !isRemoved(ex, t.id));
  for (const t of doc.threads) {
    const no = unlinkedFrom(ex, t.id);
    if (!no.size) continue;
    t.devices = t.devices.filter((k) => !no.has(k));
    t.pairs = (t.pairs || []).filter((p) => !p.split("~").some((k) => no.has(k)));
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
  if (label === "wrong-match") {
    const devices = report.from.length ? report.from : currentDevices;
    if (!devices.length) return null;
    const prev = (ex.unlinked[report.id] || {}).devices || [];
    ex.unlinked[report.id] = { devices: [...new Set([...prev, ...devices])].sort(), issue, at };
    return `No longer listed under ${devices.join(", ")}.`;
  }
  return null;
}

module.exports = { empty, normalise, isRemoved, unlinkedFrom, apply, parseReport, record };
