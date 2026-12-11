// Repeat scans: the same home scanning the same device on the same firmware
// again. One home is one piece of evidence, however many times it scans, so a
// repeat is folded into that home's earlier scan instead of being counted as
// a second observation (which would let one home make a finding look backed
// by two).
//
// Repeats are rarely byte-for-byte identical: a battery device that is asleep
// for part of a scan answers fewer attribute reads one time than the next.
// So folding keeps everything any of the scans confirmed (a read that
// succeeded once shows the attribute exists), and takes the newest scan's
// bindings, environment and device facts.
//
// Only device scans with a valid installation_id are folded. Scans without
// one can't be tied to a home and stay as they are.
"use strict";

const ID = /^[0-9a-f]{16}$/;

const firmwareOf = (o) => {
  const id = (o && o.identity) || {};
  return id.sw_build_id || id.registry_firmware || "unknown";
};

/** "home|model|firmware" for a scan that can be tied to a home, else null. */
function repeatKey(o) {
  if (!o || !Array.isArray(o.endpoints)) return null;
  if (typeof o.installation_id !== "string" || !ID.test(o.installation_id)) return null;
  return `${o.installation_id}|${String(o.model || "").toLowerCase()}|${firmwareOf(o)}`;
}

const byId = (rows) => [...rows].sort((a, b) => (a.id > b.id ? 1 : a.id < b.id ? -1 : 0));

// Rows like { id, name } or { id, name, present }: union by id. A command
// seen as present in any scan is present.
function unionRows(a, b) {
  const out = new Map();
  for (const r of [...(a || []), ...(b || [])]) {
    if (!r || typeof r !== "object") continue;
    const prev = out.get(r.id);
    if (!prev) out.set(r.id, { ...r });
    else if (r.present === true && prev.present !== true) prev.present = true;
  }
  return byId([...out.values()]);
}

function mergeCluster(a, b) {
  if (!a) return JSON.parse(JSON.stringify(b));
  if (!b) return a;
  const out = { ...a };
  const ca = !!a.commands_received_confirmed;
  const cb = !!b.commands_received_confirmed;
  if (ca && cb) out.commands_received = unionRows(a.commands_received, b.commands_received);
  else if (cb) out.commands_received = JSON.parse(JSON.stringify(b.commands_received || []));
  out.commands_received_confirmed = ca || cb;
  out.commands_generated = unionRows(a.commands_generated, b.commands_generated);
  out.attributes_confirmed = unionRows(a.attributes_confirmed, b.attributes_confirmed);
  if (!out.name && b.name) out.name = b.name;
  return out;
}

function mergeEndpoint(a, b) {
  const out = { ...a, scanned: !!(a.scanned || b.scanned) };
  const clusters = { ...(a.clusters || {}) };
  for (const [k, c] of Object.entries(b.clusters || {})) clusters[k] = mergeCluster(clusters[k], c);
  if (a.clusters || b.clusters) out.clusters = clusters;
  return out;
}

const time = (o) => Date.parse(((o && o.provenance) || {}).submitted_at || "") || 0;

/**
 * Fold scan `b` into scan `a` (same repeatKey). Returns a new object; the
 * earlier scan's provenance is kept and the later issue is listed under
 * provenance.repeat_issues.
 */
function mergeRepeat(a, b) {
  const [first, last] = time(b) < time(a) ? [b, a] : [a, b];
  const out = JSON.parse(JSON.stringify(first));
  const eps = new Map();
  for (const ep of out.endpoints) eps.set((ep.endpoint || {}).id, ep);
  for (const ep of last.endpoints || []) {
    const id = (ep.endpoint || {}).id;
    eps.set(id, eps.has(id) ? mergeEndpoint(eps.get(id), ep) : JSON.parse(JSON.stringify(ep)));
  }
  out.endpoints = [...eps.values()];
  for (const k of ["observed", "environment", "device"]) {
    if (last[k] !== undefined) out[k] = JSON.parse(JSON.stringify(last[k]));
  }
  const issues = new Set([
    ...(((a.provenance || {}).repeat_issues) || []),
    ...(((b.provenance || {}).repeat_issues) || []),
    (last.provenance || {}).source_issue,
  ]);
  issues.delete((out.provenance || {}).source_issue);
  issues.delete(undefined);
  issues.delete(null);
  out.provenance = { ...(out.provenance || {}) };
  if (issues.size) out.provenance.repeat_issues = [...issues].sort((x, y) => x - y);
  return out;
}

/** The evidence a scan carries, for "did this repeat add anything?". */
function evidenceOf(o) {
  return JSON.stringify((o.endpoints || []).map((ep) => ({ endpoint: ep.endpoint, scanned: ep.scanned, clusters: ep.clusters })));
}

/** Fold every repeat in an observations log into the home's first scan. */
function foldRepeats(observations) {
  const out = [];
  const at = new Map();
  for (const o of observations || []) {
    const key = repeatKey(o);
    if (key && at.has(key)) {
      out[at.get(key)] = mergeRepeat(out[at.get(key)], o);
    } else {
      if (key) at.set(key, out.length);
      out.push(o);
    }
  }
  return out;
}

/**
 * Add an incoming scan to a log. Returns { observations, repeatOf, addsNothing }:
 * repeatOf is the earlier scan's issue number when it was a repeat, and
 * addsNothing is true when the repeat confirmed nothing new.
 */
function addScan(observations, incoming) {
  const key = repeatKey(incoming);
  const list = [...(observations || [])];
  const i = key ? list.findIndex((o) => repeatKey(o) === key) : -1;
  if (i < 0) return { observations: list, repeatOf: null, addsNothing: false, added: false };
  const merged = mergeRepeat(list[i], incoming);
  const addsNothing = evidenceOf(merged) === evidenceOf(list[i]);
  if (!addsNothing) list[i] = merged;
  return { observations: list, repeatOf: (list[i].provenance || {}).source_issue || null, addsNothing, added: true };
}

module.exports = { repeatKey, mergeRepeat, foldRepeats, addScan, evidenceOf };
