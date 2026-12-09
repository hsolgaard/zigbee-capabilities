// "Works together" (docs/works-together.html): pure helpers over
// data/pairs.json, kept apart from the page so they can be tested.

import { layerKind } from "./issues-data.js?v=2026.12.09";

/** Rows: what does the controlling. Columns: what gets controlled. */
export const FROM_TYPES = [
  ["remote", "Remotes and buttons", "remote or button"],
  ["switch", "Wall switches and relays", "wall switch or relay"],
  ["sensor", "Sensors", "sensor"],
];
export const TO_TYPES = [
  ["light", "Lights and dimmers"],
  ["switch", "Relays, switches and plugs"],
  ["blind", "Blinds and curtains"],
];
export const OTHER = ["other", "Other devices", "other device"];

/** good: works every time tried; warn: mixed; bad: doesn't or refused; part: accepted, not tried. */
export const pairKind = (p) => layerKind(p);
export const KIND_RANK = { good: 0, warn: 1, part: 2, bad: 3, none: 4 };
export const KIND_TEXT = { good: "Works", warn: "Mixed results", part: "Accepted, not tried yet", bad: "Doesn't work", none: "No result" };
export const KIND_CHIP = { good: "chip-good", warn: "chip-warn", part: "chip-part", bad: "chip-bad", none: "chip-none" };

const norm = (s) => String(s || "").toLowerCase();
export const deviceName = (d) => [d.manufacturer, d.model].filter(Boolean).join(" ");

/**
 * Filters: { works, direct, group, maker, q, from, to, device: {manufacturer, model} }.
 * typeOf(deviceKey) -> type id, used for from/to.
 */
export function filterPairs(pairs, f = {}, typeOf = () => "other") {
  const q = norm(f.q).trim();
  return pairs.filter((p) => {
    if (f.works && pairKind(p) !== "good" && pairKind(p) !== "warn") return false;
    if (f.direct && !f.group && p.mode !== "direct") return false;
    if (f.group && !f.direct && p.mode !== "group") return false;
    if (f.maker && norm(p.source.manufacturer) !== norm(f.maker) && norm(p.target.manufacturer) !== norm(f.maker)) return false;
    if (f.from && typeOf(p.source.key, "from") !== f.from) return false;
    if (f.to && typeOf(p.target.key, "to") !== f.to) return false;
    if (f.device) {
      const is = (d) => norm(d.manufacturer) === norm(f.device.manufacturer) && norm(d.model) === norm(f.device.model);
      if (!is(p.source) && !is(p.target)) return false;
    }
    if (q) {
      const hay = norm(`${deviceName(p.source)} ${deviceName(p.target)} ${p.source.key} ${p.target.key}`);
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

/** Counts per grid square: { "from|to": { pairs, proven, kind } }. */
export function gridCounts(pairs, typeOf) {
  const out = {};
  for (const p of pairs) {
    const k = `${typeOf(p.source.key, "from")}|${typeOf(p.target.key, "to")}`;
    const c = (out[k] = out[k] || { pairs: 0, proven: 0, kind: "none" });
    c.pairs += 1;
    const kind = pairKind(p);
    if (kind === "good") c.proven += 1;
    if (KIND_RANK[kind] < KIND_RANK[c.kind]) c.kind = kind;
  }
  return out;
}

/**
 * Devices proven with the most different models (works or mixed, either
 * end): [{ key, manufacturer, model, partners, makers, presses }].
 */
export function friendliest(pairs, limit = 6) {
  const by = new Map();
  const add = (d, o, p) => {
    const e = by.get(d.key) || { key: d.key, manufacturer: d.manufacturer, model: d.model, _p: new Set(), _m: new Set(), followed: 0 };
    e._p.add(o.key);
    e._m.add(norm(o.manufacturer));
    e.followed += (p.seen && p.seen.followed) || 0;
    by.set(d.key, e);
  };
  for (const p of pairs) {
    const k = pairKind(p);
    if (k !== "good" && k !== "warn") continue;
    add(p.source, p.target, p);
    add(p.target, p.source, p);
  }
  return [...by.values()]
    .map(({ _p, _m, ...e }) => ({ ...e, partners: _p.size, makers: _m.size }))
    .sort((a, b) => b.partners - a.partners || b.makers - a.makers || b.followed - a.followed || a.key.localeCompare(b.key))
    .slice(0, limit);
}

/** Model-by-model grid within one manufacturer, when it has enough pairs to be worth it. */
export function makerGrid(pairs, maker, min = 4) {
  const mine = pairs.filter((p) => norm(p.source.manufacturer) === norm(maker) && norm(p.target.manufacturer) === norm(maker));
  if (mine.length < min) return null;
  const rows = [...new Map(mine.map((p) => [p.source.key, p.source])).values()].sort((a, b) => a.model.localeCompare(b.model));
  const cols = [...new Map(mine.map((p) => [p.target.key, p.target])).values()].sort((a, b) => a.model.localeCompare(b.model));
  const cell = {};
  for (const p of mine) {
    const k = `${p.source.key}|${p.target.key}`;
    const kind = pairKind(p);
    if (!cell[k] || KIND_RANK[kind] < KIND_RANK[cell[k]]) cell[k] = kind;
  }
  return { rows, cols, cell };
}

const CLUSTERS = { "0x0006": "on and off", "0x0008": "dimming", "0x0300": "colour", "0x0102": "blind position", "0x0201": "heating", "0x0005": "scenes" };
export const clusterText = (cs) => (cs || []).map((c) => CLUSTERS[c] || c).join(", ");

/**
 * One entry per pair of models, whichever way they were bound (direct, or
 * through a group): [{ key, source, target, modes: [pair, ...], kind,
 * reports }], so the same two devices never show as two separate cards.
 * kind is the best of the ways, since a pair is proven when any way works.
 */
export function groupPairs(pairs) {
  const by = new Map();
  for (const p of pairs) {
    const k = `${p.source.key}|${p.target.key}`;
    const g = by.get(k) || { key: k, source: p.source, target: p.target, modes: [], kind: "none", reports: 0 };
    g.modes.push(p);
    g.reports += p.reports || 0;
    const kind = pairKind(p);
    if (KIND_RANK[kind] < KIND_RANK[g.kind]) g.kind = kind;
    by.set(k, g);
  }
  for (const g of by.values()) g.modes.sort((a, b) => (a.mode === "direct" ? 0 : 1) - (b.mode === "direct" ? 0 : 1));
  return [...by.values()].sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || b.reports - a.reports || a.key.localeCompare(b.key));
}

const sameDevice = (d, dev) => norm(d.manufacturer) === norm(dev.manufacturer) && norm(d.model) === norm(dev.model);

/** What one device works with: { controls, controlledBy }, each grouped by partner model, proven first. */
export function deviceView(pairs, device) {
  const mine = pairs.filter((p) => sameDevice(p.source, device) || sameDevice(p.target, device));
  return {
    controls: groupPairs(mine.filter((p) => sameDevice(p.source, device))),
    controlledBy: groupPairs(mine.filter((p) => sameDevice(p.target, device) && !sameDevice(p.source, device))),
  };
}

/** Models in the pairs whose name matches a search, for "show everything X works with". */
export function matchingDevices(pairs, q, limit = 5) {
  const words = norm(q).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const by = new Map();
  for (const p of pairs) for (const d of [p.source, p.target]) if (!by.has(d.key)) by.set(d.key, d);
  return [...by.values()]
    .filter((d) => {
      const hay = norm(`${deviceName(d)} ${d.key}`);
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => deviceName(a).localeCompare(deviceName(b)))
    .slice(0, limit);
}
