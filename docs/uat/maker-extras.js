// For manufacturers (UAT 25): what one maker's devices work with, where the
// evidence is thin enough that owners could help, what changed recently, and
// public statements by the maker waiting to be checked. Pure helpers over the
// data files, kept apart from the page so they can be tested. Nothing here is
// curated by hand: maker statements come from data/maker-statements.json,
// which only records what a maker said in public, with a link.

import { groupPairs, KIND_TEXT } from "./works-together-data.js?v=uat25";
import { PROVEN_HOMES } from "./issues-data.js?v=uat25";

const DAY = 24 * 3600 * 1000;
const time = (s) => {
  const t = Date.parse(s || "");
  return Number.isNaN(t) ? null : t;
};

/**
 * Pairs that involve one maker's devices (keys), grouped by pair of models:
 * { own: both ends are this maker's, cross: one end is another maker's }.
 * Each is groupPairs() output, so direct and group results for the same two
 * models are one entry.
 */
export function makerPairs(pairs, keys) {
  const mine = (pairs || []).filter((p) => keys.has(p.source.key) || keys.has(p.target.key));
  return {
    own: groupPairs(mine.filter((p) => keys.has(p.source.key) && keys.has(p.target.key))),
    cross: groupPairs(mine.filter((p) => !(keys.has(p.source.key) && keys.has(p.target.key)))),
  };
}

/**
 * Where a second home would make the evidence stronger, as invitations:
 *  - pairs that work, but only in one home so far;
 *  - pairs where the binding was accepted but nobody has said if it works;
 *  - firmware versions people have but nobody has tested binding on, for a
 *    device whose binding was tested on other firmware.
 * Returns [{ kind: "pair" | "untried" | "firmware", ... }].
 */
export function helpConfirm(pairs, keys, { behaviour = {}, index = [], readFw = (m, f) => f } = {}) {
  const out = [];
  for (const g of groupPairs((pairs || []).filter((p) => keys.has(p.source.key) || keys.has(p.target.key)))) {
    const homes = Math.max(...g.modes.map((p) => p.homes || 0));
    if (g.kind === "good" && homes < PROVEN_HOMES) out.push({ kind: "pair", group: g, homes });
    else if (g.kind === "part") out.push({ kind: "untried", group: g });
  }
  const firmwareOf = new Map();
  for (const e of index) {
    const key = `${e.manufacturer_slug}/${e.model_slug}`;
    if (!keys.has(key) || !e.firmware) continue;
    if (!firmwareOf.has(key)) firmwareOf.set(key, { manufacturer: e.manufacturer, model: e.model, firmware: new Set() });
    firmwareOf.get(key).firmware.add(readFw(e.manufacturer, e.firmware));
  }
  for (const [key, d] of firmwareOf) {
    const b = behaviour[key] || {};
    const tested = new Set();
    // Results may be recorded by number (0x00001006) and scans by name
    // (1.0.6): both are read the same way before comparing.
    for (const part of ["direct_binding", "group_binding"]) Object.keys((b[part] || {}).by_firmware || {}).forEach((f) => tested.add(readFw(d.manufacturer, f)));
    if (!tested.size) continue; // "Not tested yet" already covers devices with no tests at all
    const untested = [...d.firmware].filter((f) => !tested.has(f));
    if (untested.length) out.push({ kind: "firmware", key, manufacturer: d.manufacturer, model: d.model, firmware: untested, tested: [...tested] });
  }
  return out;
}

/**
 * When a device's firmware was first shared. Indexes built before UAT 25
 * have no first_seen; a firmware seen in a single scan was first seen when
 * it was last seen, so that's used. Otherwise unknown (null).
 */
export const firstSeen = (e) => e.first_seen || ((e.scan_count || 0) === 1 ? e.last_seen : null) || null;

/**
 * What happened in the last `days` days, from dates already in the data:
 *  - new devices (every firmware of the model first seen in the window);
 *  - new firmware for devices already known;
 *  - binding results reported for pairs.
 * Returns [{ at, kind: "device" | "firmware" | "pair", ... }], newest first.
 */
export function recentActivity({ index = [], pairs = [] }, keys, { now = Date.now(), days = 30 } = {}) {
  const since = now - days * DAY;
  const byDevice = new Map();
  for (const e of index) {
    const key = `${e.manufacturer_slug}/${e.model_slug}`;
    if (!keys.has(key)) continue;
    if (!byDevice.has(key)) byDevice.set(key, []);
    byDevice.get(key).push(e);
  }
  const out = [];
  for (const [key, entries] of byDevice) {
    // One index entry per endpoint: count each firmware once, at its earliest.
    const byFw = new Map();
    for (const e of entries) {
      const at = time(firstSeen(e));
      const k = e.firmware || "";
      if (!byFw.has(k) || (at !== null && (byFw.get(k).at === null || at < byFw.get(k).at))) byFw.set(k, { e, at });
    }
    const seen = [...byFw.values()];
    const known = seen.filter((s) => s.at !== null);
    if (!known.length) continue;
    const allNew = known.length === seen.length && known.every((s) => s.at >= since);
    if (allNew) {
      const at = Math.min(...known.map((s) => s.at));
      out.push({ at, kind: "device", key, manufacturer: entries[0].manufacturer, model: entries[0].model, firmware: [...byFw.keys()].filter(Boolean) });
      continue;
    }
    for (const s of known)
      if (s.at >= since && s.e.firmware) out.push({ at: s.at, kind: "firmware", key, manufacturer: s.e.manufacturer, model: s.e.model, firmware: s.e.firmware });
  }
  for (const g of groupPairs((pairs || []).filter((p) => keys.has(p.source.key) || keys.has(p.target.key)))) {
    const at = Math.max(...g.modes.map((p) => time(p.last_reported) || 0));
    if (at >= since) out.push({ at, kind: "pair", group: g });
  }
  return out.sort((a, b) => b.at - a.at);
}

/**
 * A maker's public statements about its devices, each with where it stands:
 *  "said":       no firmware newer than when it was said has been shared yet;
 *  "new":        new firmware has been seen; owners can help check it;
 *  "confirmed":  owners on the new firmware report the change.
 * A statement is never shown as a fix until owners confirm it.
 */
export function statementStatus(st, { index = [], answers = {}, behaviour = {}, readFw = (m, f) => f } = {}) {
  const read = (f) => readFw(st.maker, f);
  const then = new Set((st.firmware_then || []).map(read));
  const newer = new Map(); // name -> raw versions recorded under it
  for (const e of index) {
    const key = `${e.manufacturer_slug}/${e.model_slug}`;
    if (!(st.devices || []).includes(key) || !e.firmware || then.has(read(e.firmware))) continue;
    if (!newer.has(read(e.firmware))) newer.set(read(e.firmware), new Set());
    newer.get(read(e.firmware)).add(e.firmware);
  }
  if (!newer.size) return { status: "said", firmware: [] };
  const c = st.confirmed_by || {};
  let confirmed = false;
  const isNew = (fw) => newer.has(read(fw));
  for (const key of st.devices || []) {
    if (c.answer)
      for (const [fw, f] of Object.entries((answers[key] || {}).by_firmware || {}))
        if (isNew(fw) && Object.values(f.by_use || {}).some((u) => ((u.answers || {})[c.answer] || {})[c.value] > 0)) confirmed = true;
    // "any": confirmed by either direct or group binding working.
    if (c.binding)
      for (const part of c.binding === "any" ? ["direct_binding", "group_binding"] : [c.binding])
        for (const [fw, counts] of Object.entries(((behaviour[key] || {})[part] || {}).by_firmware || {}))
          if (isNew(fw) && (counts[c.result] || 0) > 0) confirmed = true;
  }
  return { status: confirmed ? "confirmed" : "new", firmware: [...newer.keys()] };
}

/** The maker's latest progress update on a statement, as HTML, or "". */
export function latestUpdateHtml(st, esc) {
  const u = (st.updates || []).slice(-1)[0];
  if (!u) return "";
  const when = Number.isNaN(Date.parse(u.date)) ? "" : new Date(u.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return `<p><span class="muted">Latest from the maker${when ? `, ${esc(when)}` : ""}:</span> ${esc(u.text)}${u.url ? ` <a href="${esc(u.url)}" target="_blank" rel="noopener">Source ↗</a>` : ""}</p>`;
}

/** Statements about any of these devices, with their status. */
export function statementsFor(doc, keys, data) {
  return ((doc && doc.statements) || [])
    .filter((st) => (st.devices || []).some((k) => keys.has(k)))
    .map((st) => ({ ...st, ...statementStatus(st, data) }));
}

export const STATEMENT_TEXT = {
  said: "Said, not yet seen in firmware",
  new: "New firmware seen: help check it",
  confirmed: "Confirmed by owners",
};

/** Discussions about these devices, by topic: { threads, topics: [[id, count]] }. */
export function makerDiscussions(doc, keys) {
  const threads = ((doc && doc.threads) || []).filter((t) => t.devices.some((k) => keys.has(k)));
  const counts = new Map();
  threads.forEach((t) => (t.categories || []).forEach((c) => counts.set(c, (counts.get(c) || 0) + 1)));
  const order = ((doc && doc.categories) || []).map((c) => c.id);
  const topics = [...counts].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  return { threads, topics };
}

export { KIND_TEXT };
