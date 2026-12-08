// One name per firmware version. Home Assistant holds a device's version as
// a number ("0x00001007"); the device itself names it ("1.0.7"). Scans
// since schema 2 record both, and that pairing (evidence, never a guess
// from the digits) lets everything else use the device's own name, so a
// version doesn't show up twice ("1.0.7, 0x00001007"). Where no scan has
// paired a number, it stays as it is.
//
// A maker's own way of writing its numbers is learned the same way: where
// every paired scan of a maker's devices (at least 3, from at least 2
// models) fits one format, such as SONOFF's 0x00001100 = 1.1.0, ZHA Bindings
// Manager and the website use it to show that maker's other numbers by name,
// marked as read from the number. One paired scan that doesn't fit, and the
// rule is gone. data/firmware-formats.json publishes the learned rules. It's
// for display only: the database still files a version under the number.
"use strict";

/** A firmware file version as an integer, from 0x hex or decimal; else null. */
function fileVersionInt(v) {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? v : null;
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (/^0x[0-9a-f]{1,8}$/i.test(s)) return parseInt(s, 16);
  if (/^\d{1,10}$/.test(s)) return Number(s);
  return null;
}

/** The formats a maker can write its file version in. Each returns null
 *  for a number it can't express. Shared with firmware-updates.js. */
const FORMATS = {
  // 0x00001100 = 1.1.0 (SONOFF): two nibbles, then the low byte.
  "nibble.nibble.byte": (n) => (n <= 0xffff ? `${(n >> 12) & 15}.${(n >> 8) & 15}.${n & 255}` : null),
  // 0x00010007 = 1.0.7: three bytes.
  "byte.byte.byte": (n) => (n <= 0xffffff ? `${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}` : null),
  // 0x01020304 = 1.2.3.4: four bytes.
  "byte.byte.byte.byte": (n) => `${(n >>> 24) & 255}.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`,
  // 4102 = "4102": the number itself.
  decimal: (n) => String(n),
};
const MIN_PAIRS = 3;
const MIN_MODELS = 2;

const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Map<int, name> straight from scans that recorded both. */
function scanPairs(observations) {
  const pairs = new Map();
  for (const o of observations || []) {
    const id = (o && o.identity) || {};
    const n = fileVersionInt(id.registry_firmware);
    if (n == null || !id.sw_build_id) continue;
    if (!pairs.has(n)) pairs.set(n, String(id.sw_build_id));
  }
  return pairs;
}

/** One maker's format, from [{ model, n, name }]: the first that every pair
 *  fits, with enough pairs and models; else null. */
function formatFor(pairs) {
  const distinct = [...new Map(pairs.map((p) => [`${p.model}|${p.n}`, p])).values()];
  if (distinct.length < MIN_PAIRS || new Set(distinct.map((p) => p.model)).size < MIN_MODELS) return null;
  for (const [format, fn] of Object.entries(FORMATS)) {
    if (distinct.every((p) => fn(p.n) === p.name)) {
      const ex = distinct[distinct.length - 1];
      return { format, pairs: distinct.length, models: new Set(distinct.map((p) => p.model)).size, example: { number: `0x${ex.n.toString(16).padStart(8, "0")}`, name: ex.name } };
    }
  }
  return null;
}

/** Learned rules: { "<maker slug>": { format, pairs, models, example } }, from
 *  device files ({ observations }) or [{ manufacturer, model, observations }]. */
function learnFormats(files) {
  const byMaker = {};
  for (const f of files || []) {
    const obs = (f && f.observations) || [];
    const maker = slug(f.manufacturer || (obs[0] && obs[0].manufacturer));
    const model = slug(f.model || (obs[0] && obs[0].model));
    if (!maker) continue;
    for (const [n, name] of scanPairs(obs)) (byMaker[maker] = byMaker[maker] || []).push({ model, n, name });
  }
  const out = {};
  for (const [maker, pairs] of Object.entries(byMaker).sort()) {
    const rule = formatFor(pairs);
    if (rule) out[maker] = rule;
  }
  return out;
}

let RULES = {};
/** Use these learned rules from now on (the index rebuild sets them first). */
function useFormats(rules) {
  RULES = rules || {};
}

/** A name for a number from a learned rule, or null. */
function formatName(maker, n) {
  const rule = RULES[slug(maker)];
  const fn = rule && FORMATS[rule.format];
  return fn && n != null ? fn(n) : null;
}

/** Map<int, name> from a device file's observations: scans that recorded
 *  both. Evidence only; learned formats are for display (formatName) and
 *  never change how the database files a version. */
const pairsFromObservations = scanPairs;

/** The name to use for a firmware: given as { sw_build_id, registry_sw_version }
 *  or a plain string. The device's own name when known or paired. */
function firmwareName(fw, pairs) {
  if (fw == null) return "unknown";
  if (typeof fw === "string") {
    const n = fileVersionInt(fw);
    return (n != null && pairs && pairs.get(n)) || fw || "unknown";
  }
  if (fw.sw_build_id) return String(fw.sw_build_id);
  const reg = fw.registry_sw_version || fw.registry_firmware;
  if (!reg) return "unknown";
  const n = fileVersionInt(String(reg));
  return (n != null && pairs && pairs.get(n)) || String(reg);
}

module.exports = { fileVersionInt, pairsFromObservations, firmwareName, FORMATS, learnFormats, useFormats, formatName };
