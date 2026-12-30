// One pair of models (docs/pair.html?source=mfr/model&target=mfr/model):
// every way they were bound, the result, firmware, and how owners had them
// set up (quirk and settings at both ends), from data/pairs.json.

import { CAPABILITY_DB_REPO } from "./capexplorer-constants.js?v=2026.12.30";
import { escapeHtml as esc, layerTexts, pressesText, kindText } from "./issues-data.js?v=2026.12.30";
import { deviceUrl } from "./evidence.js?v=2026.12.30";
import {
  pairKind,
  firmwareNote,
  KIND_TEXT,
  KIND_CHIP,
  KIND_RANK,
  deviceName,
  clusterText,
  endSetup,
  endQuirk,
  quirkSource,
  humanValue,
  firmwareReader,
  firmwareRows,
} from "./works-together-data.js?v=2026.12.30";
import { formatName } from "./firmware-updates.js?v=2026.12.30";
import { discussionsSectionHtml, trackDiscussions } from "./discussions-data.js?v=2026.12.30";
import { fetchOpportunities, oppCardHtml } from "./opportunities-data.js?v=2026.12.30";

let READ_FW = null;
const PAIRS_URL = `https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/pairs.json`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const SYSTEMS = { zha: "ZHA", zigbee2mqtt: "Zigbee2MQTT", z2m: "Zigbee2MQTT" };

const link = (d) => `<a href="${esc(deviceUrl(d.manufacturer, d.model))}">${esc(deviceName(d))}</a>`;
const modeName = (m) => (m.mode === "group" ? "Through a group" : "Direct binding");

/** Every endpoint each end was bound on, most used first: { from: [], to: [] } or null. */
function endpointsUsed(m) {
  const list = Object.entries(m.endpoints || {}).sort((a, b) => b[1] - a[1]);
  if (!list.length) return null;
  const from = [];
  const to = [];
  for (const [k] of list) {
    const [f, t] = k.split("|");
    if (!from.includes(f)) from.push(f);
    if (!to.includes(t)) to.push(t);
  }
  return { from, to };
}
const orList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

const hasSetup = (m) => m.setup && ["source", "target"].some((s) => Object.keys(m.setup[s].by_setting || {}).length || Object.keys(m.setup[s].by_quirk || {}).length);

/** "How people set it up", as numbered steps, for the best working way. */
function stepsHtml(m, src, tgt) {
  const steps = [];
  for (const [side, dev] of [
    ["source", src],
    ["target", tgt],
  ]) {
    const q = endQuirk(m.setup && m.setup[side]);
    if (q) {
      steps.push(
        q.builtin === false
          ? `<strong>Install the custom quirk <code>${esc(q.name)}</code></strong> for the ${esc(dev.model)}: ZHA doesn't include it.`
          : q.builtin === true
          ? `The ${esc(dev.model)} used the quirk <code>${esc(q.name)}</code>, built into ZHA: nothing to install.`
          : `The ${esc(dev.model)} used the quirk <code>${esc(q.name)}</code>.`
      );
    }
  }
  const eps = endpointsUsed(m);
  for (const [side, dev, role, which] of [
    ["source", src, "the one doing the switching", "the endpoint you bind from"],
    ["target", tgt, "the one being switched", "the endpoint you bind to"],
  ]) {
    const all = endSetup(m.setup && m.setup[side]);
    const set = all.filter((s) => s.kind !== "either");
    const either = all.filter((s) => s.kind === "either");
    if (set.length) {
      steps.push(
        `On the ${esc(dev.model)} (${role}): ${set
          .map(
            (s) =>
              `<span class="${s.kind === "needed" ? "pair-setting-needed" : ""}">${esc(s.label)} <strong>${esc(s.value)}</strong>${
                s.perEndpoint ? `, for ${which}` : ""
              }${s.kind === "needed" ? " (needed)" : ""}</span>`
          )
          .join("; ")}.`
      );
    }
    for (const s of either) {
      steps.push(`On the ${esc(dev.model)}: ${esc(s.label)}${s.perEndpoint ? ` (for ${which})` : ""} can be <strong>${esc(s.value)}</strong>: both are reported to work.`);
    }
  }
  const what = m.clusters && m.clusters.length ? `, ${esc(clusterText(m.clusters))}` : "";
  const fromTxt = eps ? `endpoint ${esc(orList(eps.from))} of ` : "";
  const toTxt = eps ? `endpoint ${esc(orList(eps.to))} of ` : "";
  steps.push(
    m.mode === "group"
      ? `Bind ${fromTxt}the ${esc(src.model)} to a group that has the ${esc(tgt.model)} in it${what}.`
      : `Bind ${fromTxt}the ${esc(src.model)} to ${toTxt}the ${esc(tgt.model)}${what}.`
  );
  return `<ol class="pair-steps">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
}

/** Every setting recorded at one end, with how it went. */
function settingsTable(end, dev) {
  const rows = [];
  const q = end && end.by_quirk ? Object.entries(end.by_quirk) : [];
  for (const [name, c] of q) {
    rows.push(`<tr><td>Quirk</td><td>${name === "none" ? "none" : `<code>${esc(name)}</code>${c.builtin === true || c.builtin === false ? ` (${esc(quirkSource(c))})` : ""}`}</td><td>${c.works.yes || 0}</td><td>${c.works.no || 0}</td><td>${c.homes || 0}</td></tr>`);
  }
  for (const [key, st] of Object.entries((end && end.by_setting) || {})) {
    for (const [v, c] of Object.entries(st.values || {})) {
      rows.push(`<tr><td>${esc(st.label || key)}</td><td>${esc(humanValue(v))}</td><td>${c.works.yes || 0}</td><td>${c.works.no || 0}</td><td>${c.homes || 0}</td></tr>`);
    }
  }
  if (!rows.length) return "";
  return `<h4>${esc(deviceName(dev))}</h4><table class="pair-table"><thead><tr><th>Setting</th><th>Value</th><th>Works</th><th>Doesn't</th><th>Homes</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
}

function modeHtml(m, src, tgt) {
  const kind = pairKind(m);
  const t = layerTexts(m);
  const seen = pressesText(m.seen) ? `<li>Watched in use: ${pressesText(m.seen)}</li>` : "";
  const systems = Object.entries(m.systems || {})
    .map(([k, n]) => `${SYSTEMS[k] || k} ${n}`)
    .join(", ");
  const fws = firmwareRows(m, READ_FW)
    .map((f) => {
      const ft = layerTexts(f);
      return `<tr><td>${esc(f.source)}</td><td>${esc(f.target)}</td><td>${esc([ft.acc, ft.works].filter(Boolean).join("; "))}</td></tr>`;
    })
    .join("");
  return `<section class="pair-mode">
    <h2><span class="chip-ev ${KIND_CHIP[kind]}">${esc(kindText(kind, m.homes, KIND_TEXT, m.separate_working))}</span> ${esc(modeName(m))}</h2>
    <ul>
      ${firmwareNote(m) ? `<li><strong>${esc(firmwareNote(m))}</strong></li>` : ""}
      <li>Accepted by the device: ${esc(t.acc || "no reports")}</li>
      <li>Works when tried: ${esc(t.works || "nobody has said yet")}</li>
      ${seen}
      <li>${plural(m.reports, "report")}, from ${plural(m.homes || 0, "home")}${systems ? ` (${esc(systems)})` : ""}</li>
    </ul>
    ${
      hasSetup(m)
        ? `<h3>How people set it up</h3>${stepsHtml(m, src, tgt)}
      <p class="hint"><strong>Needed</strong> means it worked with this value and failed with another, or at least 2 homes agree. Otherwise it's what the working setups had, which may or may not matter.</p>`
        : `<p class="hint">Nobody has shared their setup for this yet. Quirks and settings are included when bindings are shared from ZHA Bindings Manager 1.18.2 or later, or Zigbee Network Manager 1.18.2b1 or later.</p>`
    }
    ${fws ? `<h3>By firmware</h3><table class="pair-table"><thead><tr><th>${esc(src.model)}</th><th>${esc(tgt.model)}</th><th>Result</th></tr></thead><tbody>${fws}</tbody></table>` : ""}
    ${hasSetup(m) ? `<details><summary>Every setting recorded</summary>${settingsTable(m.setup.source, src)}${settingsTable(m.setup.target, tgt)}</details>` : ""}
  </section>`;
}

async function main() {
  const qs = new URLSearchParams(location.search);
  const sk = qs.get("source");
  const tk = qs.get("target");
  const body = document.getElementById("pair-body");
  let pairs = [];
  let TECH = [];
  try {
    const res = await fetch(PAIRS_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const doc = await res.json();
    pairs = doc.pairs || [];
    TECH = doc.technical_pairs || [];
    const formats = await fetch(`https://raw.githubusercontent.com/${CAPABILITY_DB_REPO}/main/data/firmware-formats.json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    READ_FW = firmwareReader(formats, formatName);
  } catch (e) {
    body.innerHTML = `<p>Couldn't load the pairs just now. Try again in a minute.</p>`;
    return;
  }
  const modes = pairs.filter((p) => p.source.key === sk && p.target.key === tk).sort((a, b) => KIND_RANK[pairKind(a)] - KIND_RANK[pairKind(b)] || (a.mode === "direct" ? -1 : 1));
  if (!modes.length) {
    // Only a technical binding (UAT 29): accepted, but nothing to control.
    const tech = TECH.filter((p) => p.source.key === sk && p.target.key === tk);
    if (tech.length) {
      const t = tech[0];
      const accepted = tech.reduce((n, p) => n + (p.accepted || 0), 0);
      document.getElementById("pair-title").textContent = `${deviceName(t.source)} and ${deviceName(t.target)}`;
      body.innerHTML = `<div class="notice"><p><strong>Only a technical binding so far.</strong> ${esc(deviceName(t.source))} was bound to ${esc(deviceName(t.target))} for ${esc(t.clusters.map((c) => ({ "0x0003": "Identify", "0x0019": "firmware updates", "0x0020": "poll control", "0x0004": "groups", "0x0000": "basic", "0x0001": "battery" })[c] || c).join(", "))}, and ${accepted === 1 ? "the device accepted it" : `the devices accepted it ${accepted} times`}${t.homes ? `, in ${t.homes} home${t.homes === 1 ? "" : "s"}` : ""}.</p>
        <p>A binding like this has no control function, so it doesn't show that one can switch, dim or otherwise operate the other. It isn't counted in Works together. <a href="guide.html#what-works">What counts as working</a></p></div>
        <p><a href="works-together.html">See every pair</a></p>`;
      return;
    }
    body.innerHTML = `<p>Nobody has shared this pair yet. <a href="works-together.html">See every pair</a>.</p>`;
    return;
  }
  const src = modes[0].source;
  const tgt = modes[0].target;
  const self = src.key === tgt.key;
  const title = self ? `${deviceName(src)}, bound to itself` : `${deviceName(src)} controlling ${deviceName(tgt)}`;
  document.title = `${title} - Works together - Zigbee Capabilities`;
  document.getElementById("pair-title").textContent = title;
  document.getElementById("pair-tagline").innerHTML = self
    ? `One of ${link(src)}'s own buttons or relays bound to another of its own.`
    : `${link(src)} doing the switching, ${link(tgt)} being switched. ${modes.length > 1 ? "They were bound in more than one way, and each is shown on its own." : ""}`;
  body.innerHTML = modes.map((m) => modeHtml(m, src, tgt)).join("");
  // Requests about this very pair (UAT 26): the same records as on Help the
  // community and the device pages.
  const opp = await fetchOpportunities();
  if (!opp.failed) {
    const mine = (o) => o.source && o.target && o.source.key === src.key && o.target.key === tgt.key;
    const open = opp.opportunities.filter(mine);
    const done = opp.completed.filter(mine);
    if (open.length || done.length)
      body.insertAdjacentHTML(
        "beforeend",
        `<section class="help-wanted"><h3>${open.length ? "Help wanted" : "Answered with owners' help"}</h3><ul class="opp-list">${[...open, ...done].map(oppCardHtml).join("")}</ul></section>`
      );
  }
  // Discussions about these two (UAT 20): from the forums, plus Ask about this.
  const z2m = modes.reduce((n, m) => n + ((m.systems || {}).zigbee2mqtt || (m.systems || {}).z2m || 0), 0);
  const zha = modes.reduce((n, m) => n + ((m.systems || {}).zha || 0), 0);
  trackDiscussions("pair");
  body.insertAdjacentHTML(
    "beforeend",
    await discussionsSectionHtml({ pair: [src.key, tgt.key], names: [`${src.manufacturer} ${src.model}`, `${tgt.manufacturer} ${tgt.model}`], models: [[src.manufacturer, src.model], [tgt.manufacturer, tgt.model]], prefer: z2m > zha ? "z2m" : "zha" })
  );
}

main();
