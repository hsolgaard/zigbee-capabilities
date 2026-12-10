// What a device can do, as rows of "the device says" next to "tested in
// homes". Shared by the device page, the explorer and the manufacturer page,
// so every view says the same thing.
import { capabilityOutcomePhrase } from "./capexplorer-constants.js?v=2026.12.10b";
import { powerSourceEvidence } from "./capexplorer.js?v=2026.12.10b";
import { RESULT_LABEL } from "./issues-data.js?v=2026.12.10b";
import { escapeHtml as esc } from "./evidence.js?v=2026.12.10b";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const SCAN_HOW = "Recorded in community scans of the device.";

// Answer ids that read as good, worth knowing, or bad. Anything else is neutral.
const GOOD = new Set(["yes", "always", "works", "worked", "first_time", "by_itself", "never_dropped", "any", "accurate", "instant", "good", "toggle", "last_state", "with_neutral", "no_neutral_fine", "system_setting", "setting", "button_sequence", "better", "no_change", "gt_1y", "m6_12"]);
const WARN = new Set(["group_only", "on_and_off", "drops_occasionally", "sometimes_missed", "misses_some", "delayed", "several_tries", "after_press", "some_brands", "coordinator_only", "depends_on_mode", "mode_setting", "drifts", "drops_suddenly", "always_on", "always_off", "m1_6", "children_drop", "no_neutral_problems", "on_only"]);
const BAD = new Set(["no", "lost_them", "drops_often", "often_missed", "failed", "needs_repair", "never_worked", "stops_until_rebound", "ignores_setting", "stuck", "worse", "lt_1m", "not_reported"]);
// Per question, where the generic reading is wrong.
const OVERRIDE = { needed_setting: { no: "good" }, decoupled: { no: "none" }, input_detached: { no: "none" } };

const CHIP = {
  good: "chip-good",
  warn: "chip-warn",
  bad: "chip-bad",
  part: "chip-part",
  none: "chip-none",
};

export function chip(kind, text) {
  return `<span class="chip-ev ${CHIP[kind] || CHIP.none}">${esc(text)}</span>`;
}

export function polarity(qid, aid) {
  const o = OVERRIDE[qid] && OVERRIDE[qid][aid];
  if (o) return o;
  if (GOOD.has(aid)) return "good";
  if (WARN.has(aid)) return "warn";
  if (BAD.has(aid)) return "bad";
  return "none";
}

// ---- Gather ----

export function endpointsWith(entries, list, clusterId) {
  const eps = new Set();
  entries.forEach((e) => {
    if ((e[list] || []).includes(clusterId)) eps.add(Number(e.endpoint));
  });
  return [...eps].sort((a, b) => a - b);
}

function hasAttr(entries, clusterId, re) {
  return entries.some((e) => ((e.clusters || {})[clusterId] || {}).attributes_confirmed?.some((a) => re.test(a.name || "")));
}

/** Every owner answer for this device, summed across firmware and use. */
export function answerTotals(dev) {
  const out = {};
  if (!dev) return out;
  Object.values(dev.by_firmware || {}).forEach((fw) =>
    Object.values(fw.by_use || {}).forEach((u) =>
      Object.entries(u.answers || {}).forEach(([qid, counts]) => {
        out[qid] = out[qid] || {};
        Object.entries(counts).forEach(([aid, n]) => (out[qid][aid] = (out[qid][aid] || 0) + n));
      })
    )
  );
  return out;
}

export function answerLabel(Q, qid, aid) {
  const q = (Q && Q.questions || []).find((x) => x.id === qid);
  if (!q) return aid;
  if (aid === "other") return (q.other_label || "Something else").replace(/\s*\(tell us\)/i, "");
  return ((q.answers || []).find((a) => a.id === aid) || {}).label || aid;
}

/** Tested-in-homes result from owner answers to one question, or null. */
function fromAnswers(ctx, qid) {
  const counts = ctx.answers[qid];
  if (!counts) return null;
  const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const n = list.reduce((s, [, c]) => s + c, 0);
  const [top] = list;
  const kind = polarity(qid, top[0]);
  const breakdown = list.map(([aid, c]) => `${c} of ${n}: ${answerLabel(ctx.Q, qid, aid)}`).join(" · ");
  return {
    kind,
    chip: answerLabel(ctx.Q, qid, top[0]),
    text: plural(n, "owner report"),
    how: `Owners answered "${(ctx.Q.questions.find((x) => x.id === qid) || {}).text || qid}": ${breakdown}.`,
  };
}

// ---- Firmware a result was found on ----
// A result found only on firmware older than the newest one scanned says so
// in its chip ("Didn't work on 1.0.8"), and a bad one isn't shown as red:
// the current firmware hasn't been tried.

function verParts(v) {
  const m = String(v || "").match(/^v?(\d+(?:\.\d+)+)$/);
  return m ? m[1].split(".").map(Number) : null;
}
export function cmpVersion(a, b) {
  const x = verParts(a);
  const y = verParts(b);
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
/** The newest firmware among the scans, when versions can be compared. */
export function newestFirmware(entries) {
  const list = [...new Set((entries || []).map((e) => e.firmware).filter((f) => verParts(f)))];
  return list.sort((a, b) => cmpVersion(b, a))[0] || null;
}
/** Firmware names a result was found on, and whether all are older than the newest scanned. */
function firmwareOf(ctx, byFirmware) {
  const read = ctx.readFw || ((f) => f);
  const fws = [...new Set(Object.keys(byFirmware || {}).map(read))];
  const latest = ctx.latestFw;
  const olderOnly = !!latest && fws.length > 0 && fws.every((f) => cmpVersion(f, latest) === -1);
  return { fws, latest, olderOnly };
}
function onOlder(r, fw) {
  if (!fw.olderOnly) return r;
  return {
    ...r,
    kind: r.kind === "bad" || r.kind === "warn" ? "part" : r.kind,
    chip: `${r.chip} on ${fw.fws.join(", ")}`,
    text: `${r.text}. Not tried on ${fw.latest} yet`,
  };
}

/** Tested-in-homes result from binding tests, or null. */
function fromTests(ctx, key) {
  const full = ctx.behaviour && ctx.behaviour[key];
  // "older" (UAT 18): the older tests alone. Newer binding reports are added
  // to "counts" too, but they're shown from their own layers (fromLayers).
  const b = full && full.older ? { ...full, counts: full.older.counts, homes: full.older.homes } : full;
  if (!b || !b.counts) return null;
  const total = Object.values(b.counts).reduce((s, n) => s + n, 0);
  if (!total) return null;
  const works = b.counts.works || 0;
  const kind = works === total ? "good" : works ? "warn" : "bad";
  const top =
    works === total ? (b.homes >= 2 ? "Proven" : b.homes === 1 ? "Works in 1 home" : "Works") : works ? "Mixed results" : RESULT_LABEL[Object.keys(b.counts)[0]] || "Didn't work";
  const fw = firmwareOf(ctx, b.by_firmware);
  return onOlder(
    {
      kind,
      chip: top.charAt(0).toUpperCase() + top.slice(1),
      text: `${plural(total, "binding test")}${fw.fws.length ? `, firmware ${fw.fws.join(", ")}` : ""}`,
      how: `Binding tests: ${Object.entries(b.counts).map(([r, n]) => `${RESULT_LABEL[r] || r} ${n}`).join(", ")}.`,
    },
    fw
  );
}

/** Tested-in-homes result from binding results in layers (1.17.0), or null.
 *  part: "binding" (it controls) or "controlled_by"; mode: "direct" | "group". */
function fromLayers(ctx, part, mode) {
  const l = ctx.behaviour && ctx.behaviour[part] && ctx.behaviour[part][mode];
  if (!l) return null;
  const w = l.works || {};
  const tried = (w.yes || 0) + (w.some || 0) + (w.no || 0);
  const kind = !l.accepted && l.refused ? "bad" : tried ? (w.yes === tried && !l.refused ? "good" : w.yes || w.some ? "warn" : "bad") : "part";
  // UAT 18: one home could have answered wrongly, so a result from one home
  // says so, as on Works together; homes come first in the text, because
  // "21 binding reports" from one home is still one home.
  const nHomes = l.homes || 1;
  const chip =
    kind === "good"
      ? nHomes >= 2
        ? "Proven"
        : "Works in 1 home"
      : kind === "warn"
      ? "Mixed results"
      : kind === "bad"
      ? tried
        ? "Didn't work"
        : "Refused"
      : "Accepted, not tried";
  const fw = firmwareOf(ctx, l.by_firmware);
  const role = part === "binding" ? "With this device as the switch" : "With this device being switched by another";
  const perFw =
    fw.fws.length > 1
      ? ` By firmware: ${Object.entries(l.by_firmware)
          .map(([f, x]) => {
            const xw = x.works || {};
            return `${(ctx.readFw || ((v) => v))(f)}: works ${xw.yes || 0}, doesn't ${xw.no || 0}`;
          })
          .join("; ")}.`
      : "";
  return onOlder(
    {
      kind,
      chip,
      text: `${mode === "group" ? "Through a group: " : ""}${plural(nHomes, "home")} (${plural(l.reports || 0, "binding report")})${fw.fws.length ? `, firmware ${fw.fws.join(", ")}` : ""}`,
      how: `${role}: accepted by the device ${l.accepted || 0}, refused ${l.refused || 0}. When tried: works ${w.yes || 0}, some of the time ${w.some || 0}, doesn't ${w.no || 0}.${perFw}`,
    },
    fw
  );
}

function combineTested(...results) {
  const got = results.filter(Boolean);
  if (!got.length) return { kind: "none", chip: "Not tested yet", text: "Nobody has tried this yet.", how: "", untested: true };
  // A result nobody tried, or one only from older firmware, never outranks
  // what people found working.
  const order = { bad: 0, warn: 1, good: 2, part: 2.5, none: 3 };
  const lead = got.slice().sort((a, b) => order[a.kind] - order[b.kind])[0];
  return { kind: lead.kind, chip: lead.chip, text: got.map((g) => g.text).join(" · "), how: got.map((g) => g.how).join(" ") };
}

// ---- What this device can do ----

function epWords(ctx, eps) {
  if (!eps.length) return "";
  if (ctx.isRemote && eps.length === ctx.buttonCount && eps.length > 1) return `all ${eps.length} buttons`;
  const noun = ctx.isRemote ? "button" : "endpoint";
  return eps.length === 1 ? `${noun} ${eps[0]}` : `${noun}s ${eps.join(", ")}`;
}

function sendsRow(ctx, clusterId, need, testedFn) {
  const eps = endpointsWith(ctx.entries, "out_clusters", clusterId);
  if (!eps.length) return null;
  const name = capabilityOutcomePhrase(clusterId, null, ctx.manufacturer);
  return {
    need,
    says: { kind: "good", chip: `Yes, ${epWords(ctx, eps)}`, text: `Can send ${name.toLowerCase()} commands to other devices.`, how: `${epWords(ctx, eps).replace(/^./, (c) => c.toUpperCase())} list ${name} (${clusterId}) as a cluster they send. ${SCAN_HOW}` },
    tested: testedFn ? testedFn() : combineTested(),
  };
}

function receivesRow(ctx, clusterId, need, testedFn) {
  const eps = endpointsWith(ctx.entries, "in_clusters", clusterId);
  if (!eps.length) return null;
  const name = capabilityOutcomePhrase(clusterId, null, ctx.manufacturer);
  return {
    need,
    says: { kind: "good", chip: eps.length > 1 ? `Yes, ${eps.length} channels` : "Yes", text: `Accepts ${name.toLowerCase()} commands.`, how: `${epWords(ctx, eps).replace(/^./, (c) => c.toUpperCase())} list ${name} (${clusterId}) as a cluster they receive. ${SCAN_HOW}` },
    tested: testedFn ? testedFn() : combineTested(),
  };
}

const cantTell = (why) => ({ kind: "none", chip: "Can't tell from a scan", text: why, how: why });

export function buildRows(ctx) {
  const rows = [];
  const add = (r) => r && rows.push(r);
  const isController = endpointsWith(ctx.entries, "out_clusters", "0x0006").length > 0;

  // A device with its own relay that also sends On/Off controls others from
  // its own switch input, not as a remote does.
  const ownLoad = endpointsWith(ctx.entries, "in_clusters", "0x0006").length > 0;
  add(sendsRow(ctx, "0x0006", ownLoad ? "Control other devices from its own switch input, even with Home Assistant off" : "Switch other lights directly, even with Home Assistant off", () =>
    combineTested(fromLayers(ctx, "binding", "direct") || fromTests(ctx, "direct_binding"), fromAnswers(ctx, "direct_control"))));
  add(sendsRow(ctx, "0x0008", "Dim other lights directly", () => combineTested(fromAnswers(ctx, "hold_to_dim"))));
  if (isController) {
    const grp = endpointsWith(ctx.entries, "out_clusters", "0x0004");
    add({
      need: "Control a group of lights from one button",
      says: grp.length
        ? { kind: "part", chip: `Lists group commands on ${epWords(ctx, grp)}`, text: "Group binding doesn't strictly need this, so only a test can tell.", how: `${epWords(ctx, grp)} list Groups (0x0004) as a cluster they send. ${SCAN_HOW}` }
        : cantTell("A scan can't show whether binding to a group works."),
      tested: combineTested(fromLayers(ctx, "binding", "group") || fromTests(ctx, "group_binding")),
    });
    add({
      need: "A single press toggles the light",
      says: cantTell("A scan shows which commands a button can send, not which one it chooses."),
      tested: combineTested(fromAnswers(ctx, "press_sends")),
    });
  }
  add(sendsRow(ctx, "0x0005", "Recall scenes"));
  add(sendsRow(ctx, "0x0102", "Open or close blinds directly"));

  add(receivesRow(ctx, "0x0006", "Can be switched on and off, by Home Assistant or another device", () =>
    combineTested(fromLayers(ctx, "controlled_by", "direct"), fromLayers(ctx, "controlled_by", "group"), fromAnswers(ctx, "responds_to_bindings"))));
  add(receivesRow(ctx, "0x0008", "Can be dimmed"));
  add(receivesRow(ctx, "0x0300", "Colour or colour temperature can be changed", () => combineTested(fromAnswers(ctx, "remembers_colour"))));
  add(receivesRow(ctx, "0x0102", "Blind or curtain position can be set", () => combineTested(fromAnswers(ctx, "position_accurate"))));
  add(receivesRow(ctx, "0x0201", "Heating can be controlled"));
  if (endpointsWith(ctx.entries, "in_clusters", "0x0006").length) {
    add({ need: "What it does after a power cut", says: cantTell("Depends on a setting and the firmware; owners' answers show what happens."), tested: combineTested(fromAnswers(ctx, "power_on")) });
  }
  if (ctx.answers.decoupled || ctx.answers.input_detached) {
    add({ need: "Switch can be separated from the relay (detached mode)", says: cantTell("Usually a manufacturer setting, not visible in a scan."), tested: combineTested(fromAnswers(ctx, "decoupled"), fromAnswers(ctx, "input_detached")) });
  }

  const power = ["0x0b04", "0x0702"].filter((c) => endpointsWith(ctx.entries, "in_clusters", c).length);
  if (power.length) {
    add({ need: "Measures power or energy use", says: { kind: "good", chip: "Yes", text: power.map((c) => capabilityOutcomePhrase(c, null, ctx.manufacturer)).join(" and ") + ".", how: `Lists ${power.join(" and ")} as clusters it reports. ${SCAN_HOW}` }, tested: combineTested() });
  }
  const senses = [["0x0402", "temperature"], ["0x0405", "humidity"], ["0x0406", "motion or occupancy"], ["0x0500", "contact, motion or leaks (alarm zone)"], ["0x0400", "light level"], ["0x0403", "air pressure"]]
    .filter(([c]) => endpointsWith(ctx.entries, "in_clusters", c).length);
  if (senses.length) {
    add({ need: "Senses " + senses.map(([, w]) => w).join(", "), says: { kind: "good", chip: "Yes", text: `Reports ${senses.map(([, w]) => w).join(", ")}.`, how: `Lists ${senses.map(([c]) => c).join(", ")} as clusters it reports. ${SCAN_HOW}` }, tested: combineTested(fromAnswers(ctx, "reports_promptly")) });
  }

  if (ctx.power === "battery") {
    add({ need: "Shows its battery level", says: hasAttr(ctx.entries, "0x0001", /^battery_(voltage|percentage)/) ? { kind: "good", chip: "Yes", text: "Reports its battery level.", how: `Power Configuration (0x0001) battery attributes can be read. ${SCAN_HOW}` } : cantTell("No battery attributes recorded."), tested: combineTested(fromAnswers(ctx, "battery_report")) });
    add({ need: "Battery life", says: cantTell("Only time in real homes can tell."), tested: combineTested(fromAnswers(ctx, "battery_life")) });
  }
  if (endpointsWith(ctx.entries, "out_clusters", "0x0019").length) {
    add({ need: "Firmware updates over Zigbee", says: { kind: "good", chip: "Yes", text: "Can ask for firmware updates.", how: `Lists OTA Upgrade (0x0019) as a cluster it sends, which is how a device asks for updates. ${SCAN_HOW}` }, tested: combineTested(fromAnswers(ctx, "ota")) });
  }
  add({
    need: "Extends your Zigbee network",
    says: ctx.power === "battery" ? { kind: "none", chip: "No", text: "Battery powered, so it doesn't pass messages on for other devices.", how: "Power source read from the device: battery. Battery devices don't act as routers." } : cantTell("Most mains devices do, but a scan doesn't record it yet."),
    tested: combineTested(fromAnswers(ctx, "router_quality")),
  });
  if (ctx.answers.stays_connected) add({ need: "Stays connected", says: cantTell("Only real use can tell."), tested: combineTested(fromAnswers(ctx, "stays_connected")) });
  if (ctx.answers.presses_arrive) add({ need: "Every press arrives", says: cantTell("Only real use can tell."), tested: combineTested(fromAnswers(ctx, "presses_arrive")) });
  if (ctx.answers.keeps_bindings) add({ need: "Keeps its bindings after a battery change or power cut", says: cantTell("Only real use can tell."), tested: combineTested(fromAnswers(ctx, "keeps_bindings")) });
  return rows;
}

export function deviceType(entries, power, answerDoc) {
  const said = answerDoc && answerDoc.device_type;
  const SAID = { remote: "Remote or button", wall_switch: "Wall switch", relay: "Relay module", dimmer: "Dimmer", light: "Light", plug: "Smart plug", sensor: "Sensor", blind: "Blind or curtain", thermostat: "Thermostat" };
  if (said && SAID[said]) return SAID[said];
  const out = (c) => endpointsWith(entries, "out_clusters", c).length > 0;
  const inn = (c) => endpointsWith(entries, "in_clusters", c).length > 0;
  if (inn("0x0102")) return "Blind or curtain";
  if (inn("0x0300")) return "Light";
  if (out("0x0006") && !inn("0x0006")) return "Remote or button";
  if (out("0x0006") && inn("0x0006")) return "Switch with its own load";
  if (inn("0x0006") && inn("0x0008")) return "Dimmer or light";
  if (inn("0x0006")) return "Switch or plug";
  if (["0x0402", "0x0405", "0x0406", "0x0500", "0x0400"].some(inn)) return "Sensor";
  return power === "battery" ? "Battery device" : "";
}

/** Everything the rows need about one device. */
export function makeCtx({ manufacturer, model, entries, answerDoc, behaviour, Q }) {
  const power = powerSourceEvidence(entries);
  const outOnOff = endpointsWith(entries, "out_clusters", "0x0006");
  const isRemote = outOnOff.length > 0 && !endpointsWith(entries, "in_clusters", "0x0006").length;
  return {
    manufacturer,
    model,
    entries,
    Q: Q || { questions: [] },
    answerDoc,
    answers: answerTotals(answerDoc),
    behaviour,
    power,
    isRemote,
    buttonCount: outOnOff.length,
    typeLabel: deviceType(entries, power, answerDoc),
    latestFw: newestFirmware(entries),
    readFw: (f) => f,
  };
}

/** The few rows worth showing on a card: things the device declares, most useful first. */
export function cardRows(ctx, max = 3) {
  return buildRows(ctx).filter((r) => r.says.kind !== "none" && !/^Extends|^Battery life|^Shows its battery|^Firmware updates/.test(r.need)).slice(0, max);
}

/** Short status for a card: tested result, or "declared, not tested". */
export function cardStatus(r) {
  if (r.tested.untested) return { kind: "part", text: "Declared, not tested" };
  return { kind: r.tested.kind, text: `Tested: ${r.tested.chip.toLowerCase()}` };
}

/** Kinds of device people choose between, each grouping the labels deviceType() gives. */
export const TYPE_FILTERS = [
  ["remote", "Remote or button", ["Remote or button"]],
  ["switch", "Wall switch, relay or plug", ["Switch with its own load", "Switch or plug"]],
  ["light", "Light or dimmer", ["Light", "Dimmer or light"]],
  ["blind", "Blind or curtain", ["Blind or curtain"]],
  ["sensor", "Sensor", ["Sensor"]],
];
export function typeGroup(label) {
  const t = TYPE_FILTERS.find(([, , labels]) => labels.includes(label));
  return t ? t[0] : "other";
}
