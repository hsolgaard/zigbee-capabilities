// Binding reports (ZHA Bindings Manager / Zigbee Network Manager 1.17.0+):
// many bindings in one submission, each with both ends and two kinds of
// evidence kept apart:
//   accepted: "accepted" (in the device's own binding table) or "refused"
//             (a bind the device answered and didn't store);
//   works:    the owner's answer: "yes" | "some" | "no" | "not_sure"
//             (null when refused), plus what lost-binding watching saw.
// Stored one file per issue under data/binding-reports/ by
// ingest-submission.yml, and counted into data/behaviour.json by
// rebuild-capability-index.yml, together with the older one-binding
// behaviour reports in device files (source side only).
//
// Record: { kind: "binding_report", schema: 1, installation_id, environment,
//   card_version, bindings: [{ report_id, mode: "direct"|"group",
//     source: { manufacturer, model, firmware: { sw_build_id, registry_sw_version }, endpoint },
//     target: { manufacturer, model, firmware, endpoint }                (direct)
//           | { group_members: [{ manufacturer, model, firmware, count }], member_count }, (group)
//     clusters: ["0x0006"], accepted, works, seen: { presses, followed, missed }, how }] }
// No names, areas or addresses.
//
// Counting: a report id is one binding in one home; sharing it again (an
// answer added later) replaces the earlier report rather than adding to
// it, and a later one marked withdrawn removes it. Homes are distinct
// installation ids.
//
// Schema 2 (card 1.18.0) adds each end's setup: quirk { name, builtin } and
// settings [{ key, label, kind: "on_off"|"choice", value }], the settings
// Home Assistant shows under Configuration, named by the integration's own
// names. The summary keeps, per device, role and mode, results by setting
// value (by_setting) and by quirk (by_quirk), with homes, so a page can say
// "works with Detach relay on: 4 homes".
"use strict";

const { cleanContext, realFirmware } = require("./context.cjs");
const { firmwareName } = require("./firmware-names.cjs");
const crypto = require("crypto");
const { purposeOf } = require("./binding-purpose.cjs");

// A short one-way tag for an installation (first 12 hex of SHA-256 of its
// ID), so a card can tell "my home already counts here" without the
// database listing installation IDs next to devices. The card computes the
// same tag from its own ID, locally.
const homeTag = (id) => crypto.createHash("sha256").update(String(id)).digest("hex").slice(0, 12);
const tagsOf = (set) => [...set].map(homeTag).sort();

const str = (v, n = 80) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const int = (v, max = 1e6) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const HEX = /^0x[0-9a-f]{4}$/;
const RID = /^[0-9a-f]{16}$/;
const WORKS = ["yes", "some", "no", "not_sure"];

const slugify = (s) =>
  (s || "unknown")
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "unknown";

const cleanFw = (f) => ({ sw_build_id: str((f || {}).sw_build_id, 60) || null, registry_sw_version: realFirmware(str((f || {}).registry_sw_version, 60)) || null });
const KEY = /^[a-z0-9_]{1,60}$/;
function cleanSetup(e, out) {
  if (!e || typeof e !== "object") return out;
  if (e.quirk && typeof e.quirk === "object") {
    out.quirk = { name: str(e.quirk.name, 60) || null, builtin: typeof e.quirk.builtin === "boolean" ? e.quirk.builtin : null };
  } else if ("quirk" in e) out.quirk = null;
  if (Array.isArray(e.settings)) {
    // Schema 3 (card 1.18.2): a setting can carry the endpoint it belongs to
    // (a ZBM5-3C has a Detach relay per relay). One per key and endpoint.
    const seen = new Set();
    const ep = (x) => (Number.isInteger(x.endpoint) && x.endpoint >= 0 && x.endpoint <= 255 ? x.endpoint : null);
    out.settings = e.settings
      .filter((x) => x && KEY.test(x.key || "") && ["on_off", "choice"].includes(x.kind) && typeof x.value === "string")
      .filter((x) => {
        const k = `${x.key}|${ep(x)}`;
        return !seen.has(k) && seen.add(k);
      })
      .slice(0, 40)
      .map((x) => {
        const o = { key: x.key, label: str(x.label, 60) || x.key.replace(/_/g, " "), kind: x.kind, value: str(x.value, 40) };
        if (ep(x) != null) o.endpoint = ep(x);
        return o;
      });
  }
  return out;
}
const cleanEnd = (e) => cleanSetup(e, { manufacturer: str((e || {}).manufacturer), model: str((e || {}).model), firmware: cleanFw((e || {}).firmware) });

function validate(input) {
  const errors = [];
  if (!input || typeof input !== "object" || input.kind !== "binding_report") return { record: null, errors: ["Not a binding report."] };
  const record = {
    kind: "binding_report",
    schema: [2, 3].includes(input.schema) ? input.schema : 1,
    ...cleanContext(input),
    card_version: str(input.card_version, 30),
    bindings: [],
  };
  const list = Array.isArray(input.bindings) ? input.bindings : [];
  if (!list.length) errors.push("No bindings in the report.");
  if (list.length > 500) errors.push("More than 500 bindings in one report.");
  const ids = new Set();
  list.slice(0, 500).forEach((b, n) => {
    if (!b || typeof b !== "object") return errors.push(`Binding ${n + 1} isn't an object.`);
    if (!RID.test(b.report_id || "") || ids.has(b.report_id)) return errors.push(`Binding ${n + 1} has a missing or repeated report_id.`);
    ids.add(b.report_id);
    if (!["direct", "group"].includes(b.mode)) return errors.push(`Binding ${n + 1}: mode must be direct or group.`);
    if (!["accepted", "refused"].includes(b.accepted)) return errors.push(`Binding ${n + 1}: accepted must be accepted or refused.`);
    // No answer (null): a technical binding (Identify and similar) has no
    // control function to try, so the card doesn't ask (1.20.1).
    const works = b.accepted === "refused" || b.works === null ? null : WORKS.includes(b.works) ? b.works : "not_sure";
    const source = { ...cleanEnd(b.source), endpoint: int((b.source || {}).endpoint, 255) };
    if (!source.manufacturer && !source.model) return errors.push(`Binding ${n + 1} has no source model.`);
    const clusters = [...new Set((Array.isArray(b.clusters) ? b.clusters : []).map((c) => String(c).toLowerCase()).filter((c) => HEX.test(c)))].slice(0, 20);
    if (!clusters.length) return errors.push(`Binding ${n + 1} has no clusters.`);
    let target;
    if (b.mode === "direct") target = { ...cleanEnd(b.target), endpoint: int((b.target || {}).endpoint, 255) };
    else {
      const t = b.target || {};
      target = {
        group_members: (Array.isArray(t.group_members) ? t.group_members : [])
          .slice(0, 30)
          .map((m) => ({ ...cleanEnd(m), count: int(m && m.count, 1000) || 1 }))
          .filter((m) => m.manufacturer || m.model),
        member_count: int(t.member_count, 1000) || 0,
      };
    }
    const out = { report_id: b.report_id, mode: b.mode, source, target, clusters, accepted: b.accepted, works, how: b.how === "made" ? "made" : "existing" };
    if (b.withdrawn === true) {
      out.works = null;
      out.withdrawn = true;
    }
    const s = b.seen;
    if (s && int(s.presses) > 0) out.seen = { presses: int(s.presses), followed: int(s.followed) || 0, missed: int(s.missed) || 0 };
    record.bindings.push(out);
  });
  return { record, errors };
}

/** One normalised event per binding, from a new report or an old
 *  behaviour report (source side only, no target). */
function eventsFromReport(r, { homeOf = null } = {}) {
  const at = (r.provenance && r.provenance.submitted_at) || null;
  const id = r.installation_id || null;
  const home = id && homeOf ? homeOf(id) : id;
  // A maker's own lab tests (UAT 26): welcome, but never an independent home.
  // Marked by ingest when the issue carries the manufacturer-test label.
  const maker = ((r.provenance && r.provenance.origin) || "") === "manufacturer";
  return (r.bindings || []).map((b) => ({
    report_id: b.report_id,
    home: maker ? null : home,
    // The installation's own tag, kept for matching a home's own results
    // even when it's counted under another ID (UAT 32).
    installation: maker ? null : id,
    // Which share it came from: separate bindings in one share are separate
    // devices, the same binding shared again is not (UAT 32).
    share: (r.provenance && r.provenance.source_issue) || null,
    maker_tested: maker,
    system: (r.environment && r.environment.system) || null,
    at,
    mode: b.mode,
    source: b.source,
    targets: b.mode === "direct" ? [b.target] : (b.target.group_members || []),
    clusters: b.clusters,
    accepted: b.accepted,
    // What it's for (UAT 29). Only a control binding can "work": for an
    // Identify-only binding, a "works" answer can't mean the devices operate
    // each other, so it's kept as accepted only.
    purpose: purposeOf(b.clusters),
    works: purposeOf(b.clusters) === "control" ? b.works : null,
    works_reported: b.works == null ? null : b.works,
    seen: b.seen || null,
    withdrawn: b.withdrawn === true,
  }));
}

const OLD = {
  works: { accepted: "accepted", works: "yes" },
  partial: { accepted: "accepted", works: "some" },
  stored_ignored: { accepted: "accepted", works: "no" },
  rejected: { accepted: "refused", works: null },
};
function eventFromBehaviourReport(r, n) {
  const m = OLD[r.result];
  if (!m || !["group_binding", "direct_binding"].includes(r.behaviour)) return null;
  return {
    report_id: `old-${(r.provenance && r.provenance.source_issue) || n}`,
    home: r.installation_id || null,
    at: (r.provenance && r.provenance.submitted_at) || null,
    mode: r.behaviour === "group_binding" ? "group" : "direct",
    source: { manufacturer: r.manufacturer, model: r.model, firmware: r.firmware || {}, endpoint: r.endpoint },
    targets: [],
    clusters: (r.clusters || []).map((c) => String(c).toLowerCase()),
    ...m,
    purpose: purposeOf(r.clusters),
    seen: null,
  };
}

/**
 * One home, two installation IDs (UAT 32). A home that moves from the card
 * to the integration (or clears its browser) gets a new ID, and sharing the
 * same bindings again then looked like a second home agreeing. Two IDs are
 * treated as one home when their shares hold at least 3 identical bindings
 * (same devices, firmware, settings, endpoints and clusters), making up at
 * least 80% of the smaller one, on the same system and coordinator model.
 * Two different homes would need the same devices on the same firmware with
 * the same settings, bound the same way, several times over.
 * Returns { installation_id: id it's counted under }, the earliest ID.
 */
const SAME_HOME_MIN = 3;
const SAME_HOME_SHARE = 0.8;
function sortedJson(v) {
  if (Array.isArray(v)) return `[${v.map(sortedJson).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${sortedJson(v[k])}`).join(",")}}`;
  return JSON.stringify(v === undefined ? null : v);
}
function deviceSig(d) {
  if (!d) return null;
  const settings = (d.settings || []).map((x) => ({ key: x.key, value: x.value === undefined ? null : x.value })).sort((a, b) => String(a.key).localeCompare(String(b.key)));
  return { mf: d.manufacturer || null, model: d.model || null, fw: d.firmware || null, ep: d.endpoint == null ? null : d.endpoint, settings };
}
function bindingSig(b) {
  const targets = b.mode === "direct" ? [deviceSig(b.target)] : ((b.target && b.target.group_members) || []).map(deviceSig);
  return sortedJson({
    mode: b.mode,
    source: deviceSig(b.source),
    targets: targets.map(sortedJson).sort(),
    clusters: (b.clusters || []).map((c) => String(c).toLowerCase()).sort(),
  });
}
function sameHomes(reports) {
  const inst = new Map();
  for (const r of reports || []) {
    const id = r && r.installation_id;
    if (!id || ((r.provenance && r.provenance.origin) || "") === "manufacturer") continue;
    const i = inst.get(id) || { id, sigs: new Set(), coords: new Set(), systems: new Set(), first: null };
    const env = r.environment || {};
    if (env.coordinator && env.coordinator.model) i.coords.add(String(env.coordinator.model));
    if (env.system) i.systems.add(env.system);
    for (const b of r.bindings || []) if (!b.withdrawn) i.sigs.add(bindingSig(b));
    const at = (r.provenance && r.provenance.submitted_at) || "";
    if (at && (!i.first || at < i.first)) i.first = at;
    inst.set(id, i);
  }
  const list = [...inst.values()].sort((a, b) => String(a.first || "~").localeCompare(String(b.first || "~")) || a.id.localeCompare(b.id));
  const root = new Map(list.map((i) => [i.id, i.id]));
  const find = (id) => {
    while (root.get(id) !== id) id = root.get(id);
    return id;
  };
  const overlap = (a, b) => [...a].some((x) => b.has(x));
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (!overlap(a.coords, b.coords) || !overlap(a.systems, b.systems)) continue;
      let shared = 0;
      for (const x of a.sigs) if (b.sigs.has(x)) shared += 1;
      if (shared < SAME_HOME_MIN || shared < SAME_HOME_SHARE * Math.min(a.sigs.size, b.sigs.size)) continue;
      const ra = find(a.id);
      const rb = find(b.id);
      if (ra === rb) continue;
      // Counted under the earliest ID.
      const ia = list.findIndex((x) => x.id === ra);
      const ib = list.findIndex((x) => x.id === rb);
      if (ia <= ib) root.set(rb, ra);
      else root.set(ra, rb);
    }
  }
  const out = {};
  for (const i of list) if (find(i.id) !== i.id) out[i.id] = find(i.id);
  return out;
}

/** Keeps the latest event per report id (a binding shared again). */
function latestPerReport(events) {
  const by = new Map();
  for (const e of events) {
    const prev = by.get(e.report_id);
    if (!prev || String(e.at || "") >= String(prev.at || "")) by.set(e.report_id, e);
  }
  // The latest says withdrawn: the owner removed it.
  return [...by.values()].filter((e) => !e.withdrawn);
}

// pairsByKey: { "mfr/model": Map<int, name> } from scans (firmware-names.cjs).
let PAIRS = {};
const fwName = (f, key) => firmwareName(f, PAIRS[key]);
// Model strings that are the same product (data/device-names.json same_as):
// counted under one device key (UAT 18). Set by setAliases().
let ALIASES = {};
function setAliases(sameAs) {
  ALIASES = sameAs && typeof sameAs === "object" ? sameAs : {};
}
const canonicalKey = (k) => ALIASES[k] || k;
const keyOf = (e) => canonicalKey(`${slugify(e.manufacturer)}/${slugify(e.model)}`);
const other = (e) => ({ key: keyOf(e), manufacturer: e.manufacturer || null, model: e.model || null });

function emptyLayers() {
  return { accepted: 0, refused: 0, works: { yes: 0, some: 0, no: 0, not_sure: 0 }, seen: { presses: 0, followed: 0, missed: 0 } };
}
function addLayers(l, e) {
  l[e.accepted === "refused" ? "refused" : "accepted"] += 1;
  if (e.works && l.works[e.works] != null) l.works[e.works] += 1;
  if (e.seen) {
    l.seen.presses += e.seen.presses || 0;
    l.seen.followed += e.seen.followed || 0;
    l.seen.missed += e.seen.missed || 0;
  }
}
function layerBlock() {
  return { ...emptyLayers(), reports: 0, homes: 0, by_firmware: {}, by_clusters: {}, by_setting: {}, by_quirk: {}, partners: {}, last_reported: null, _homes: new Set() };
}
function counted() {
  return { ...emptyLayers(), reports: 0, homes: 0, _homes: new Set() };
}
function addCounted(c, e) {
  addLayers(c, e);
  c.reports += 1;
  if (e.home) c._homes.add(e.home);
}
/** This end's setup: results by each setting's value, and by quirk. */
function addSetup(block, e, end) {
  if (!end) return;
  if ("quirk" in end) {
    const q = end.quirk;
    const qk = q && q.name ? q.name : "none";
    const qb = (block.by_quirk[qk] = block.by_quirk[qk] || { builtin: q ? q.builtin : null, ...counted() });
    addCounted(qb, e);
  }
  // Only the settings of the endpoint this binding uses (or settings with
  // no endpoint): a binding from relay 2 counts relay 2's Detach relay. The
  // label loses its endpoint number ("Detach relay 2" → "Detach relay").
  const ep = end.endpoint;
  for (const st of end.settings || []) {
    if (st.endpoint != null && ep != null && st.endpoint !== ep) continue;
    const label = st.endpoint != null ? String(st.label || "").replace(/\s+\d+$/, "") : st.label;
    const sb = (block.by_setting[st.key] = block.by_setting[st.key] || { label, kind: st.kind, quirks: {}, values: {} });
    // A setting per relay or button: the page can say which one.
    if (st.endpoint != null) sb.per_endpoint = true;
    const v = (sb.values[st.value] = sb.values[st.value] || counted());
    addCounted(v, e);
    const qn = end.quirk && end.quirk.name ? end.quirk.name : "none";
    sb.quirks[qn] = (sb.quirks[qn] || 0) + 1;
  }
}
function addTo(block, e, fw, other, end) {
  addSetup(block, e, end);
  addLayers(block, e);
  block.reports += 1;
  if (e.home) block._homes.add(e.home);
  const f = (block.by_firmware[fw] = block.by_firmware[fw] || { ...emptyLayers(), homes: 0, _homes: new Set() });
  addLayers(f, e);
  // Homes per firmware (UAT 26), so "confirmed on the new firmware" can say
  // in how many homes, not just how many reports.
  if (e.home) f._homes.add(e.home);
  const ck = [...new Set(e.clusters)].sort().join(",") || "unknown";
  const c = (block.by_clusters[ck] = block.by_clusters[ck] || emptyLayers());
  addLayers(c, e);
  // Which devices it was bound with, each with its own evidence, so a page
  // can show (and link to) the devices it's been proven to work with.
  for (const o of [].concat(other || [])) {
    const p = (block.partners[o.key] = block.partners[o.key] || { manufacturer: o.manufacturer, model: o.model, reports: 0, ...emptyLayers() });
    p.reports += 1;
    addLayers(p, e);
  }
  if (e.at && (!block.last_reported || e.at > block.last_reported)) block.last_reported = e.at;
}
function finishCounted(c) {
  c.homes = c._homes.size;
  delete c._homes;
  return c;
}
function finish(block) {
  finishCounted(block);
  for (const q of Object.values(block.by_quirk || {})) finishCounted(q);
  for (const st of Object.values(block.by_setting || {})) for (const v of Object.values(st.values)) finishCounted(v);
  for (const f of Object.values(block.by_firmware || {})) if (f._homes) finishCounted(f);
  return block;
}

/**
 * Binding evidence per device: `binding.direct|group` for the device that
 * controls (by its own firmware), `controlled_by.direct|group` for the
 * device controlled (by its firmware, with which models controlled it).
 * Returns { [mfr/model]: { manufacturer, model, binding, controlled_by } }.
 */
function summarise(events, { pairsByKey = {} } = {}) {
  PAIRS = pairsByKey;
  const out = {};
  const dev = (e) => {
    const k = keyOf(e);
    return (out[k] = out[k] || { manufacturer: e.manufacturer || null, model: e.model || null });
  };
  for (const e of latestPerReport(events)) {
    const s = dev(e.source);
    if (e.purpose && e.purpose !== "control") {
      // Technical, reporting or unknown bindings: evidence a binding was
      // accepted, not that one device operates another (UAT 29).
      const t = (s.technical = s.technical || { reports: 0, accepted: 0, refused: 0, homes: 0, clusters: [], purposes: {}, targets: [], _homes: new Set(), _cl: new Set(), _tg: new Map() });
      t.reports += 1;
      if (e.accepted === "accepted") t.accepted += 1;
      if (e.accepted === "refused") t.refused += 1;
      t.purposes[e.purpose] = (t.purposes[e.purpose] || 0) + 1;
      if (e.home) t._homes.add(e.home);
      (e.clusters || []).forEach((c) => t._cl.add(String(c).toLowerCase()));
      for (const tg of e.targets) if (tg && tg.model) t._tg.set(keyOf(tg), other(tg));
      continue;
    }
    s.binding = s.binding || {};
    const sb = (s.binding[e.mode] = s.binding[e.mode] || layerBlock());
    const tg = new Map(e.targets.map((t) => [keyOf(t), other(t)]));
    addTo(sb, e, fwName(e.source.firmware, keyOf(e.source)), [...tg.values()], e.source);
    const seenTargets = new Set();
    for (const t of e.targets) {
      const k = keyOf(t);
      if (seenTargets.has(k)) continue;
      seenTargets.add(k);
      const d = dev(t);
      d.controlled_by = d.controlled_by || {};
      const tb = (d.controlled_by[e.mode] = d.controlled_by[e.mode] || layerBlock());
      addTo(tb, e, fwName(t.firmware, k), other(e.source), t);
    }
  }
  for (const d of Object.values(out)) {
    for (const part of ["binding", "controlled_by"]) for (const b of Object.values(d[part] || {})) finish(b);
    if (d.technical) {
      const t = d.technical;
      t.homes = t._homes.size;
      t.clusters = [...t._cl].sort();
      t.targets = [...t._tg.values()].sort((a, b) => a.key.localeCompare(b.key));
      delete t._homes;
      delete t._cl;
      delete t._tg;
    }
  }
  return out;
}

/**
 * Every pair of devices bound together, for the "Works together" page:
 * { generated_at, pairs: [{ mode, source, target, reports, homes, accepted,
 * refused, works, seen, clusters, by_firmware: { "srcFw|tgtFw": {source,
 * target, ...layers} }, setup: { source, target }, endpoints, systems,
 * last_reported }] }, strongest evidence first.
 *
 * setup is each end's quirk and settings for this pair only (by_quirk,
 * by_setting, counted by result as on device pages), so the pair's own page
 * can say what working setups had and what made the difference.
 * endpoints counts "sourceEp|targetEp", systems counts zha / zigbee2mqtt.
 */
function pairs(events, { pairsByKey = {} } = {}) {
  PAIRS = pairsByKey;
  const by = new Map();
  const tech = new Map();
  for (const e of latestPerReport(events)) {
    const src = other(e.source);
    if (e.purpose && e.purpose !== "control") {
      // Kept apart (UAT 29): these pairs accepted a binding with no control
      // function, so they never count as working together.
      for (const t of e.targets) {
        const tgt = other(t);
        if (!tgt.model) continue;
        const id = `${e.mode}|${src.key}|${tgt.key}`;
        const p = tech.get(id) || { mode: e.mode, source: src, target: tgt, purpose: e.purpose, reports: 0, homes: 0, accepted: 0, refused: 0, clusters: [], last_reported: null, _homes: new Set(), _cl: new Set() };
        p.reports += 1;
        if (e.accepted === "accepted") p.accepted += 1;
        if (e.accepted === "refused") p.refused += 1;
        if (e.home) p._homes.add(e.home);
        (e.clusters || []).forEach((c) => p._cl.add(String(c).toLowerCase()));
        if (e.at && (!p.last_reported || e.at > p.last_reported)) p.last_reported = e.at;
        tech.set(id, p);
      }
      continue;
    }
    const seenTargets = new Set();
    for (const t of e.targets) {
      const tgt = other(t);
      if (!tgt.model) continue;
      if (seenTargets.has(tgt.key)) continue;
      seenTargets.add(tgt.key);
      const id = `${e.mode}|${src.key}|${tgt.key}`;
      let p = by.get(id);
      if (!p) {
        p = {
          mode: e.mode,
          source: src,
          target: tgt,
          reports: 0,
          homes: 0,
          ...emptyLayers(),
          clusters: [],
          by_firmware: {},
          setup: { source: { by_quirk: {}, by_setting: {} }, target: { by_quirk: {}, by_setting: {} } },
          endpoints: {},
          systems: {},
          maker_tested: 0,
          last_reported: null,
          _homes: new Set(),
          _installs: new Set(),
          _shares: new Map(),
          _cl: new Set(),
        };
        by.set(id, p);
      }
      p.reports += 1;
      addLayers(p, e);
      if (e.home) p._homes.add(e.home);
      if (e.installation || e.home) p._installs.add(e.installation || e.home);
      // Separate working bindings of this pair from one installation
      // (UAT 32). A binding keeps its report id when shared again, so this
      // counts bindings, not shares; and it's per installation, not per
      // home, so a home that changed ID isn't counted twice.
      if (e.works === "yes" && e.installation && e.report_id) {
        const k = e.installation;
        if (!p._shares.has(k)) p._shares.set(k, new Set());
        p._shares.get(k).add(e.report_id);
      }
      (e.clusters || []).forEach((c) => p._cl.add(c));
      const sf = fwName(e.source.firmware, src.key);
      const tf = fwName(t.firmware, tgt.key);
      const f = (p.by_firmware[`${sf}|${tf}`] = p.by_firmware[`${sf}|${tf}`] || { source: sf, target: tf, ...emptyLayers(), homes: 0, _homes: new Set(), _installs: new Set() });
      addLayers(f, e);
      if (e.home) f._homes.add(e.home);
      if (e.installation || e.home) f._installs.add(e.installation || e.home);
      if (e.maker_tested) p.maker_tested += 1;
      addSetup(p.setup.source, e, e.source);
      addSetup(p.setup.target, e, t);
      if (e.source.endpoint != null && t.endpoint != null) {
        const ek = `${e.source.endpoint}|${t.endpoint}`;
        p.endpoints[ek] = (p.endpoints[ek] || 0) + 1;
      }
      if (e.system) p.systems[e.system] = (p.systems[e.system] || 0) + 1;
      if (e.at && (!p.last_reported || e.at > p.last_reported)) p.last_reported = e.at;
    }
  }
  const list = [...by.values()].map((p) => {
    for (const end of [p.setup.source, p.setup.target]) {
      for (const q of Object.values(end.by_quirk)) finishCounted(q);
      for (const st of Object.values(end.by_setting)) for (const v of Object.values(st.values)) finishCounted(v);
    }
    for (const f of Object.values(p.by_firmware)) {
      f.home_tags = tagsOf(f._installs);
      delete f._installs;
      finishCounted(f);
    }
    // Every installation's tag, so a home that changed ID still recognises
    // its own results; homes counts each home once (UAT 32).
    p.home_tags = tagsOf(p._installs);
    p.homes = p._homes.size;
    // The most separate working bindings of this pair from one installation:
    // several devices of the same models, in one home.
    p.separate_working = Math.max(0, ...[...p._shares.values()].map((x) => x.size));
    p.clusters = [...p._cl].sort();
    delete p._homes;
    delete p._installs;
    delete p._shares;
    delete p._cl;
    return p;
  });
  const strength = (p) => p.works.yes * 3 + p.works.some + p.accepted - p.works.no * 2 - p.refused * 2 + Math.min(p.seen.followed, 500) / 50;
  list.sort((a, b) => strength(b) - strength(a) || b.reports - a.reports || a.source.key.localeCompare(b.source.key) || a.target.key.localeCompare(b.target.key));
  const technical = [...tech.values()]
    .map((p) => {
      p.homes = p._homes.size;
      p.clusters = [...p._cl].sort();
      delete p._homes;
      delete p._cl;
      return p;
    })
    .sort((a, b) => a.source.key.localeCompare(b.source.key) || a.target.key.localeCompare(b.target.key));
  return { pairs: list, technical_pairs: technical };
}

module.exports = {
  homeTag, validate, sameHomes, bindingSig, eventsFromReport, eventFromBehaviourReport, latestPerReport, summarise, pairs, slugify, setAliases, canonicalKey };
