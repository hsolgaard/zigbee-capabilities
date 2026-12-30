// "Works together" (docs/works-together.html): pure helpers over
// data/pairs.json, kept apart from the page so they can be tested.

import { layerKind, PROVEN_HOMES } from "./issues-data.js?v=2026.12.30";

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
/**
 * Results that differ only by firmware (2026.12.30): failed on older firmware
 * of one side, works on newer. Same rule as the database's requests: every
 * firmware has only working or only failing results, and every failing one
 * sorts before every working one. Returns { side, from, failedOn } or null.
 */
const fwOrderParts = (v) => {
  const s = String(v == null ? "" : v).trim();
  if (/^0x[0-9a-f]+$/i.test(s)) return { style: "int", parts: [parseInt(s, 16)] };
  if (/^\d+(\.\d+)+$/.test(s)) return { style: "dotted", parts: s.split(".").map(Number) };
  if (/^\d+$/.test(s)) return { style: "int", parts: [Number(s)] };
  return null;
};
const fwCompare = (a, b) => {
  const x = fwOrderParts(a);
  const y = fwOrderParts(b);
  if (!x || !y || x.style !== y.style) return null;
  for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
    const d = (x.parts[i] || 0) - (y.parts[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
};
export function firmwareChange(p) {
  const bf = Object.values((p && p.by_firmware) || {});
  for (const side of ["source", "target"]) {
    const by = new Map();
    for (const e of bf) {
      const v = e[side];
      if (v == null || v === "") continue;
      const w = e.works || {};
      const cur = by.get(v) || { good: 0, bad: 0 };
      cur.good += w.yes || 0;
      cur.bad += (w.no || 0) + (w.some || 0);
      by.set(v, cur);
    }
    const good = [...by].filter(([, c]) => c.good && !c.bad).map(([v]) => v);
    const bad = [...by].filter(([, c]) => c.bad && !c.good).map(([v]) => v);
    if (!good.length || !bad.length || [...by.values()].some((c) => c.good && c.bad)) continue;
    if (!bad.every((b) => good.every((g) => fwCompare(b, g) === -1))) continue;
    const sorted = (xs) => [...xs].sort((a, b) => fwCompare(a, b) || 0);
    return { side, from: sorted(good)[0], failedOn: sorted(bad) };
  }
  return null;
}
/** "Mixed" results explained by a firmware update count as working, from
 *  that firmware on; firmwareNote says which. */
export const pairKind = (p) => {
  const k = layerKind(p);
  return k === "warn" && firmwareChange(p) ? "good" : k;
};
export function firmwareNote(p) {
  const c = layerKind(p) === "warn" ? firmwareChange(p) : null;
  if (!c) return "";
  const dev = (p[c.side] && p[c.side].model) || (c.side === "source" ? "the controller" : "the controlled device");
  return `From ${dev} firmware ${c.from}; didn't work on ${c.failedOn.join(", ")}.`;
}
/** Works, and at least PROVEN_HOMES homes say so. */
export const isProven = (p) => layerKind(p) === "good" && (p.homes || 0) >= PROVEN_HOMES;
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

/**
 * Counts per grid square, by unique pair of models (UAT 28), the same way the
 * list below it counts: a pair bound both directly and through a group is
 * one pair. { "from|to": { pairs, works, proven, direct, group, kind } }:
 * works and proven count pairs where either way does; direct and group
 * count pairs that work that way.
 */
export function gridCounts(pairs, typeOf) {
  const out = {};
  for (const g of groupPairs(pairs)) {
    const k = `${typeOf(g.source.key, "from")}|${typeOf(g.target.key, "to")}`;
    const c = (out[k] = out[k] || { pairs: 0, proven: 0, works: 0, direct: 0, group: 0, kind: "none" });
    c.pairs += 1;
    const good = g.modes.filter((m) => pairKind(m) === "good");
    if (good.length) c.works += 1;
    if (g.modes.some((m) => isProven(m))) c.proven += 1;
    if (good.some((m) => m.mode === "direct")) c.direct += 1;
    if (good.some((m) => m.mode === "group")) c.group += 1;
    if (KIND_RANK[g.kind] < KIND_RANK[c.kind]) c.kind = g.kind;
  }
  return out;
}

/** "Works directly and through a group" for a pair of models, from the ways that work. */
export function waysText(g) {
  const ways = new Set(g.modes.filter((m) => pairKind(m) === "good").map((m) => m.mode));
  if (ways.has("direct") && ways.has("group")) return "Works directly and through a group";
  if (ways.has("direct")) return "Works directly";
  if (ways.has("group")) return "Works through a group";
  return "";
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

// ---- Setups: what working homes had, and what made the difference ----

export const humanValue = (v) =>
  String(v)
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();

/** Settings that don't change whether a binding works (what a device does
 *  after a power cut, its LEDs): kept in the full table, left out of the
 *  steps and the card, as a rule by kind of setting, not by device. */
export const BESIDE_THE_POINT = /(start_?up|power_?on|startup|(^|_)led($|_)|indicator|backlight)/i;
export const aboutBinding = (key, label) => !BESIDE_THE_POINT.test(key) && !BESIDE_THE_POINT.test(String(label || "").replace(/\s+/g, "_"));

/**
 * What one end of a pair had, setting by setting: [{ label, value, kind,
 * homes, reports, either }], kind "needed" (a contrast: it worked with this
 * value and failed with another, or 2+ homes agree and nothing else worked)
 * or "had" (every working report had it, but nothing shows it mattered).
 * either: working reports had different values, so it didn't matter.
 */
export function endSetup(end) {
  const out = [];
  if (!end || !end.by_setting) return out;
  for (const [key, st] of Object.entries(end.by_setting)) {
    if (!aboutBinding(key, st.label)) continue;
    const vals = Object.entries(st.values || {});
    const working = vals.filter(([, c]) => c.works && c.works.yes > 0);
    const failing = vals.filter(([, c]) => c.works && c.works.no > 0);
    if (!working.length) continue;
    const label = st.label || key.replace(/_/g, " ");
    if (working.length > 1) {
      out.push({ key, label, value: working.map(([v]) => humanValue(v)).join(" or "), kind: "either", homes: 0, reports: 0, either: true, perEndpoint: !!st.per_endpoint });
      continue;
    }
    const [v, c] = working[0];
    const contrast = failing.some(([fv]) => fv !== v) && !(c.works.no > 0);
    const agreed = c.homes >= 2;
    out.push({ key, label, value: humanValue(v), kind: contrast || agreed ? "needed" : "had", homes: c.homes || 0, reports: c.reports || 0, contrast, perEndpoint: !!st.per_endpoint });
  }
  const order = { needed: 0, had: 1, either: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || a.label.localeCompare(b.label));
}

/** The quirk working reports had at this end: { name, builtin, homes } or null (none, or they differ). */
export function endQuirk(end) {
  if (!end || !end.by_quirk) return null;
  const working = Object.entries(end.by_quirk).filter(([, q]) => q.works && q.works.yes > 0);
  if (working.length !== 1) return null;
  const [name, q] = working[0];
  if (name === "none") return null;
  return { name, builtin: q.builtin, homes: q.homes || 0 };
}

export const quirkSource = (q) => (q.builtin === true ? "built into ZHA" : q.builtin === false ? "a custom quirk" : "quirk");

/** A short setup line for a card: [{ who, text, kind }] with needed first. */
export function setupSummary(p) {
  if (!p.setup) return [];
  const items = [];
  for (const [side, dev] of [
    ["source", p.source],
    ["target", p.target],
  ]) {
    const end = p.setup[side];
    for (const s of endSetup(end)) if (s.kind !== "either") items.push({ who: dev.model, text: `${s.label} ${s.value}`, kind: s.kind });
    const q = endQuirk(end);
    if (q && q.builtin === false) items.push({ who: dev.model, text: `custom quirk ${q.name}`, kind: "had" });
  }
  return items.sort((a, b) => (a.kind === "needed" ? 0 : 1) - (b.kind === "needed" ? 0 : 1));
}

/** Link to a pair's own page. */
export const pairUrl = (source, target) => `pair.html?source=${encodeURIComponent(source.key)}&target=${encodeURIComponent(target.key)}`;

// ---- Older binding tests, where the other device wasn't recorded ----
// Before binding reports (ZHA Bindings Manager 1.17), a binding test only
// recorded how it went (data/behaviour.json direct_binding/group_binding),
// not which model was on the other end. They still warn buyers, so the
// page lists them by device (UAT 16).

const OLD_RESULT = { works: "worked", stored_ignored: "accepted, then ignored", rejected: "refused", partial: "partly worked" };

/** [{ key, manufacturer, model, mode, counts, homes, kind, text }], failures first. */
export function olderTests(behaviour) {
  const out = [];
  for (const [key, d] of Object.entries(behaviour || {})) {
    for (const [field, mode] of [
      ["direct_binding", "direct"],
      ["group_binding", "group"],
    ]) {
      const full = d && d[field];
      // "older" (UAT 18) holds the older tests alone; newer binding reports
      // are also added to "counts" but already appear as pairs.
      const t = full && full.older ? full.older : full;
      if (!t || !t.counts || !Object.values(t.counts).some((n) => n)) continue;
      const c = t.counts;
      const good = c.works || 0;
      const bad = (c.stored_ignored || 0) + (c.rejected || 0);
      const part = c.partial || 0;
      const kind = good && !bad && !part ? "good" : good || part ? "warn" : bad ? "bad" : "none";
      const text = Object.entries(c)
        .filter(([, n]) => n)
        .map(([r, n]) => `${OLD_RESULT[r] || r.replace(/_/g, " ")} ${n}`)
        .join(" · ");
      out.push({ key, manufacturer: d.manufacturer, model: d.model, mode, counts: c, homes: t.homes || 0, kind, text });
    }
  }
  const rank = { bad: 0, warn: 1, good: 2, none: 3 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || deviceName(a).localeCompare(deviceName(b)));
}

/** The same filters as the pairs, for one device's older tests. */
export function filterOlder(list, f) {
  const words = norm(f.q).trim().split(/\s+/).filter(Boolean);
  return list.filter((t) => {
    if (f.works && t.kind !== "good" && t.kind !== "warn") return false;
    if (f.direct && !f.group && t.mode !== "direct") return false;
    if (f.group && !f.direct && t.mode !== "group") return false;
    if (f.maker && norm(t.manufacturer) !== norm(f.maker)) return false;
    if (f.device && !(norm(t.manufacturer) === norm(f.device.manufacturer) && norm(t.model) === norm(f.device.model))) return false;
    if (words.length) {
      const hay = norm(`${deviceName(t)} ${t.key}`);
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

// ---- Firmware by name (UAT 18) ----
// Results record firmware as each report gave it: a name (1.1.0) or Home
// Assistant's number (0x00001006). Where the maker's numbering is known
// (data/firmware-formats.json), the number is shown by name, and rows that
// turn out to be the same version are added together.

const hexInt = (f) => (/^0x[0-9a-f]+$/i.test(String(f || "")) ? parseInt(String(f), 16) : null);

/** (manufacturer, firmware) -> the firmware's name where it can be read, else as given. */
export function firmwareReader(formats, formatName) {
  return (manufacturer, f) => {
    const n = hexInt(f);
    return (n != null && formats && formatName(formats, manufacturer, n)) || f;
  };
}

const addLayers = (a, b) => ({
  accepted: (a.accepted || 0) + (b.accepted || 0),
  refused: (a.refused || 0) + (b.refused || 0),
  works: Object.fromEntries(["yes", "some", "no", "not_sure"].map((k) => [k, ((a.works || {})[k] || 0) + ((b.works || {})[k] || 0)])),
  seen: Object.fromEntries(["presses", "followed", "missed"].map((k) => [k, ((a.seen || {})[k] || 0) + ((b.seen || {})[k] || 0)])),
});

/** A pair's by_firmware rows with names read, same versions added together. */
export function firmwareRows(p, read) {
  const by = new Map();
  for (const f of Object.values(p.by_firmware || {})) {
    const source = read ? read(p.source.manufacturer, f.source) : f.source;
    const target = read ? read(p.target.manufacturer, f.target) : f.target;
    const k = `${source}|${target}`;
    const cur = by.get(k);
    by.set(k, cur ? { ...addLayers(cur, f), source, target } : { ...f, source, target });
  }
  return [...by.values()];
}
