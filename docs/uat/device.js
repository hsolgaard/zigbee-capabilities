// One device, answer first: what it can do, what the device itself says
// (scans) next to what was found in homes (binding tests and owner reports),
// how we know each one, and the raw data one click away.
import { fetchCapabilityIndex, slugify, powerSourceEvidence, useCaseTags, compareFirmwareStrings } from "./capexplorer.js";
import { deviceAnswersHtml, externalReferencesHtml, deviceOverviewHtml, goodForHtml, capabilitiesGroupsHtml } from "./sections.js";
import { CAPABILITY_DB_REPO, capabilityOutcomePhrase, deviceImageUrl } from "./capexplorer-constants.js";
import { fetchQuestions, fetchAnswersDoc, ISSUE_FORM_URL } from "./device-answers.js";
import { fetchBehaviour, fetchKnownIssues, RESULT_LABEL, bindingTestsHtml, issueHtml } from "./issues-data.js";
import {
  escapeHtml as esc,
  evidenceCounts,
  evidenceLevel,
  countsText,
  ownerRating,
  ownerRatingHtml,
  onlyOlderData,
} from "./evidence.js";

const $ = (id) => document.getElementById(id);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const hexNum = (h) => parseInt(String(h), 16);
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

function chip(kind, text) {
  return `<span class="chip-ev ${CHIP[kind] || CHIP.none}">${esc(text)}</span>`;
}

function polarity(qid, aid) {
  const o = OVERRIDE[qid] && OVERRIDE[qid][aid];
  if (o) return o;
  if (GOOD.has(aid)) return "good";
  if (WARN.has(aid)) return "warn";
  if (BAD.has(aid)) return "bad";
  return "none";
}

// ---- Gather ----

function endpointsWith(entries, list, clusterId) {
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
function answerTotals(dev) {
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

function answerLabel(Q, qid, aid) {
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

/** Tested-in-homes result from binding tests, or null. */
function fromTests(ctx, key) {
  const b = ctx.behaviour && ctx.behaviour[key];
  if (!b || !b.counts) return null;
  const total = Object.values(b.counts).reduce((s, n) => s + n, 0);
  const works = b.counts.works || 0;
  const kind = works === total ? "good" : works ? "warn" : "bad";
  const top = works === total ? "Works" : works ? "Mixed results" : RESULT_LABEL[Object.keys(b.counts)[0]] || "Didn't work";
  const fws = Object.keys(b.by_firmware || {});
  return {
    kind,
    chip: top.charAt(0).toUpperCase() + top.slice(1),
    text: `${plural(total, "binding test")}${fws.length ? `, firmware ${fws.join(", ")}` : ""}`,
    how: `Binding tests: ${Object.entries(b.counts).map(([r, n]) => `${RESULT_LABEL[r] || r} ${n}`).join(", ")}.`,
  };
}

function combineTested(...results) {
  const got = results.filter(Boolean);
  if (!got.length) return { kind: "none", chip: "Not tested yet", text: "Nobody has tried this yet.", how: "", untested: true };
  const order = { bad: 0, warn: 1, good: 2, none: 3 };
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

function buildRows(ctx) {
  const rows = [];
  const add = (r) => r && rows.push(r);
  const isController = endpointsWith(ctx.entries, "out_clusters", "0x0006").length > 0;

  add(sendsRow(ctx, "0x0006", "Switch other lights directly, even with Home Assistant off", () =>
    combineTested(fromTests(ctx, "direct_binding"), fromAnswers(ctx, "direct_control"))));
  add(sendsRow(ctx, "0x0008", "Dim other lights directly", () => combineTested(fromAnswers(ctx, "hold_to_dim"))));
  if (isController) {
    const grp = endpointsWith(ctx.entries, "out_clusters", "0x0004");
    add({
      need: "Control a group of lights from one button",
      says: grp.length
        ? { kind: "part", chip: `Lists group commands on ${epWords(ctx, grp)}`, text: "Group binding doesn't strictly need this, so only a test can tell.", how: `${epWords(ctx, grp)} list Groups (0x0004) as a cluster they send. ${SCAN_HOW}` }
        : cantTell("A scan can't show whether binding to a group works."),
      tested: combineTested(fromTests(ctx, "group_binding")),
    });
    add({
      need: "A single press toggles the light",
      says: cantTell("A scan shows which commands a button can send, not which one it chooses."),
      tested: combineTested(fromAnswers(ctx, "press_sends")),
    });
  }
  add(sendsRow(ctx, "0x0005", "Recall scenes"));
  add(sendsRow(ctx, "0x0102", "Open or close blinds directly"));

  add(receivesRow(ctx, "0x0006", "Can be switched on and off", () => combineTested(fromAnswers(ctx, "responds_to_bindings"))));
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

// ---- Rendering ----

function rowHtml(r, i) {
  return `<div class="cap-row">
    <div class="cap-cells">
      <div class="cap-cell cap-need"><strong>${esc(r.need)}</strong></div>
      <div class="cap-cell"><span class="cap-lbl">The device says</span>${chip(r.says.kind, r.says.chip)}<span class="muted small">${esc(r.says.text)}</span></div>
      <div class="cap-cell"><span class="cap-lbl">Tested in homes</span>${chip(r.tested.kind, r.tested.chip)}<span class="muted small">${esc(r.tested.text)}</span></div>
    </div>
    <details class="cap-how"><summary>How we know</summary>
      <p>${esc(r.says.how)}${r.tested.how ? ` ${esc(r.tested.how)}` : ""}</p>
    </details>
  </div>`;
}

function technicalHtml(ctx) {
  const eps = new Map();
  ctx.entries.forEach((e) => {
    const k = Number(e.endpoint);
    if (!eps.has(k)) eps.set(k, { out: new Set(), in: new Set(), scans: 0, fw: new Set() });
    const x = eps.get(k);
    (e.out_clusters || []).forEach((c) => x.out.add(c));
    (e.in_clusters || []).forEach((c) => x.in.add(c));
    x.scans += e.scan_count || 0;
    if (e.firmware) x.fw.add(e.firmware);
  });
  const name = (c) => `${capabilityOutcomePhrase(c, ((ctx.entries.find((e) => (e.clusters || {})[c]) || {}).clusters || {})[c]?.name, ctx.manufacturer)} ${c}`;
  const list = (s) => [...s].sort((a, b) => hexNum(a) - hexNum(b)).map(name).join(", ") || "-";
  const rows = [...eps.entries()].sort((a, b) => a[0] - b[0]).map(([ep, x]) =>
    `<tr><td>${ep}</td><td>${esc(list(x.out))}</td><td>${esc(list(x.in))}</td><td>${x.scans}</td><td>${esc([...x.fw].join(", ") || "not recorded")}</td></tr>`).join("");
  return `<p class="hint">Everything the scans recorded, per endpoint. <strong>Sends</strong> means it can control another device with that cluster; <strong>receives</strong> means it can be controlled with it, or reports over it.</p>
    <div class="table-scroll"><table><thead><tr><th>Endpoint</th><th>Sends</th><th>Receives</th><th>Scans</th><th>Firmware</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function markdownSummary(ctx, rows, c) {
  const lines = [
    `**${ctx.manufacturer} ${ctx.model}**, from the [Zigbee Capabilities database](${location.href.split("#")[0]})`,
    "",
    `Evidence: ${countsText(c) || "none yet"}.`,
    "",
    "| What | The device says | Tested in homes |",
    "|---|---|---|",
    ...rows.map((r) => `| ${r.need} | ${r.says.chip} | ${r.tested.chip}${r.tested.untested ? "" : ` (${r.tested.text})`} |`),
  ];
  if (ctx.issues.length) {
    lines.push("", "Observed problems:");
    ctx.issues.forEach((i) => lines.push(`- ${i.title}: ${i.summary}`));
  }
  return lines.join("\n");
}


// ---- By firmware ----

const CONTROL = { "0x0006": "on/off", "0x0008": "dimming", "0x0300": "colour", "0x0005": "scenes", "0x0102": "blinds" };

function firmwareRows(ctx) {
  const rows = new Map();
  const row = (fw) => {
    const k = fw || "";
    if (!rows.has(k)) rows.set(k, { fw: k, scans: 0, sends: new Map(), tests: [], answers: null, problems: [] });
    return rows.get(k);
  };
  const perFw = new Map();
  ctx.entries.forEach((e) => {
    const r = row(e.firmware);
    perFw.set(r.fw, Math.max(perFw.get(r.fw) || 0, e.scan_count || 0));
    (e.out_clusters || []).forEach((c) => {
      if (!CONTROL[c]) return;
      if (!r.sends.has(c)) r.sends.set(c, new Set());
      r.sends.get(c).add(Number(e.endpoint));
    });
  });
  perFw.forEach((n, fw) => (row(fw).scans = n));
  ["direct_binding", "group_binding"].forEach((k) => {
    Object.entries(((ctx.behaviour || {})[k] || {}).by_firmware || {}).forEach(([fw, counts]) => {
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      const works = counts.works || 0;
      row(fw).tests.push({ kind: works === total ? "good" : works ? "warn" : "bad", text: `${k === "direct_binding" ? "Direct" : "Group"} binding: ${Object.entries(counts).map(([r, n]) => `${RESULT_LABEL[r] || r} ${n}`).join(", ")}` });
    });
  });
  Object.entries((ctx.answerDoc || {}).by_firmware || {}).forEach(([fw, entry]) => (row(fw).answers = entry));
  ctx.issues.forEach((i) => (i.firmware || []).filter((f) => f.bad > 0).forEach((f) => row(f.firmware).problems.push(i.title)));
  return [...rows.values()].sort((a, b) => {
    if (!a.fw) return 1;
    if (!b.fw) return -1;
    const c = compareFirmwareStrings(b.fw, a.fw);
    return c === null ? String(b.fw).localeCompare(String(a.fw)) : c;
  });
}

function answersBrief(ctx, entry) {
  if (!entry) return "";
  const parts = [];
  const totals = {};
  Object.values(entry.by_use || {}).forEach((u) => Object.entries(u.answers || {}).forEach(([q, counts]) => {
    totals[q] = totals[q] || {};
    Object.entries(counts).forEach(([a, n]) => (totals[q][a] = (totals[q][a] || 0) + n));
  }));
  ["update_changed", "direct_control", "press_sends", "presses_arrive", "stays_connected"].forEach((q) => {
    if (!totals[q]) return;
    const [top] = Object.entries(totals[q]).sort((x, y) => y[1] - x[1]);
    const qText = ((ctx.Q.questions || []).find((x) => x.id === q) || {}).text || q;
    parts.push(`${qText} ${answerLabel(ctx.Q, q, top[0])}`);
  });
  return `${plural(entry.total || 0, "owner")}: ${parts.join(" · ")}`;
}

function byFirmwareHtml(ctx) {
  const rows = firmwareRows(ctx);
  if (!rows.length) return `<p class="muted">Nothing recorded yet.</p>`;
  const noFw = rows.find((r) => !r.fw && r.scans);
  const formats = new Set(rows.filter((r) => r.fw).map((r) => (/^0x/i.test(r.fw) ? "hex" : "dotted")));
  const notes = [];
  if (noFw) notes.push(`${plural(noFw.scans, "scan")} of this device didn't record which firmware it was on, so what changed between versions can only come from binding tests and owners' answers. New scans will always record it.`);
  if (formats.size > 1) notes.push("Firmware is written two ways here (like 1.1.0 and 0x00001100) because different tools report it differently, so one version can appear twice.");
  notes.push("A difference between rows usually comes from different homes, so it's an observation, not proof the update caused it.");
  const body = rows.map((r) => {
    const sends = [...r.sends.entries()].map(([c, eps]) => `${CONTROL[c]} (${[...eps].sort((a, b) => a - b).join(", ")})`).join(", ");
    return `<tr>
      <td><strong>${r.fw ? esc(r.fw) : "Not recorded"}</strong></td>
      <td>${r.scans ? `${plural(r.scans, "scan")}${sends ? `<br><span class="small">Can control others: ${esc(sends)}</span>` : ""}` : `<span class="muted">No scan</span>`}</td>
      <td>${r.tests.length ? r.tests.map((t) => chip(t.kind, t.text)).join("<br>") : `<span class="muted">None</span>`}</td>
      <td>${r.answers ? esc(answersBrief(ctx, r.answers)) : `<span class="muted">None</span>`}</td>
      <td>${r.problems.length ? esc([...new Set(r.problems)].join("; ")) : `<span class="muted">None reported</span>`}</td>
    </tr>`;
  }).join("");
  return `<div class="table-scroll"><table class="fw-table"><thead><tr><th>Firmware</th><th>The device says</th><th>Binding tests</th><th>Owners said</th><th>Problems</th></tr></thead><tbody>${body}</tbody></table></div>
    <ul class="plain-list small muted">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`;
}

function reportUrl(ctx, what = "") {
  const p = new URLSearchParams({ template: "site-problem.yml", title: `[Site problem] ${ctx.manufacturer} ${ctx.model}`, page: location.href, device: `${ctx.manufacturer} ${ctx.model}` });
  if (what) p.set("problem", what);
  return `https://github.com/${CAPABILITY_DB_REPO}/issues/new?${p.toString()}`;
}

function render(ctx) {
  const c = evidenceCounts({ entries: ctx.entries, behaviour: ctx.behaviour, answers: ctx.answerDoc });
  const lvl = evidenceLevel(c);
  const rows = buildRows(ctx);
  const untested = rows.filter((r) => r.tested.untested && r.says.kind !== "none").map((r) => r.need.toLowerCase());
  const rating = ownerRating(ctx.answerDoc);
  const fw = new Set([...ctx.entries.map((e) => e.firmware).filter(Boolean), ...Object.keys((ctx.answerDoc || {}).by_firmware || {})]);
  const typeWords = [ctx.typeLabel, ctx.power === "battery" ? "Battery powered" : ctx.power === "mains" ? "Mains powered" : "", ctx.isRemote && ctx.buttonCount > 1 ? `${ctx.buttonCount} buttons` : ""].filter(Boolean).join(" · ");
  const img = deviceImageUrl(ctx.model);
  const fileUrl = `https://github.com/${CAPABILITY_DB_REPO}/blob/main/data/${slugify(ctx.manufacturer)}/${slugify(ctx.model)}.json`;
  const links = [];
  ctx.issues.forEach((i) => (i.links || []).forEach((l) => links.push(l)));
  document.title = `${ctx.manufacturer} ${ctx.model} - Zigbee Capabilities`;

  $("device-body").innerHTML = `
    <nav class="crumbs small muted"><a href="index.html">Devices</a> › ${esc(ctx.manufacturer)} › ${esc(ctx.model)}</nav>
    <header class="dev-head">
      ${img ? `<img class="dev-photo" src="${esc(img)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'dev-photo dev-photo-none'}))">` : `<div class="dev-photo dev-photo-none"></div>`}
      <div class="dev-title">
        <h1>${esc(ctx.manufacturer)} ${esc(ctx.model)}</h1>
        ${typeWords ? `<p class="muted">${esc(typeWords)}</p>` : ""}
        <p class="dev-meta">${ownerRatingHtml(rating) || `<span class="muted">No owner ratings yet</span>`}
          <span class="muted">${fw.size ? `Firmware seen: ${esc([...fw].join(", "))}` : "Firmware not recorded"}</span></p>
      </div>
    </header>

    ${onlyOlderData(ctx.entries) ? `<div class="notice">All we have for this device comes from older scans that don't include firmware details, device type and more. If you have one, please <a href="index.html#contribute">share a new scan</a> so we can fill these in.</div>` : ""}

    <nav class="sec-nav small"><a href="#summary">Summary</a> <a href="#firmware">By firmware</a> <a href="#scans">Scan details</a> <a href="#owners">Owner reports</a> <a href="#tests">Binding tests</a> <a href="#problems">Problems</a> <a href="#links">Links</a></nav>

    <section class="ev-box ev-box-${lvl.key}" id="summary">
      <span class="conf-label">Confidence</span> <strong>${esc(lvl.words)}</strong>
      <span class="ev-counts">${[c.scans ? `<a href="#scans">${plural(c.scans, "scan")}</a>` : "", c.firmware ? `<a href="#firmware">${plural(c.firmware, "firmware version")}</a>` : "", c.tests ? `<a href="#tests">${plural(c.tests, "binding test")}</a>` : "", c.reports ? `<a href="#owners">${plural(c.reports, "owner report")}</a>` : ""].filter(Boolean).join(" · ") || "no submissions yet"}</span>
      <p class="small muted">${c.reports + c.tests + c.scans < 4 ? "So far this comes from very few submissions. More scans and reports from other homes make the answers below more reliable." : "Each answer below shows how many submissions it rests on."} <a href="index.html#contribute">Add what you've seen</a></p>
    </section>

    ${ctx.issues.length ? `<section class="issues-panel"><strong>${plural(ctx.issues.length, "observed problem")}</strong> <a href="#problems">see below</a></section>` : ""}

    <section>
      <div class="sec-head"><h2>What this device can do</h2><a href="${esc(fileUrl)}" target="_blank" rel="noopener">View the raw data</a></div>
      <p class="hint"><strong>The device says</strong> is what it reported about itself when it was scanned. <strong>Tested in homes</strong> is what owners and binding tests found. A device can say it supports something that doesn't work in practice, so both matter.</p>
      ${rows.length ? `<div class="cap-table">${rows.map(rowHtml).join("")}</div>` : `<p class="muted">Nothing recorded yet.</p>`}
      ${untested.length ? `<p class="hint">Nobody has tested yet: ${esc(untested.join("; "))}. <a href="${esc(ISSUE_FORM_URL)}" target="_blank" rel="noopener">Share what you found</a></p>` : ""}
    </section>

    <section id="firmware">
      <h2>By firmware</h2>
      <p class="hint">What was recorded on each firmware version, newest first.</p>
      ${byFirmwareHtml(ctx)}
    </section>

    <section id="scans">
      <h2>Scan details <span class="muted small">what the device says about itself</span></h2>
      ${ctx.entries.length ? `${deviceOverviewHtml(ctx.entries)}${goodForHtml(useCaseTags(ctx.entries))}
        <details class="tech"><summary><strong>Every capability the scans recorded</strong></summary>${capabilitiesGroupsHtml(ctx.entries)}</details>
        <details class="tech"><summary><strong>Per endpoint</strong></summary>${technicalHtml(ctx)}</details>
        <p class="small"><a href="${esc(fileUrl)}" target="_blank" rel="noopener">Device data (JSON)</a> · <a href="index.html?manufacturer=${encodeURIComponent(ctx.manufacturer)}&model=${encodeURIComponent(ctx.model)}#compare-section">Compare two firmware versions command by command</a></p>`
        : `<p class="muted">Nobody has shared a scan of this device yet. <a href="index.html#contribute">How to share one</a></p>`}
    </section>

    <section id="owners">
      <h2>Owner reports <span class="muted small">what people found using it</span></h2>
      ${ctx.answerDoc ? deviceAnswersHtml(ctx.answerDoc, ctx.Q) : `<p class="muted">Nobody has answered yet. <a href="${esc(ISSUE_FORM_URL)}" target="_blank" rel="noopener">Be the first</a></p>`}
    </section>

    <section id="tests">
      <h2>Binding tests</h2>
      ${bindingTestsHtml(ctx.behaviour) || `<p class="muted">Nobody has shared a binding test yet. ZHA Bindings Manager's <strong>Set up what this controls...</strong> offers to share one when it finishes.</p>`}
    </section>

    <section id="problems">
      <h2>Observed problems</h2>
      ${ctx.issues.length ? `<ul class="issue-list">${ctx.issues.map((i) => issueHtml(i)).join("")}</ul><p class="small"><a href="insights.html#${esc(ctx.key)}">See this device in Real-world insights</a></p>` : `<p class="muted">Nobody has reported a problem. That doesn't mean there are none.</p>`}
    </section>

    <section id="links">
      <h2>Links</h2>
      ${externalReferencesHtml(ctx.references, ctx.manufacturer) || `<p class="muted small">No Blakadder or manufacturer page found yet.</p>`}
      ${links.length ? `<p>Related discussions:</p><ul class="plain-list">${links.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a></li>`).join("")}</ul>` : ""}
      <p><button type="button" class="btn-copy" id="copy-md">Copy a summary for a bug report</button> <span class="small muted" id="copy-status"></span></p>
      <p class="small">Something wrong on this page, such as a broken link or wrong information? <a href="${esc(reportUrl(ctx))}" target="_blank" rel="noopener">Report a problem</a></p>
    </section>`;

  $("copy-md").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(markdownSummary(ctx, rows, c));
      $("copy-status").textContent = "Copied, in Markdown for GitHub.";
    } catch (e) {
      $("copy-status").textContent = "Couldn't copy here.";
    }
  });
}

function deviceType(entries, power) {
  const out = (c) => endpointsWith(entries, "out_clusters", c).length > 0;
  const inn = (c) => endpointsWith(entries, "in_clusters", c).length > 0;
  if (inn("0x0102")) return "Blind or curtain";
  if (inn("0x0300")) return "Light";
  if (out("0x0006") && !inn("0x0006")) return "Remote or button";
  if (out("0x0006") && inn("0x0006")) return "Wall switch";
  if (inn("0x0006") && inn("0x0008")) return "Dimmer or light";
  if (inn("0x0006")) return "Switch or plug";
  if (["0x0402", "0x0405", "0x0406", "0x0500", "0x0400"].some(inn)) return "Sensor";
  return power === "battery" ? "Battery device" : "";
}

async function init() {
  const p = new URLSearchParams(location.search);
  const manufacturer = p.get("manufacturer") || "";
  const model = p.get("model") || "";
  const key = `${slugify(manufacturer)}/${slugify(model)}`;
  let index;
  try {
    index = await fetchCapabilityIndex();
  } catch (e) {
    $("device-body").innerHTML = `<p class="muted">Couldn't load the database (${esc(e.message || e)}). Try reloading.</p>`;
    return;
  }
  const entries = index.filter((e) => e.manufacturer_slug === slugify(manufacturer) && e.model_slug === slugify(model));
  const [Q, answersAll, behaviourAll, known] = await Promise.all([
    fetchQuestions().catch(() => null),
    fetchAnswersDoc().catch(() => ({})),
    fetchBehaviour().catch(() => ({})),
    fetchKnownIssues().catch(() => ({ devices: {} })),
  ]);
  const answerDoc = answersAll[key] || null;
  const behaviour = behaviourAll[key] || null;
  if (!entries.length && !answerDoc && !behaviour) {
    $("device-body").innerHTML = `<h1>${esc(manufacturer)} ${esc(model)}</h1><p>Nobody has shared anything about this device yet.</p>
      <p><a class="btn" href="index.html#contribute">Be the first</a></p>`;
    return;
  }
  const first = entries[0] || answerDoc || behaviour || {};
  const power = powerSourceEvidence(entries);
  const outOnOff = endpointsWith(entries, "out_clusters", "0x0006");
  const isRemote = outOnOff.length > 0 && !endpointsWith(entries, "in_clusters", "0x0006").length;
  render({
    key,
    manufacturer: first.manufacturer || manufacturer,
    model: first.model || model,
    entries,
    Q: Q || { questions: [] },
    answerDoc,
    answers: answerTotals(answerDoc),
    behaviour,
    issues: ((known.devices || {})[key] || {}).issues || [],
    references: (entries[0] || {}).references || null,
    power,
    isRemote,
    buttonCount: outOnOff.length,
    typeLabel: deviceType(entries, power),
  });
}

init();
