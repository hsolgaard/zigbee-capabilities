// One device, answer first: what it can do, what the device itself says
// (scans) next to what was found in homes (binding tests and owner reports),
// how we know each one, and the raw data one click away.
import { discussionsSectionHtml, trackDiscussions } from "./discussions-data.js?v=2027.01.01";
import { fetchOpportunities, promiseChip, helpWantedHtml } from "./opportunities-data.js?v=2027.01.01";
import { fetchCapabilityIndex, slugify, powerSourceEvidence, useCaseTags, compareFirmwareStrings } from "./capexplorer.js?v=2027.01.01";
import { deviceAnswersHtml, externalReferencesHtml, deviceOverviewHtml, goodForHtml, capabilitiesGroupsHtml } from "./sections.js?v=2027.01.01";
import { CAPABILITY_DB_REPO, capabilityOutcomePhrase, deviceImageUrl } from "./capexplorer-constants.js?v=2027.01.01";
import { fetchQuestions, fetchAnswersDoc, ISSUE_FORM_URL } from "./device-answers.js?v=2027.01.01";
import { fetchBehaviour, fetchKnownIssues, RESULT_LABEL, bindingTestsHtml, issueHtml, layerTexts, layerKind } from "./issues-data.js?v=2027.01.01";
import { chip, buildRows, answerLabel, makeCtx } from "./capabilities.js?v=2027.01.01";
import { changesBetween, findingsHtml, z2mChanges, z2mHtml, fileVersionInt, formatName, byFirmwareName } from "./firmware-updates.js?v=2027.01.01";
import {
  escapeHtml as esc,
  evidenceCounts,
  countsText,
  ownerRating,
  ownerRatingHtml,
  deviceUrl,
  onlyOlderData,
  STATIC_PAGES,
  staticDevicePath,
} from "./evidence.js?v=2027.01.01";

const $ = (id) => document.getElementById(id);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const hexNum = (h) => parseInt(String(h), 16);
const SCAN_HOW = "Recorded in community scans of the device.";


// ---- Rendering ----


// Technical bindings (UAT 29): Identify and similar, accepted but with no
// control function, so they say nothing about this device operating another.
const TECH_NAMES = { "0x0000": "Basic", "0x0001": "Battery", "0x0003": "Identify", "0x0004": "Groups", "0x000a": "Time", "0x0019": "Firmware updates", "0x0020": "Poll control", "0x0021": "Green Power", "0x1000": "Touchlink" };
function technicalBindingsHtml(b) {
  const t = b && b.technical;
  if (!t || !t.reports) return "";
  const names = (t.clusters || []).map((c) => TECH_NAMES[c] || c).join(", ");
  const targets = (t.targets || []).map((d) => d.model).filter((m, i, a) => a.indexOf(m) === i);
  return `<div class="tech-bindings">
    <h3>Technical bindings</h3>
    <p>${t.accepted} binding${t.accepted === 1 ? "" : "s"} for ${esc(names)} accepted${targets.length ? `, to ${esc(targets.slice(0, 6).join(", "))}${targets.length > 6 ? ` and ${targets.length - 6} more` : ""}` : ""}${t.homes ? `, from ${t.homes} home${t.homes === 1 ? "" : "s"}` : ""}.</p>
    <p class="small muted">These have no control function, so they don't show that this device can switch, dim or otherwise operate another device, and they aren't counted as working. <a href="guide.html#what-works">What counts as working</a></p>
  </div>`;
}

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
  // One row per version, by the device's own name (1.1.0), also for results
  // filed under Home Assistant's number (0x00001100).
  const nameOf = (fw) => (fw && ctx.readFw ? ctx.readFw(fw) : fw);
  const row = (fw) => {
    const k = nameOf(fw) || "";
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
  const layered = ctx.behaviour && (ctx.behaviour.binding || ctx.behaviour.controlled_by);
  if (layered) {
    for (const part of ["binding", "controlled_by"])
      for (const mode of ["direct", "group"]) {
        const l = ctx.behaviour[part] && ctx.behaviour[part][mode];
        if (!l) continue;
        Object.entries(byFirmwareName(l.by_firmware, nameOf)).forEach(([fw, f]) => {
          const t = layerTexts(f);
          const k = layerKind(f);
          const label = `${part === "binding" ? (mode === "direct" ? "Controls directly" : "Controls a group") : mode === "direct" ? "Controlled directly" : "Controlled via a group"}`;
          row(fw).tests.push({ kind: k === "part" ? "warn" : k, text: `${label}: ${[t.acc, t.works].filter(Boolean).join("; ")}` });
        });
      }
  }
  if (!layered) ["direct_binding", "group_binding"].forEach((k) => {
    Object.entries(byFirmwareName(((ctx.behaviour || {})[k] || {}).by_firmware, nameOf)).forEach(([fw, counts]) => {
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      const works = counts.works || 0;
      row(fw).tests.push({ kind: works === total ? "good" : works ? "warn" : "bad", text: `${k === "direct_binding" ? "Direct" : "Group"} binding: ${Object.entries(counts).map(([r, n]) => `${RESULT_LABEL[r] || r} ${n}`).join(", ")}` });
    });
  });
  Object.entries(byFirmwareName((ctx.answerDoc || {}).by_firmware, nameOf)).forEach(([fw, entry]) => (row(fw).answers = entry));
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

// ---- What each update changed ----
// Consecutive firmware versions that both have scans, compared endpoint by
// endpoint with the same rules ZHA Bindings Manager uses before an update
// (firmware-updates.js): only what both versions were checked for.

function updateSteps(ctx) {
  const ordered = [...new Set(ctx.entries.map((e) => e.firmware).filter((f) => f && !/^0x/i.test(f)))].sort((a, b) => {
    const c = compareFirmwareStrings(a, b);
    return c === null ? String(a).localeCompare(String(b)) : c;
  });
  const steps = [];
  for (let i = 1; i < ordered.length; i++) {
    if (compareFirmwareStrings(ordered[i - 1], ordered[i]) !== -1) continue;
    steps.push({
      from: ordered[i - 1],
      to: ordered[i],
      findings: changesBetween(ctx.entries, ctx.issues, ordered[i - 1], ordered[i]),
      z2m: z2mChanges(ctx.z2m, ctx.key, ordered[i - 1], ordered[i]),
    });
  }
  return steps.reverse();
}

/** What Zigbee2MQTT offers on firmware newer than any scan. */
function newerThanScans(ctx) {
  const m = ctx.z2m && ctx.z2m.models && ctx.z2m.models[ctx.key];
  if (!m || !m.newer) return null;
  return { from: m.newer.from, z2m: z2mChanges(ctx.z2m, ctx.key, m.newer.from, null) };
}

const ownersOn = (ctx, fw) => !!((ctx.answerDoc || {}).by_firmware || {})[fw];

function stepSummaryScans(s) {
  const plain = s.findings.filter((f) => !f.technical);
  if (!plain.length) return "brings technical changes only";
  const good = plain.filter((f) => f.good).length;
  const bad = plain.filter((f) => f.bad).length;
  const other = plain.length - good - bad;
  const parts = [];
  if (good) parts.push(`${good} improvement${good === 1 ? "" : "s"}`);
  if (bad) parts.push(`${bad} thing${bad === 1 ? "" : "s"} to watch`);
  if (other) parts.push(`${other} other change${other === 1 ? "" : "s"}`);
  return `brings ${parts.join(", ")}`;
}

function updatesHtml(steps, newer, ctx) {
  return `${
    newer && newer.z2m
      ? `<div class="fw-step"><h3>After ${esc(newer.from)}</h3>
          <p class="muted">Nobody has shared a scan of newer firmware yet. <a href="contribute.html#scan">Be the first</a></p>
          ${z2mHtml(newer.z2m, esc, { newerText: `firmware newer than ${newer.from}` })}</div>`
      : ""
  }${steps
    .map(
      (s) => `<div class="fw-step">
        <h3>${esc(s.from)} → ${esc(s.to)}</h3>
        ${
          s.findings.length
            ? findingsHtml(s.findings, esc)
            : `<p class="muted">Scans of both found no difference in what it can do.</p>`
        }
        ${z2mHtml(s.z2m, esc, { confirmed: ownersOn(ctx, s.to) })}
      </div>`
    )
    .join("")}
    <p class="small muted">From scans of both versions: a command or setting counts as new only if the older version was checked for it too. Endpoint 242 (Green Power) is left out. ZHA Bindings Manager 1.16 shows this before you install an update.</p>`;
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

// What would most improve what we know about this device, worked out from
// the gaps in its evidence. Each prompt says why and links to how.
function helpPromptsHtml(ctx, c) {
  const p = [];
  const sends = ctx.entries.some((e) => (e.out_clusters || []).includes("0x0006"));
  const b = ctx.behaviour || {};
  const fwList = [...new Set(ctx.entries.map((e) => e.firmware).filter(Boolean))];
  if (sends && !b.direct_binding && !(b.binding && b.binding.direct)) p.push(["Direct control hasn't been tested", "Its scan says it can switch other devices directly. A binding test shows whether that works.", "contribute.html#test", "How to share a binding test"]);
  if (sends && !b.group_binding && !(b.binding && b.binding.group)) p.push(["Group control hasn't been tested", "Nobody has tried controlling a group of lights with it yet.", "contribute.html#test", "How to share a binding test"]);
  if (!c.reports) p.push(["Do you own one?", "Tell us how it behaves day to day: whether presses arrive, whether it stays connected, what works well.", ISSUE_FORM_URL, "Answer a few questions"]);
  if (!fwList.length) p.push(["Its scans don't record firmware", c.firmware ? "Tests and owner reports name a firmware, but no scan shows what the device declares on it. A new scan would add that." : "No submission records a firmware version, so firmware differences can't be shown yet. A new scan would add it.", "contribute.html#scan", "How to share a scan"]);
  if (!p.length) return "";
  return `<section class="help-prompts" id="help"><h2>Help us learn more about this device</h2>
    <ul>${p.slice(0, 3).map(([t, why, href, cta]) => `<li><strong>${esc(t)}</strong> <span class="muted">${esc(why)}</span> <a href="${esc(href)}"${href.startsWith("http") ? ' target="_blank" rel="noopener"' : ""}>${esc(cta)} &rarr;</a></li>`).join("")}</ul></section>`;
}

function render(ctx) {
  const c = evidenceCounts({ entries: ctx.entries, behaviour: ctx.behaviour, answers: ctx.answerDoc });
  const rows = buildRows(ctx);
  const scanFw = new Set(ctx.entries.map((e) => e.firmware).filter(Boolean)).size;
  // Schema 2: distinct homes behind anything shared about this device.
  const homes = Math.max(0, ...ctx.entries.map((e) => e.homes || 0));
  const untested = rows.filter((r) => r.tested.untested && r.says.kind !== "none").map((r) => r.need.toLowerCase());
  const rating = ownerRating(ctx.answerDoc);
  const fw = new Set([...ctx.entries.map((e) => e.firmware).filter(Boolean), ...Object.keys((ctx.answerDoc || {}).by_firmware || {})]);
  const typeWords = [ctx.typeLabel, ctx.power === "battery" ? "Battery powered" : ctx.power === "mains" ? "Mains powered" : "", ctx.isRemote && ctx.buttonCount > 1 ? `${ctx.buttonCount} buttons` : ""].filter(Boolean).join(" · ");
  const img = deviceImageUrl(ctx.model);
  const fileUrl = `https://github.com/${CAPABILITY_DB_REPO}/blob/main/data/${slugify(ctx.manufacturer)}/${slugify(ctx.model)}.json`;
  const links = [];
  ctx.issues.forEach((i) => (i.links || []).forEach((l) => links.push(l)));
  document.title = `${ctx.manufacturer} ${ctx.model} - Zigbee Capabilities`;
  const steps = updateSteps(ctx);
  const newer = newerThanScans(ctx);
  const latest = steps.find((s) => s.findings.length) || null;

  $("device-body").innerHTML = `
    <nav class="crumbs small muted"><a href="devices.html">Devices</a> › ${esc(ctx.manufacturer)} › ${esc(ctx.model)}</nav>
    <header class="dev-head">
      ${img ? `<img class="dev-photo" src="${esc(img)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'dev-photo dev-photo-none'}))">` : `<div class="dev-photo dev-photo-none"></div>`}
      <div class="dev-title">
        <h1>${esc(ctx.manufacturer)} ${esc(ctx.model)}</h1>
        ${typeWords ? `<p class="muted">${esc(typeWords)}</p>` : ""}
        <p class="dev-meta">${ownerRatingHtml(rating) || `<span class="muted">No owner ratings yet</span>`}
          <span class="muted"${ctx.fwReadFrom && ctx.fwReadFrom.length && ctx.fwRule ? ` title="${esc(`Read from the number (${ctx.fwReadFrom.join(", ")}): ${ctx.fwRule.pairs} scans of this maker's devices that recorded both show its versions are numbered this way.`)}"` : ""}>${fw.size ? `Firmware seen: ${esc([...fw].join(", "))}` : "Firmware not recorded"}</span></p>
      </div>
    </header>

    ${
      ctx.sameAs
        ? `<div class="notice">Zigbee2MQTT's device list treats this as the same product as <a href="${esc(ctx.sameAs.url)}">${esc(ctx.sameAs.label)}</a>: it reports a different model name, for example a regional version or another firmware. Binding results for both are counted on that page.</div>`
        : ""
    }
    ${
      ctx.aliases && ctx.aliases.length
        ? `<p class="small muted">Also reported to Zigbee as ${ctx.aliases.map((a) => `<a href="${esc(a.url)}">${esc(a.label)}</a>`).join(", ")}: the same product in Zigbee2MQTT's device list, so their binding results are counted here.</p>`
        : ""
    }
    ${onlyOlderData(ctx.entries) ? `<div class="notice">All we have for this device comes from older scans, which don't record firmware for every device, what it runs on, or how many homes they come from. If you have one, please <a href="contribute.html#scan">share a new scan</a> with ZHA Bindings Manager 1.14 or later so we can fill these in.</div>` : ""}

    <nav class="sec-nav small"><a href="#summary">Summary</a> ${steps.length || newer ? `<a href="#updates">Updates</a> ` : ""}<a href="#firmware">By firmware</a> <a href="#scans">Scan details</a> <a href="#owners">Owner reports</a> <a href="#tests">Binding results</a> <a href="#problems">Problems</a> <a href="#links">Links</a></nav>

    <section class="ev-summary" id="summary">
      <h2 class="sr-only">Evidence</h2>
      <div class="ev-tiles">
        <a class="ev-tile" href="#scans"><strong>${plural(c.scans, "scan")}</strong><span>What it declares it can do${scanFw ? `, on ${plural(scanFw, "firmware version")}` : ", firmware not recorded"}${homes ? `. From at least ${plural(homes, "home")}` : ""}</span></a>
        <a class="ev-tile" href="#tests"><strong>${plural(c.tests, "binding result")}</strong><span>Whether the device accepted a binding, and whether it worked: controlling others or being controlled</span></a>
        <a class="ev-tile" href="#owners"><strong>${plural(c.reports, "owner report")}</strong><span>How it behaves in everyday use</span></a>
      </div>
      ${c.conflicting ? `<p class="notice small">Some scans of this device disagree with each other about what it declares. The scan details below show which.</p>` : ""}
      <p class="small muted">Each answer below says what it rests on. Few submissions means an answer can still change.</p>
    </section>

    ${latest ? `<section class="notice fw-callout"><strong>Firmware ${esc(latest.to)}</strong> ${esc(stepSummaryScans(latest))} compared with ${esc(latest.from)}${
      latest.z2m && latest.z2m.added.length ? `, and Zigbee2MQTT says it adds ${esc(latest.z2m.added.map((f) => f.label).join(", "))}` : ""
    }. <a href="#updates">What changed</a></section>` : ""}

    ${helpPromptsHtml(ctx, c)}

    ${ctx.issues.length ? `<section class="issues-panel"><strong>${plural(ctx.issues.length, "observed problem")}</strong> <a href="#problems">see below</a></section>` : ""}

    <section>
      <div class="sec-head"><h2>What this device can do</h2><a href="${esc(fileUrl)}" target="_blank" rel="noopener">View the raw data</a></div>
      <p class="hint"><strong>The device says</strong> is what it reported about itself when it was scanned. <strong>Tested in homes</strong> is what owners and binding results found. A device can say it supports something that doesn't work in practice, so both matter.</p>
      ${rows.length ? `<div class="cap-table">${rows.map(rowHtml).join("")}</div>` : `<p class="muted">Nothing recorded yet.</p>`}
      ${untested.length ? `<p class="hint">Nobody has tested yet: ${esc(untested.join("; "))}. <a href="${esc(ISSUE_FORM_URL)}" target="_blank" rel="noopener">Share what you found</a></p>` : ""}
    </section>

    ${steps.length || newer ? `<section id="updates">
      <h2>What each update changed</h2>
      ${updatesHtml(steps, newer, ctx)}
    </section>` : ""}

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
        <p class="small"><a href="${esc(fileUrl)}" target="_blank" rel="noopener">Device data (JSON)</a> · <a href="devices.html?manufacturer=${encodeURIComponent(ctx.manufacturer)}&model=${encodeURIComponent(ctx.model)}#compare-section">Compare two firmware versions command by command</a></p>`
        : `<p class="muted">Nobody has shared a scan of this device yet. <a href="contribute.html">How to share one</a></p>`}
    </section>

    <section id="owners">
      <h2>Owner reports <span class="muted small">what people found using it</span></h2>
      ${ctx.answerDoc ? deviceAnswersHtml(ctx.answerDoc, ctx.Q) : `<p class="muted">Nobody has answered yet. <a href="${esc(ISSUE_FORM_URL)}" target="_blank" rel="noopener">Be the first</a></p>`}
    </section>

    <section id="tests">
      <h2>Binding results</h2>
      ${bindingTestsHtml(ctx.behaviour, { nameOf: ctx.readFw }) || `<p class="muted">${ctx.behaviour && ctx.behaviour.technical ? "No results yet for bindings that control something." : "Nobody has shared a binding result yet."}</p>`}
      ${technicalBindingsHtml(ctx.behaviour)}
      <p class="small muted">Have a binding with this device, made any way, either end? ZHA Bindings Manager and Zigbee Network Manager offer to share your bindings: whether each device accepted it, and whether it works. <a href="contribute.html#test">How to share</a></p>
    </section>

    <section id="problems">
      <h2>Observed problems</h2>
      ${ctx.issues.length ? `<ul class="issue-list">${ctx.issues.map((i) => issueHtml(i, { readFw: ctx.readFw, latestFw: ctx.latestFw })).join("")}</ul><p class="small"><a href="insights.html#${esc(ctx.key)}">See this device in Real-world insights</a></p>` : `<p class="muted">Nobody has reported a problem. That doesn't mean there are none.</p>`}
      ${worthKnowingHtml(ctx.answerDoc, ctx.Q)}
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


// A static device page (d/<maker>/<model>.html) names its device on
// #device-body; the dynamic page takes it from the address.
const ROOT = new URL(".", import.meta.url);

// Links in the rendered page are written relative to the site root, so on a
// static page one or two folders down they're re-pointed at the root.
function fixRelativeLinks(el) {
  if (new URL(".", location.href).href === ROOT.href) return;
  el.querySelectorAll("a[href], img[src]").forEach((n) => {
    const attr = n.tagName === "IMG" ? "src" : "href";
    const v = n.getAttribute(attr);
    if (!v || /^(#|[a-z]+:|\/)/i.test(v)) return;
    n.setAttribute(attr, new URL(v, ROOT).href);
  });
}

async function init() {
  const p = new URLSearchParams(location.search);
  const body = $("device-body");
  const manufacturer = p.get("manufacturer") || body.dataset.manufacturer || "";
  const model = p.get("model") || body.dataset.model || "";
  if (STATIC_PAGES && p.get("manufacturer") && p.get("model")) {
    const link = document.querySelector('link[rel="canonical"]') || document.head.appendChild(Object.assign(document.createElement("link"), { rel: "canonical" }));
    link.href = new URL(staticDevicePath(p.get("manufacturer"), p.get("model")), ROOT).href;
  }
  const key = `${slugify(manufacturer)}/${slugify(model)}`;
  let index;
  try {
    index = await fetchCapabilityIndex();
  } catch (e) {
    $("device-body").innerHTML = `<p class="muted">Couldn't load the database (${esc(e.message || e)}). Try reloading.</p>`;
    return;
  }
  let entries = index.filter((e) => e.manufacturer_slug === slugify(manufacturer) && e.model_slug === slugify(model));
  const [Q, answersAll, behaviourAll, known, z2m, formats, names] = await Promise.all([
    fetchQuestions().catch(() => null),
    fetchAnswersDoc().catch(() => ({})),
    fetchBehaviour().catch(() => ({})),
    fetchKnownIssues().catch(() => ({ devices: {} })),
    fetch(`https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/z2m-features.json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch(`https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/firmware-formats.json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch(`https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/device-names.json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
  ]);
  // UAT 18: one product reported under two model strings. Its binding
  // results are counted on one page; the other says so and links to it.
  const sameAs = (names && names.same_as) || {};
  const label = (k) => {
    const e = index.find((x) => `${x.manufacturer_slug}/${x.model_slug}` === k);
    const d = e || behaviourAll[k] || answersAll[k];
    return d ? `${d.manufacturer} ${d.model}` : k.split("/")[1];
  };
  const linkTo = (k) => {
    const e = index.find((x) => `${x.manufacturer_slug}/${x.model_slug}` === k);
    const d = e || behaviourAll[k] || answersAll[k];
    return d ? deviceUrl(d.manufacturer, d.model) : "devices.html";
  };
  const canon = sameAs[key] || null;
  const aliases = Object.entries(sameAs)
    .filter(([, c]) => c === key)
    .map(([a]) => a);
  // A version still known only by Home Assistant's number (0x00001100) is
  // shown by name (1.1.0) where every scan of this maker's devices that
  // recorded both says that's how it numbers them (data/firmware-formats.json).
  const maker = (entries[0] || {}).manufacturer || manufacturer;
  const readFw = (f) => {
    const n = /^0x/i.test(String(f || "")) ? fileVersionInt(f) : null;
    return (n != null && formatName(formats, maker, n)) || f;
  };
  const readFrom = new Set();
  entries = entries.map((e) => {
    const name = readFw(e.firmware);
    if (name === e.firmware) return e;
    readFrom.add(`${name} = ${e.firmware}`);
    return { ...e, firmware: name, firmware_number: e.firmware };
  });
  if (answersAll[key] && answersAll[key].by_firmware) answersAll[key] = { ...answersAll[key], by_firmware: byFirmwareName(answersAll[key].by_firmware, readFw) };
  const answerDoc = answersAll[key] || null;
  const behaviour = behaviourAll[key] || null;
  if (!entries.length && !answerDoc && !behaviour) {
    $("device-body").innerHTML = `<h1>${esc(manufacturer)} ${esc(model)}</h1><p>Nobody has shared anything about this device yet.</p>
      <p><a class="btn" href="contribute.html">Be the first</a></p>`;
    fixRelativeLinks(body);
    return;
  }
  const first = entries[0] || answerDoc || behaviour || {};
  const ctx = makeCtx({ manufacturer: first.manufacturer || manufacturer, model: first.model || model, entries, answerDoc, behaviour, Q });
  ctx.key = key;
  ctx.answerDoc = answerDoc;
  ctx.issues = ((known.devices || {})[key] || {}).issues || [];
  ctx.references = (entries[0] || {}).references || null;
  ctx.z2m = z2m;
  ctx.fwReadFrom = [...readFrom];
  ctx.fwRule = formats && formats[slugify(maker)];
  ctx.readFw = readFw;
  ctx.sameAs = canon ? { key: canon, label: label(canon), url: linkTo(canon) } : null;
  ctx.aliases = aliases.map((a) => ({ key: a, label: label(a), url: linkTo(a) }));
  render(ctx);
  // What the maker said in public about a finding on this device, each
  // promised change with its own status, and requests owners could help with
  // (UAT 26, from data/opportunities.json).
  const opp = await fetchOpportunities();
  const keysHere = new Set([key, ...(canon ? [canon] : []), ...aliases]);
  const said = opp.failed ? [] : opp.statements.filter((st) => (st.devices || []).some((k) => keysHere.has(k)));
  const problems = document.getElementById("problems");
  if (said.length && problems && !ctx.issues.length) {
    const empty = problems.querySelector("p.muted");
    if (empty) empty.textContent = "No problem has been confirmed by owners' answers or binding tests yet. A finding the maker has responded to is below.";
  }
  if (said.length && problems)
    problems.insertAdjacentHTML(
      "beforeend",
      `<h3 id="improving">What the maker has said</h3><ul class="statement-list">${said
        .map((st) => {
          const u = (st.updates || []).slice(-1)[0];
          return `<li class="statement st-${esc(st.status)}">
            <p><span class="muted">Finding:</span> ${esc(st.finding)}</p>
            <p><span class="muted">What the maker said:</span> ${esc(st.said)} <a href="${esc(st.url)}" target="_blank" rel="noopener">${esc(st.where)} ↗</a></p>
            ${st.by ? `<p class="small muted">${st.verified === false ? `<span class="chip chip-part">Not verified</span> ` : ""}${esc(st.by)}</p>` : ""}
            ${u ? `<p><span class="muted">Latest from the maker, ${esc(new Date(u.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }))}:</span> ${esc(u.text)}${u.url ? ` <a href="${esc(u.url)}" target="_blank" rel="noopener">Source ↗</a>` : ""}</p>` : ""}
            ${st.candidate_firmware.length ? `<p class="st-prompt"><strong>New firmware seen (${esc(st.candidate_firmware.join(", "))}).</strong> Owners on it can help check each change.</p>` : ""}
            <ul class="promise-list">${(st.promises || []).map((p) => `<li>${esc(p.label)} ${promiseChip(p)} <a class="small" href="opportunity.html?id=${encodeURIComponent(`verify-${st.id}-${p.id}`)}">How to check</a></li>`).join("")}</ul>
            <p class="small muted">Each change is checked on its own, on newer firmware. Nothing is treated as fixed until owners confirm it.</p>
          </li>`;
        })
        .join("")}</ul>`
    );
  const wanted = helpWantedHtml(opp, keysHere, { title: "Help wanted: owners of this device could answer" });
  if (wanted) body.insertAdjacentHTML("beforeend", wanted);
  // Discussions about this device (UAT 20): from the forums, plus Ask about this.
  trackDiscussions("device");
  body.insertAdjacentHTML("beforeend", await discussionsSectionHtml({ device: key, names: [`${ctx.manufacturer} ${ctx.model}`], models: [[ctx.manufacturer, ctx.model]] }));
  fixRelativeLinks(body);
}

init();
/**
 * "Worth knowing": not faults, but behaviour that changes how a device works
 * in practice, from owners' answers. Any answer option in questions.json can
 * carry a worth_knowing sentence; this shows each one owners picked, with
 * how many said so and on which firmware. Nothing here is hand-written per
 * device.
 */
function worthKnowingHtml(doc, Q) {
  if (!doc || !Q || !Array.isArray(Q.questions)) return "";
  const notes = new Map();
  for (const q of Q.questions)
    for (const a of q.answers || []) if (a.worth_knowing) notes.set(`${q.id}|${a.id}`, { text: a.worth_knowing, count: 0, fws: new Set() });
  if (!notes.size) return "";
  for (const [fw, f] of Object.entries(doc.by_firmware || {}))
    for (const u of Object.values(f.by_use || {}))
      for (const [qid, counts] of Object.entries(u.answers || {}))
        for (const [aid, n] of Object.entries(counts || {})) {
          const note = notes.get(`${qid}|${aid}`);
          if (note && n > 0) {
            note.count += n;
            if (fw && fw !== "unknown") note.fws.add(fw);
          }
        }
  const found = [...notes.values()].filter((n) => n.count > 0).sort((a, b) => b.count - a.count);
  if (!found.length) return "";
  return `<div class="worth-knowing"><h3>Worth knowing</h3>
    <p class="small muted">Not faults: how it behaves in practice, from owners' answers.</p>
    <ul>${found
      .map(
        (n) =>
          `<li>${esc(n.text)} <span class="muted small">${n.count === 1 ? "1 owner said so" : `${n.count} owners said so`}${
            n.fws.size ? `, on firmware ${esc([...n.fws].join(", "))}` : ""
          }.</span></li>`
      )
      .join("")}</ul></div>`;
}

