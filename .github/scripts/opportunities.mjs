// Community testing opportunities and maker-statement verification (UAT 26).
//
// Writes data/opportunities.json from the evidence already in the database:
//  - statements: each public maker statement, split into separately checkable
//    promises (switching, Toggle, level control...), each with its own status
//    worked out from scans, binding tests and owner answers on firmware newer
//    than when it was said;
//  - opportunities: specific questions where owners could help, with what we
//    already know, who can help, what to test, and progress counted from
//    qualifying evidence (homes, not raw reports);
//  - completed: opportunities whose objective was met, kept with an outcome
//    summary so the result stays discoverable.
// Also writes data/feeds/<brand>.xml, an Atom feed per brand.
//
// Nothing is curated by hand here. Manufacturer-requested tests come from
// data/test-requests.json, which only holds requests reviewed in a public
// GitHub issue. Pure functions are exported for tests; run as a script to
// write the files.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const fwNames = require("./firmware-names.cjs");

export const PROVEN_HOMES = 2;
export const OPP_VERSION = 1;

// Zigbee2MQTT names some products by the chip or platform they're built on
// ("Silabs" for the SONOFF Dongle-M, "Tuya" for generic modules). Those
// aren't the company selling the product, so they never regroup a device.
export const PLATFORM_BRANDS = new Set(["silabs", "tuya", "ewelink", "texas instruments", "custom devices (diy)", "diy", "zigbee alliance"]);
const TUYA = /^_T[A-Z0-9]+_/i;
export const TUYA_LABEL = "Generic Tuya";

/**
 * The brand a device is sold under, for grouping: Zigbee2MQTT's vendor where
 * it names a real brand, otherwise what the device reports (Tuya codes as
 * "Generic Tuya"). Returns { brand, reported, from: "z2m" | "reported" }.
 */
export function brandOf(key, reported, brands = {}) {
  const b = brands[key];
  const rep = TUYA.test(String(reported || "")) ? TUYA_LABEL : reported || "Unknown";
  if (b && !PLATFORM_BRANDS.has(b.toLowerCase())) return { brand: b, reported: reported || "", from: "z2m" };
  return { brand: rep, reported: reported || "", from: "reported" };
}

export const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/**
 * Firmware ordering. A version is read as numbers: a file version
 * (0x00001101) through the maker's numbering where known (1.1.1), or a
 * dotted version as written. Returns -1/0/1, or null when the two can't be
 * ordered reliably (different styles, text versions).
 */
export function fwParts(maker, v, rules) {
  if (v == null || v === "") return null;
  let s = String(v).trim();
  if (/^0x[0-9a-f]+$/i.test(s)) {
    const n = parseInt(s, 16);
    const named = rules ? fwNames.formatName(maker, n) : null;
    if (named) s = named;
    else return { style: "int", parts: [n] };
  }
  if (/^\d+(\.\d+)+$/.test(s)) return { style: "dotted", parts: s.split(".").map(Number) };
  if (/^\d+$/.test(s)) return { style: "int", parts: [Number(s)] };
  return null;
}
export function compareFw(maker, a, b, rules) {
  const x = fwParts(maker, a, rules);
  const y = fwParts(maker, b, rules);
  if (!x || !y || x.style !== y.style) return null;
  for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
    const d = (x.parts[i] || 0) - (y.parts[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}
/** A firmware's display name (maker's numbering where known). */
export function fwName(maker, v, rules) {
  if (/^0x[0-9a-f]+$/i.test(String(v || "")) && rules) return fwNames.formatName(maker, parseInt(v, 16)) || v;
  return v;
}

/**
 * Candidate firmware for a statement: versions of the affected device seen
 * in scans, binding tests or owner answers that are newer than every version
 * the statement was made on (or equal to an announced target). Versions that
 * can't be ordered are returned separately as "unordered": seen, but not
 * known to be newer.
 */
export function candidateFirmware(st, seen, rules) {
  const maker = st.maker;
  const then = (st.firmware_then || []).map((f) => fwName(maker, f, rules));
  const target = st.firmware_target ? fwName(maker, st.firmware_target, rules) : null;
  const newer = new Set();
  const unordered = new Set();
  for (const raw of seen) {
    const f = fwName(maker, raw, rules);
    if (then.includes(f)) continue;
    if (target && compareFw(maker, f, target, rules) !== null) {
      if (compareFw(maker, f, target, rules) >= 0) newer.add(f);
      continue;
    }
    const cmp = then.map((t) => compareFw(maker, f, t, rules));
    if (cmp.length && cmp.every((c) => c === 1)) newer.add(f);
    else if (cmp.some((c) => c === null)) unordered.add(f);
    // older than (or equal to) what it was said on: not a candidate
  }
  return { newer: [...newer].sort(), unordered: [...unordered].sort() };
}

/** All firmware versions seen for a device key across the data. */
export function firmwareSeen(key, { index = [], behaviour = {}, answers = {}, pairs = [] }) {
  const out = new Set();
  for (const e of index) if (`${e.manufacturer_slug}/${e.model_slug}` === key && e.firmware) out.add(e.firmware);
  const b = behaviour[key] || {};
  for (const part of ["binding", "controlled_by"]) for (const m of Object.values(b[part] || {})) Object.keys((m && m.by_firmware) || {}).forEach((f) => out.add(f));
  for (const part of ["direct_binding", "group_binding"]) Object.keys((b[part] || {}).by_firmware || {}).forEach((f) => out.add(f));
  Object.keys((answers[key] || {}).by_firmware || {}).forEach((f) => out.add(f));
  for (const p of pairs) {
    for (const v of Object.values(p.by_firmware || {})) {
      if (p.source.key === key && v.source) out.add(v.source);
      if (p.target.key === key && v.target) out.add(v.target);
    }
  }
  out.delete("unknown");
  out.delete("");
  return out;
}

/**
 * Evidence for one promise on the candidate firmware. A promise names what
 * confirms it, and only that: a switching test never confirms Toggle or
 * level control.
 *   { answer: "press_sends", value: "toggle" }   owner answers (reports)
 *   { binding: "direct"|"group"|"any", cluster: "0x0006" }   binding tests
 *   { cluster_observed: "0x0007" }               a scan shows the cluster
 * Returns { positive, negative, homes, reports, origin, refs }.
 */
export function promiseEvidence(promise, keys, candidates, data, maker, rules) {
  const c = promise.confirmed_by || {};
  const isCand = (fw) => candidates.has(fwName(maker, fw, rules));
  const ev = { positive: 0, negative: 0, homes: 0, reports: 0, origin: null, firmware: new Set(), home_tags: new Set() };
  for (const key of keys) {
    if (c.answer) {
      for (const [fw, f] of Object.entries((data.answers[key] || {}).by_firmware || {})) {
        if (!isCand(fw)) continue;
        for (const u of Object.values(f.by_use || {})) {
          const a = (u.answers || {})[c.answer] || {};
          for (const [val, n] of Object.entries(a)) {
            if (val === c.value) ev.positive += n;
            else if (!/^(not_sure|unknown|dont_know)$/.test(val)) ev.negative += n;
            ev.reports += n;
          }
          if (Object.keys(a).length) ev.firmware.add(fwName(maker, fw, rules));
        }
      }
      ev.origin = "owner_report";
    }
    if (c.binding) {
      const modes = c.binding === "any" ? ["direct", "group"] : [c.binding];
      // Pair results carry clusters and firmware for both ends.
      for (const p of data.pairs) {
        if (p.source.key !== key || !modes.includes(p.mode)) continue;
        if (c.cluster && !(p.clusters || []).includes(c.cluster)) continue;
        for (const v of Object.values(p.by_firmware || {})) {
          if (!isCand(v.source)) continue;
          const w = v.works || {};
          ev.positive += w.yes || 0;
          ev.negative += (w.no || 0) + (w.some || 0);
          ev.reports += (w.yes || 0) + (w.no || 0) + (w.some || 0);
          if ((w.yes || 0) + (w.no || 0) + (w.some || 0)) ev.firmware.add(fwName(maker, v.source, rules));
          // Homes for this cluster on this firmware. Homes can't be added
          // up across pairs (one home can test several), so this is the
          // most any one pair has: "at least".
          if (w.yes) ev.homes = Math.max(ev.homes, v.homes || 0);
          (v.home_tags || []).forEach((t) => ev.home_tags.add(t));
        }
      }
      ev.origin = "community_tested";
    }
    if (c.cluster_observed) {
      for (const e of data.index) {
        if (`${e.manufacturer_slug}/${e.model_slug}` !== key || !isCand(e.firmware)) continue;
        const has = [...(e.in_clusters || []), ...(e.out_clusters || [])].some((x) => String(x).toLowerCase() === c.cluster_observed.toLowerCase());
        ev.reports += 1;
        if (has) {
          ev.positive += 1;
          ev.firmware.add(fwName(maker, e.firmware, rules));
        }
        ev.homes = Math.max(ev.homes, e.homes || 0);
      }
      ev.origin = "device_observed";
    }
  }
  ev.firmware = [...ev.firmware].sort();
  ev.home_tags = [...ev.home_tags].sort();
  return ev;
}

export const PROMISE_STATUS = {
  recorded: "Manufacturer statement recorded",
  awaiting: "Awaiting firmware",
  candidate: "New firmware seen: verification pending",
  unordered: "Unrecognised firmware seen: can't tell if it's newer",
  confirmed_one: "Confirmed by one owner",
  confirmed_many: "Independently confirmed",
  mixed: "Mixed results",
};

/** One statement, with each promise's status. */
export function statementStatus(st, data, rules) {
  const seen = new Set();
  for (const k of st.devices || []) firmwareSeen(k, data).forEach((f) => seen.add(f));
  const cand = candidateFirmware(st, seen, rules);
  const candidates = new Set(cand.newer);
  const promises = (st.promises || []).map((p) => {
    let status;
    let ev = null;
    if (!cand.newer.length) status = cand.unordered.length ? "unordered" : "awaiting";
    else {
      ev = promiseEvidence(p, st.devices || [], candidates, data, st.maker, rules);
      if (ev.positive && ev.negative) status = "mixed";
      else if (ev.positive) status = ev.homes >= PROVEN_HOMES ? "confirmed_many" : "confirmed_one";
      else if (ev.negative) status = "mixed";
      else status = "candidate";
    }
    return { ...p, status, status_text: PROMISE_STATUS[status], evidence: ev };
  });
  const order = ["mixed", "candidate", "unordered", "awaiting", "confirmed_one", "confirmed_many"];
  const overall = promises.length ? promises.map((p) => p.status).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0] : "recorded";
  return { ...st, candidate_firmware: cand.newer, unordered_firmware: cand.unordered, promises, status: overall, status_text: PROMISE_STATUS[overall] };
}

// ---- Opportunities ----

const DEV = (d) => ({ key: d.key, manufacturer: d.manufacturer, model: d.model });
const works = (p) => p.works || { yes: 0, some: 0, no: 0, not_sure: 0 };

export const CATEGORY = {
  confirm: "Independently confirm a working combination",
  untried: "Verify an untested binding",
  mixed: "Investigate conflicting results",
  verify: "Verify a manufacturer improvement",
  firmware: "Help investigate firmware behaviour",
  evidence: "Contribute missing technical evidence",
  request: "Testing request",
};

export const STATUS = {
  gap: "Evidence gap identified",
  requested: "Assistance requested",
  awaiting_firmware: "Awaiting relevant firmware",
  ready: "Ready for testing",
  initial: "Initial evidence received",
  more_needed: "Additional independent confirmation required",
  mixed: "Mixed results",
  met: "Objective met",
  investigate: "Further investigation required",
  superseded: "No longer applicable",
};

const modeText = (m) => (m === "group" ? "group binding" : "direct binding");

/**
 * Results that differ only by firmware (2026.12.30). When every firmware of
 * one side has only working results or only failing ones, and every failing
 * firmware is older than every working one, a firmware update changed it:
 * that's a finding, not conflicting results to investigate. Returns
 * { side, from, failedOn } (display names), or null. Firmware that can't be
 * put in order never counts as explained.
 */
export function firmwareChange(p, rules = null) {
  const bf = Object.values(p.by_firmware || {});
  if (!bf.length) return null;
  for (const side of ["source", "target"]) {
    const maker = (p[side] && p[side].manufacturer) || "";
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
    const before = bad.every((b) => good.every((g) => compareFw(maker, b, g, rules) === -1));
    if (!before) continue;
    const sorted = (xs) => [...xs].sort((a, b) => compareFw(maker, a, b, rules) || 0);
    return { side, from: fwName(maker, sorted(good)[0], rules), failedOn: sorted(bad).map((v) => fwName(maker, v, rules)) };
  }
  return null;
}

/** Opportunities from binding pairs. */
export function pairOpportunities(pairs, nameOf = (d) => d.model, rules = null) {
  const out = [];
  for (const p of pairs) {
    const w = works(p);
    const tried = w.yes + w.some + w.no;
    const id = `pair-${p.mode}-${slug(p.source.key)}--${slug(p.target.key)}`;
    const src = nameOf(p.source);
    const tgt = nameOf(p.target);
    const base = {
      id,
      source: DEV(p.source),
      target: DEV(p.target),
      devices: [p.source.key, p.target.key],
      mode: p.mode,
      clusters: p.clusters || [],
      origin: "automatic",
      evidence: { reports: p.reports || 0, homes: p.homes || 0, home_tags: p.home_tags || [], accepted: p.accepted || 0, refused: p.refused || 0, works: w, seen: p.seen || null, last_reported: p.last_reported || null },
      needs: { devices: [p.source.key, p.target.key], mode: p.mode, clusters: p.clusters || [] },
      links: { pair: `pair.html?source=${encodeURIComponent(p.source.key)}&target=${encodeURIComponent(p.target.key)}` },
    };
    const change = w.yes && (w.no || w.some) ? firmwareChange(p, rules) : null;
    if (change) {
      // Fixed (or broken) by a firmware update: ask for a second home on the
      // working firmware, not for an explanation of "conflicting" results.
      const dev = change.side === "source" ? src : tgt;
      if ((p.homes || 0) < PROVEN_HOMES) {
        out.push({
          ...base,
          category: "confirm",
          priority: 60 + Math.min(20, p.reports || 0),
          question: `Does ${src} → ${tgt} (${modeText(p.mode)}) work in another home on ${dev} firmware ${change.from} or newer?`,
          why: `It didn't work on ${dev} firmware ${change.failedOn.join(", ")} and works on ${change.from}: a firmware update changed it. A second home on the new firmware turns that into Proven.`,
          known: `Works on ${dev} ${change.from}; didn't on ${change.failedOn.join(", ")}${p.homes ? `, from ${p.homes} home${p.homes === 1 ? "" : "s"}` : ""}.`,
          test: `Update ${dev} to ${change.from} or newer, bind ${src} to ${tgt} with ${modeText(p.mode)}, press it a few times, and share the result. A result that doesn't work is just as useful.`,
          objective: { homes: PROVEN_HOMES, kind: "confirm" },
          firmware_change: change,
          status: "more_needed",
        });
      }
    } else if (w.yes && (w.no || w.some)) {
      out.push({
        ...base,
        category: "mixed",
        priority: 80 + Math.min(10, tried),
        question: `Why does ${src} → ${tgt} (${modeText(p.mode)}) work in some tests and not others?`,
        why: "Conflicting results usually point to a firmware or setup difference. Pinning it down tells buyers what to check, and tells the maker what to fix.",
        known: `${w.yes} worked, ${w.no} didn't, ${w.some} partly${p.homes ? `, from ${p.homes} home${p.homes === 1 ? "" : "s"}` : ""}.`,
        test: `Bind ${src} to ${tgt} with ${modeText(p.mode)}, press a few times, including after switching ${tgt} another way, and share whether each press arrived. Note your firmware for both.`,
        objective: { homes: PROVEN_HOMES, kind: "explain" },
        status: "mixed",
      });
    } else if (w.yes && (p.homes || 0) < PROVEN_HOMES) {
      out.push({
        ...base,
        category: "confirm",
        priority: 50 + Math.min(20, p.reports || 0),
        question: `Does ${src} → ${tgt} (${modeText(p.mode)}) work in another home?`,
        why: "A result from one home might depend on that home's setup. A second home turns \"works in 1 home\" into Proven, which is what buyers rely on.",
        known: `Worked ${w.yes} time${w.yes === 1 ? "" : "s"}, all in ${p.homes === 1 ? "one home" : "one setup (older reports have no home ID)"}.`,
        test: `Bind ${src} to ${tgt} with ${modeText(p.mode)}, press it a few times, and share the result. A result that doesn't work is just as useful.`,
        objective: { homes: PROVEN_HOMES, kind: "confirm" },
        status: "more_needed",
      });
    } else if (!w.yes && w.some) {
      out.push({
        ...base,
        category: "mixed",
        priority: 75,
        question: `Why does ${src} → ${tgt} (${modeText(p.mode)}) only partly work?`,
        why: "Partly working usually means some presses or functions get through and others don't. Knowing which, and on what firmware, tells buyers what to expect.",
        known: `Partly worked ${w.some} time${w.some === 1 ? "" : "s"}${w.no ? `, didn't work ${w.no}` : ""}${p.homes ? `, in ${p.homes} home${p.homes === 1 ? "" : "s"}` : ""}.`,
        test: `Bind ${src} to ${tgt} with ${modeText(p.mode)}, try each button or function, and share which work. Note your firmware for both.`,
        objective: { homes: PROVEN_HOMES, kind: "explain" },
        status: "mixed",
      });
    } else if (!w.yes && w.no && (p.homes || 0) < PROVEN_HOMES) {
      out.push({
        ...base,
        category: "confirm",
        category_text: "Independently confirm a failure",
        priority: 55,
        question: `Does ${src} → ${tgt} (${modeText(p.mode)}) fail in another home too?`,
        why: "A failure in one home might be that home's setup. A second result shows whether buyers should avoid this combination.",
        known: `Didn't work ${w.no} time${w.no === 1 ? "" : "s"}${p.homes ? `, in ${p.homes} home${p.homes === 1 ? "" : "s"}` : ""}.`,
        test: `Bind ${src} to ${tgt} with ${modeText(p.mode)}, press it, and share whether it worked. Either answer helps.`,
        objective: { homes: PROVEN_HOMES, kind: "confirm" },
        status: "more_needed",
      });
    } else if (!tried && (p.accepted || 0) > 0) {
      out.push({
        ...base,
        category: "untried",
        priority: 40,
        question: `Do presses from ${src} actually reach ${tgt} (${modeText(p.mode)})?`,
        why: "A device can accept a binding and then ignore it. Only a press shows whether it really works.",
        known: `The binding was accepted ${p.accepted} time${p.accepted === 1 ? "" : "s"}, but nobody has said yet whether presses arrive.`,
        test: `Bind ${src} to ${tgt} with ${modeText(p.mode)}, press it, and say whether ${tgt} responded.`,
        objective: { homes: 1, kind: "try" },
        status: "gap",
      });
    }
  }
  return out;
}

/** Firmware owners have that binding hasn't been tested on, for controllers tested on other firmware. */
export function firmwareOpportunities({ index = [], behaviour = {} }, rules, nameOf = (d) => d.model) {
  const out = [];
  const byKey = new Map();
  for (const e of index) {
    const key = `${e.manufacturer_slug}/${e.model_slug}`;
    if (!e.firmware) continue;
    if (!byKey.has(key)) byKey.set(key, { key, manufacturer: e.manufacturer, model: e.model, fw: new Set() });
    byKey.get(key).fw.add(fwName(e.manufacturer, e.firmware, rules));
  }
  for (const d of byKey.values()) {
    const b = (behaviour[d.key] || {}).binding || {};
    const tested = new Set();
    for (const m of Object.values(b)) Object.keys((m && m.by_firmware) || {}).forEach((f) => tested.add(fwName(d.manufacturer, f, rules)));
    if (!tested.size) continue;
    // A tested version known only by its number (0x01000011) that the
    // maker's numbering can't name may be the same as a named one (1.0.11):
    // can't tell, so don't call any named version untested.
    const unnamed = [...tested].some((f) => /^0x[0-9a-f]+$/i.test(f));
    if (unnamed && [...d.fw].some((f) => !/^0x[0-9a-f]+$/i.test(f))) continue;
    const untested = [...d.fw].filter((f) => !tested.has(f));
    if (!untested.length) continue;
    // Newer than anything tested first: a change there matters most.
    const newest = untested.sort((a, b) => (compareFw(d.manufacturer, b, a, rules) || 0))[0];
    const isNewer = [...tested].every((t) => compareFw(d.manufacturer, newest, t, rules) === 1);
    out.push({
      id: `firmware-${slug(d.key)}-${slug(newest)}`,
      category: "firmware",
      priority: isNewer ? 45 : 25,
      source: DEV(d),
      devices: [d.key],
      origin: "automatic",
      question: `Does binding from ${nameOf(d)} still work on firmware ${newest}?`,
      why: isNewer ? "Owners are on newer firmware than any binding test covers. A change in firmware can quietly change binding behaviour." : "This firmware is in use but its binding behaviour hasn't been tested.",
      known: `Binding tested on ${[...tested].sort().join(", ")}; owners also have ${untested.join(", ")}.`,
      test: `If your ${nameOf(d)} is on ${newest}, bind it to a light or group, press it, and share the result.`,
      needs: { devices: [d.key], firmware: newest },
      evidence: { tested: [...tested].sort(), untested },
      objective: { homes: 1, kind: "try" },
      status: "gap",
      links: {},
    });
  }
  return out;
}

// Technical bindings (Identify and similar, UAT 29) never produce requests.
// A follow-up asking whether a device's control output works is only worth
// suggesting when the target is the kind of device that output is for, which
// cluster declarations alone can't tell (VINDSTYRKA's Fan Control is for
// IKEA's own purifier, not a ceiling fan or thermostat), so none are made.

/** One opportunity per statement promise. */
export function statementOpportunities(statements, nameOf = (k) => k) {
  const out = [];
  for (const st of statements) {
    for (const p of st.promises || []) {
      if (p.status === "confirmed_many") continue;
      const fwText = st.candidate_firmware.length ? st.candidate_firmware.join(", ") : null;
      const status = { awaiting: "awaiting_firmware", unordered: "awaiting_firmware", candidate: "ready", confirmed_one: "more_needed", mixed: "mixed" }[p.status] || "requested";
      out.push({
        id: `verify-${st.id}-${p.id}`,
        category: "verify",
        // Waiting for firmware: nothing to test yet, so it sorts below
        // anything owners can act on today.
        priority: p.status === "candidate" ? 100 : p.status === "mixed" ? 95 : p.status === "confirmed_one" ? 90 : 20,
        devices: st.devices,
        source: { key: st.devices[0], manufacturer: st.maker, model: nameOf(st.devices[0]) },
        origin: "manufacturer_statement",
        statement: st.id,
        promise: p.id,
        question: `${nameOf(st.devices[0])}: ${p.verify || p.label}`,
        why: `${st.maker} has said this will change. Owners checking it on the new firmware is how buyers will know it actually did.`,
        known: `Finding: ${st.finding} ${st.maker} said: ${st.said}${fwText ? ` Newer firmware seen: ${fwText}.` : " No newer firmware seen yet."}`,
        test: p.test || p.verify,
        needs: { devices: st.devices, firmware_after: st.firmware_then, firmware: st.candidate_firmware[0] || null, mode: p.confirmed_by && p.confirmed_by.binding ? p.confirmed_by.binding : null, clusters: p.confirmed_by && p.confirmed_by.cluster ? [p.confirmed_by.cluster] : [] },
        evidence: p.evidence,
        objective: { homes: PROVEN_HOMES, kind: "verify" },
        status,
        links: { statement: st.url },
      });
    }
  }
  return out;
}

/** Manufacturer or community requests reviewed in a public issue (data/test-requests.json). */
export function requestOpportunities(requests = []) {
  return requests
    .filter((r) => r && r.id && r.question && r.status !== "withdrawn")
    .map((r) => ({
      id: `request-${slug(r.id)}`,
      category: "request",
      priority: 85,
      devices: r.devices || [],
      source: r.source || null,
      target: r.target || null,
      origin: r.origin || "manufacturer_request",
      question: r.question,
      why: r.why || "",
      known: r.known || "",
      test: r.test || "",
      needs: r.needs || { devices: r.devices || [] },
      evidence: null,
      objective: r.objective || { homes: PROVEN_HOMES, kind: "verify" },
      status: "requested",
      requested_by: r.requested_by || null,
      links: { issue: r.issue_url || null, discussion: r.discussion_url || null },
    }));
}

/**
 * Carry finished opportunities forward: an opportunity seen last time that
 * is no longer open because its objective was met (a pair that became
 * Proven) is kept, with an outcome, in `completed`.
 */
export function carryCompleted(previous, openIds, pairs, now, { behaviour = {}, statements = [] } = {}) {
  const kept = [...((previous && previous.completed) || [])];
  const done = new Set(kept.map((o) => o.id));
  const pairBy = new Map(pairs.map((p) => [`pair-${p.mode}-${slug(p.source.key)}--${slug(p.target.key)}`, p]));
  for (const o of (previous && previous.opportunities) || []) {
    if (openIds.has(o.id) || done.has(o.id)) continue;
    const p = pairBy.get(o.id);
    let outcome = null;
    if (o.category === "confirm" && p && (p.homes || 0) >= PROVEN_HOMES && works(p).yes && !works(p).no) outcome = `Confirmed in ${p.homes} homes: ${o.source.model} → ${o.target.model} works with ${modeText(o.mode)}.`;
    else if (o.category === "confirm" && p && (p.homes || 0) >= PROVEN_HOMES && works(p).no && !works(p).yes && !works(p).some) outcome = `Confirmed in ${p.homes} homes: ${o.source.model} → ${o.target.model} doesn't work with ${modeText(o.mode)}.`;
    else if (o.category === "untried" && p && works(p).yes + works(p).no + works(p).some) outcome = works(p).yes ? `Presses arrive: it works (${works(p).yes} of ${works(p).yes + works(p).no + works(p).some} tests).` : `Accepted, but presses don't arrive (${works(p).no + works(p).some} tests).`;
    else if (o.category === "verify") {
      // Only when owners actually confirmed that promise in 2+ homes.
      const st = statements.find((x) => x.id === o.statement);
      const pr = st && (st.promises || []).find((x) => x.id === o.promise);
      if (pr && pr.status === "confirmed_many") outcome = "Independently confirmed on the new firmware.";
    } else if (o.category === "firmware") {
      // Only when a binding test on that exact firmware now exists; a request
      // that went away for another reason gets no outcome.
      const key = o.source && o.source.key;
      const fw = o.needs && o.needs.firmware;
      const b = (behaviour[key] || {}).binding || {};
      if (fw && Object.values(b).some((m) => m && m.by_firmware && m.by_firmware[fw])) outcome = "Binding has now been tested on this firmware.";
    }
    if (!outcome) continue; // gone for another reason (data changed): don't invent an outcome
    kept.push({ ...o, status: "met", status_text: STATUS.met, outcome, completed_at: now });
  }
  return kept;
}

/** Progress, from qualifying evidence only (homes, then reports). */
export function progressOf(o) {
  const e = o.evidence || {};
  const target = (o.objective && o.objective.homes) || PROVEN_HOMES;
  const homes = e.homes || 0;
  const w = e.works || {};
  // Binding results say which way they went; promise evidence only says
  // for or against.
  if (e.positive == null && e.works) return { homes, target, reports: e.reports || 0, positive: w.yes || 0, failed: w.no || 0, partial: w.some || 0 };
  return { homes, target, reports: e.reports || 0, positive: e.positive || 0, failed: e.negative || 0, partial: 0 };
}

export function buildAll(data, rules, { previous = null, now = new Date().toISOString(), names = {} } = {}) {
  const brands = (data.names && data.names.brands) || {};
  const label = new Map();
  for (const e of data.index) label.set(`${e.manufacturer_slug}/${e.model_slug}`, { manufacturer: e.manufacturer, model: e.model });
  for (const p of data.pairs) for (const d of [p.source, p.target]) if (!label.has(d.key)) label.set(d.key, d);
  const nameOf = (d) => (typeof d === "string" ? (label.get(d) || {}).model || d : d.model);
  const brandKey = (key) => brandOf(key, (label.get(key) || {}).manufacturer, brands).brand;

  const statements = ((data.statements && data.statements.statements) || []).map((st) => statementStatus(st, data, rules));
  const opps = [
    ...statementOpportunities(statements, nameOf),
    ...requestOpportunities((data.requests && data.requests.requests) || []),
    ...pairOpportunities(data.pairs, nameOf, rules),
    ...firmwareOpportunities(data, rules, nameOf),
  ].map((o) => ({
    ...o,
    category_text: o.category_text || CATEGORY[o.category],
    status_text: STATUS[o.status],
    brands: [...new Set((o.devices || []).map(brandKey))],
    progress: progressOf(o),
    first_seen: ((previous && previous.opportunities) || []).find((p) => p.id === o.id)?.first_seen || now,
  }));
  // One record per id (a pair can't be both mixed and confirm, but be safe).
  const seen = new Set();
  const opportunities = opps.filter((o) => (seen.has(o.id) ? false : seen.add(o.id))).sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  const completed = carryCompleted(previous, new Set(opportunities.map((o) => o.id)), data.pairs, now, { behaviour: data.behaviour, statements }).map((o) => ({ ...o, brands: o.brands || [...new Set((o.devices || []).map(brandKey))] }));
  return {
    version: OPP_VERSION,
    generated_at: now,
    about: "Generated from the database's evidence. Progress counts homes and qualifying results, never views or replies. A statement is never treated as a fix until owners confirm it.",
    statements: statements.map((st) => ({ ...st, brand: brandKey(st.devices[0]) })),
    opportunities,
    completed,
  };
}

// ---- Atom feed per brand ----
const xml = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function feedFor(brand, doc, site = "https://zigbee.solgaard.uk") {
  const items = [];
  for (const st of doc.statements.filter((s) => s.brand === brand)) {
    for (const u of st.updates || []) items.push({ id: `${st.id}-${u.date}`, at: u.date, title: `${brand} update: ${st.devices.join(", ")}`, text: u.text, url: `${site}/manufacturers.html?m=${encodeURIComponent(brand)}#improving` });
    for (const p of st.promises || []) if (/^confirmed|mixed|candidate/.test(p.status)) items.push({ id: `${st.id}-${p.id}-${p.status}`, at: doc.generated_at, title: `${p.label}: ${p.status_text}`, text: st.finding, url: `${site}/manufacturers.html?m=${encodeURIComponent(brand)}#improving` });
  }
  for (const o of doc.opportunities.filter((x) => x.brands.includes(brand)).slice(0, 30)) items.push({ id: o.id, at: o.first_seen, title: `Help wanted: ${o.question}`, text: o.why, url: `${site}/opportunity.html?id=${encodeURIComponent(o.id)}` });
  for (const o of doc.completed.filter((x) => x.brands.includes(brand))) items.push({ id: `${o.id}-done`, at: o.completed_at, title: `Answered: ${o.question}`, text: o.outcome, url: `${site}/opportunity.html?id=${encodeURIComponent(o.id)}` });
  items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const updated = items[0] ? items[0].at : doc.generated_at;
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${xml(brand)}: Zigbee Capabilities Database</title>
  <id>${xml(site)}/feeds/${xml(slug(brand))}</id>
  <link href="${xml(site)}/manufacturers.html?m=${xml(encodeURIComponent(brand))}"/>
  <updated>${xml(new Date(updated).toISOString())}</updated>
${items
  .slice(0, 50)
  .map(
    (i) => `  <entry>
    <title>${xml(i.title)}</title>
    <id>${xml(site)}/#${xml(i.id)}</id>
    <link href="${xml(i.url)}"/>
    <updated>${xml(new Date(i.at).toISOString())}</updated>
    <summary>${xml(i.text)}</summary>
  </entry>`
  )
  .join("\n")}
</feed>
`;
}

// ---- Script ----
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const dir = process.argv[2] || "data";
  const read = (f, d = null) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    } catch (e) {
      return d;
    }
  };
  const formats = read("firmware-formats.json", {});
  const rules = Object.keys(formats).length ? formats : null;
  if (rules) fwNames.useFormats(rules);
  const data = {
    index: read("index.json", []),
    behaviour: read("behaviour.json", {}),
    answers: read("answers.json", {}),
    pairs: (read("pairs.json", {}) || {}).pairs || [],
    statements: read("maker-statements.json", { statements: [] }),
    requests: read("test-requests.json", { requests: [] }),
    names: read("device-names.json", {}),
  };
  const previous = read("opportunities.json", null);
  const doc = buildAll(data, rules, { previous });
  // Don't churn the file when only the timestamp would change.
  const strip = (d) => JSON.stringify({ ...d, generated_at: null, opportunities: d.opportunities.map((o) => ({ ...o, first_seen: null })) });
  if (previous && strip(previous) === strip(doc)) {
    console.log("Opportunities unchanged.");
  } else {
    fs.writeFileSync(path.join(dir, "opportunities.json"), JSON.stringify(doc, null, 1) + "\n");
    const feeds = path.join(dir, "feeds");
    fs.mkdirSync(feeds, { recursive: true });
    const brandsWith = new Set([...doc.statements.map((s) => s.brand), ...doc.opportunities.flatMap((o) => o.brands), ...doc.completed.flatMap((o) => o.brands)]);
    for (const b of brandsWith) fs.writeFileSync(path.join(feeds, `${slug(b)}.xml`), feedFor(b, doc));
    console.log(`${doc.statements.length} statements, ${doc.opportunities.length} open opportunities, ${doc.completed.length} completed, ${brandsWith.size} feeds.`);
  }
}
