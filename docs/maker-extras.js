// For manufacturers (UAT 25): what one maker's devices work with, where the
// evidence is thin enough that owners could help, what changed recently, and
// public statements by the maker waiting to be checked. Pure helpers over the
// data files, kept apart from the page so they can be tested. Nothing here is
// curated by hand: maker statements come from data/maker-statements.json,
// which only records what a maker said in public, with a link.

import { groupPairs, KIND_TEXT } from "./works-together-data.js?v=2026.12.21";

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
 * Binding tests for a maker, each counted once (UAT 26): tests where one of
 * its devices (keys) is the controller, plus tests where one is controlled
 * by another maker's device. A test between two of its own devices counts
 * once; a test with another maker counts on both makers' pages.
 */
export function makerTestCount(keys, behaviour = {}, pairs = []) {
  let n = 0;
  for (const key of keys) {
    const b = behaviour[key] || {};
    if (b.binding) for (const m of Object.values(b.binding)) n += (m && m.reports) || 0;
    else
      for (const part of ["direct_binding", "group_binding"]) {
        const c = b[part] && b[part].counts;
        if (c) n += Object.values(c).reduce((a, x) => a + x, 0);
      }
  }
  for (const p of pairs) if (keys.has(p.target.key) && !keys.has(p.source.key)) n += p.reports || 0;
  return n;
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
