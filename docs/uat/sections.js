// Device detail sections shared by the device page: owner answers, external
// references, the plain-English overview and the per-cluster capability list.
import { groupCapabilitiesByOutcome, deviceOverview, CAPABILITY_ROLE_LABEL, CAPABILITY_ROLE_EXPLANATION } from "./capexplorer.js";
import { summaryLines, answerCountsText, ISSUE_FORM_URL } from "./device-answers.js";
import { escapeHtml } from "./evidence.js";

const GENERIC_TUYA_LABEL = "Generic Tuya";
const isGenericTuyaManufacturer = (m) => /^_T[A-Z0-9]+_/i.test(String(m || ""));

// "How it behaves" - what owners answered (device answers), per firmware
// (newest first) and per use. Counts only; ratings are averaged once 3
// people with the same firmware and use have rated. Free text was reviewed
// when its PR was merged.
export function deviceAnswersHtml(dev, QUESTIONS) {
  if (!QUESTIONS) return "";
  const ask = `<a href="${escapeHtml(ISSUE_FORM_URL)}" target="_blank" rel="noopener">${dev ? "Add your answers" : "Be the first to answer"}</a>`;
  if (!dev) return `<div class="answers-panel muted">How does it behave in real use? Nobody has said yet. ${ask}</div>`;
  const fws = Object.keys(dev.by_firmware).sort().reverse();
  const blocks = fws
    .map((fw, i) => {
      const entry = dev.by_firmware[fw];
      const uses = summaryLines(QUESTIONS, entry)
        .map((u) => {
          const rating =
            u.rating != null ? ` · ★ ${u.rating.toFixed(1)} from ${u.ratingCount}` : u.ratingCount ? ` · ${u.ratingCount} rating${u.ratingCount === 1 ? "" : "s"}` : "";
          const qs = u.questions.map((x) => `<li>${escapeHtml(x.text)} <span class="muted">${escapeHtml(answerCountsText(x))}</span></li>`).join("");
          const tips = u.tips.map((t) => `<li class="answers-tip">“${escapeHtml(t.text)}”</li>`).join("");
          return `<div class="answers-use"><strong>${escapeHtml(u.useLabel)}</strong> <span class="muted">${u.count} ${
            u.count === 1 ? "person" : "people"
          }${rating}</span><ul>${qs}${tips}</ul></div>`;
        })
        .join("");
      return `<details ${i === 0 ? "open" : ""}><summary>Firmware ${escapeHtml(fw)} <span class="muted">(${entry.total}${
        entry.scan_linked ? "" : ", no scan of this firmware yet"
      })</span></summary>${uses}</details>`;
    })
    .join("");
  return `<div class="answers-panel"><div class="answers-head"><strong>How it behaves</strong> <span class="muted">${dev.total} owner${
    dev.total === 1 ? "" : "s"
  } answered</span> · ${ask}</div>${blocks}</div>`;
}

// "External references" line (PRD: "External Device References") - a
// Blakadder page and/or an official manufacturer/product page for this
// device, shown as supplementary context only. Deliberately reads nothing
// but `references.blakadder.url`/`references.manufacturer.url`: this
// function has no access to, and must never gain access to, capability or
// confidence data, since external references are never allowed to
// contribute to either (see the PRD's data-boundary rule). Renders nothing
// at all when neither link is present, and only ever the links that
// actually exist - never a placeholder for a missing one.
export function externalReferencesHtml(references, manufacturer) {
  if (!references) return "";
  const links = [];
  // confidence === "high" is a deliberate belt-and-suspenders check: the
  // enrichment workflow only ever writes "high" into a device's committed
  // `references` block in the first place (anything less certain goes to
  // references-review.json for a human instead - see that workflow's
  // header comment), so this should never actually filter anything out in
  // practice. It's here anyway as the last line of defense against a
  // future manual edit accidentally publishing an unreviewed suggestion.
  if (references.blakadder && references.blakadder.url && references.blakadder.confidence === "high") {
    links.push({ label: "Blakadder", url: references.blakadder.url });
  }
  if (references.manufacturer && references.manufacturer.url && references.manufacturer.confidence === "high") {
    // Prefer the device's own recognizable manufacturer name (e.g.
    // "SONOFF") over the generic word "Manufacturer" per the PRD's UX spec
    // - "Generic Tuya" counts as recognizable here, an internal Tuya
    // production code does not.
    const mfrLabel = manufacturer
      ? (isGenericTuyaManufacturer(manufacturer) ? GENERIC_TUYA_LABEL : manufacturer)
      : "Manufacturer";
    links.push({ label: mfrLabel, url: references.manufacturer.url });
  }
  if (!links.length) return "";
  const linksHtml = links
    .map(
      (l) =>
        `<a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label)} ↗</a>`
    )
    .join(" · ");
  return `<div class="device-external-refs muted">External references: ${linksHtml}</div>`;
}

// Plain-language pill for the overview paragraph specifically - same
// green/gray colors as the capability panel's Output/Input badges
// (reuses badge-output/badge-input for that). Leads with everyday wording
// rather than assuming a reader already knows the ZCL terms "Input"/
// "Output" - but doesn't hide those terms either, since the goal is to
// explain the concept, not avoid naming it: each pill's plain phrase is
// paired with the matching term in parentheses (and the hover tooltip
// spells out what that term actually means), so a reader picks up the
// vocabulary through repetition across the site rather than needing it
// front-loaded before they've seen what it describes. Same underlying
// fact either way (declared capable of sending a command directly to
// another device, vs. only ever receiving one).
function overviewControlBadgeHtml(canControl) {
  return canControl
    ? `<span class="badge badge-output" title="This site calls this an Output capability: the device's own Zigbee signature declares that it can send this command directly to another device. That's a declaration, not an independently tested behavior - accurate for the large majority of devices, but occasionally a device declares more than its hardware actually uses.">Can control other devices (Output)</span>`
    : `<span class="badge badge-input" title="This site calls this Input only: this device can only receive this command - it has no declared way to send it to another device.">Can't control other devices (Input only)</span>`;
}

// The "quick overview" a reader wants at a glance - 2-3 plain sentences
// covering what the device can be commanded to do, what it senses/reports,
// and (the newest, most decision-relevant fact) whether it can directly
// control another device over a bind. See deviceOverview's doc comment in
// capexplorer.js for why this is template-composed from confirmed evidence
// rather than generated by an LLM. Shown above the fold, right under the
// trust panel, so this reads before anything else on the card.
//
// The "control" sentence (device CAN control another device directly) and
// the "not-control" sentence (commandable on a switch/dimmer/etc.-type
// cluster but with no declared way to control one) each get a plain-
// language pill via overviewControlBadgeHtml - answering, explicitly, the
// exact buyer question this feature was built for ("before I buy this,
// can it directly control a separate relay?"). Silence was the original
// design here; an explicit "no" replaced it once it became clear that
// omission reads as "unknown," not "confirmed no." Renders nothing at all
// for a device with no evidence in any of these categories yet (shouldn't
// happen in practice - groupSearchResultsByDevice only builds cards for
// devices with at least one community entry - but keeps this safe if that
// ever changes).
// A hover tooltip alone isn't a real explanation - it's invisible until
// you happen to hover (and doesn't exist at all on a touchscreen), so
// anyone who doesn't already know what "Output"/"Input only" mean would
// see the pill's term and nothing backing it up. This puts the actual
// definition in view, in plain text, right where the term appears - the
// exact moment a reader is deciding whether a device is right for a
// specific job (see overviewControlBadgeHtml's doc comment for why the
// pill itself leads with plain language rather than assuming the term is
// already known). Only rendered when the overview actually used one of
// these terms; a card with no control/not-control sentence has nothing
// for this to define. Reuses .hint, the same small-print style as
// CAPABILITY_ROLE_LEGEND further down the card (in capabilitiesGroupsHtml)
// - deliberately worded a little differently there vs. here: the panel's
// version explains the *cluster-level* Input/Output badges shown per
// capability; this one explains the *device-level* pill just used above,
// so a reader who never expands "View capabilities" still gets the
// definition without needing to hunt for it.
function overviewRoleHintHtml(sentences) {
  if (!sentences.some((s) => s.kind === "control" || s.kind === "not-control")) return "";
  return `<div class="hint">
    <strong>Output</strong> means this device declares, in its own Zigbee signature, that it can send that command
    directly to another device over a Zigbee bind - without Home Assistant involved. That's the device's own
    declaration rather than an independently tested behavior: accurate for the large majority of devices, but
    occasionally a device declares a capability its hardware doesn't actually use. <strong>Input only</strong> means
    this device can only receive the command itself; it has no declared way to send it onward to control something
    else.
    <a href="clusters.html">What does this mean for each specific cluster? &rarr;</a>
  </div>`;
}

export function deviceOverviewHtml(entries) {
  const sentences = deviceOverview(entries);
  if (!sentences.length) return "";
  const text = sentences
    .map((s) => {
      if (s.kind === "control") return `${overviewControlBadgeHtml(true)} ${escapeHtml(s.text)}`;
      if (s.kind === "not-control") return `${overviewControlBadgeHtml(false)} ${escapeHtml(s.text)}`;
      return escapeHtml(s.text);
    })
    .join(" ");
  return `<div class="device-overview">${text}</div>${overviewRoleHintHtml(sentences)}`;
}

export function goodForHtml(goodFor) {
  if (!goodFor.length) return "";
  return `<div class="cap-goodfor">
       <span class="cap-group-label">Good for</span>
       <div class="cap-tags">${goodFor
         .map(
           (t) =>
             `<span class="tag"${
               t.exactFirmware ? "" : ` title="Confirmed on a different firmware than this device's most recent record - likely still applies, but not verified on that exact version."`
             }>${escapeHtml(t.label)}${t.exactFirmware ? "" : " *"}</span>`
         )
         .join("")}</div>
     </div>`;
}

function roleBadgeHtml(role) {
  const label = CAPABILITY_ROLE_LABEL[role] || CAPABILITY_ROLE_LABEL.unknown;
  const explanation = CAPABILITY_ROLE_EXPLANATION[role] || CAPABILITY_ROLE_EXPLANATION.unknown;
  // Reuses the site's existing .badge idiom (see the badge-strong-evidence/
  // badge-well-confirmed/etc. rules in style.css) rather than a one-off
  // style - same pill shape and sizing, just a role-specific color class.
  return `<span class="badge badge-${escapeHtml(role)}" title="${escapeHtml(explanation)}">${escapeHtml(
    label
  )}</span>`;
}

// Shown once above the first capability group, not repeated per group -
// the badges themselves are self-explanatory once you know the rule once.
// This is the exact distinction a real support case spent over an hour
// chasing before landing here: a device having existing bindings that use
// a cluster does NOT mean it can control another device with that cluster
// - an Input-only device can be commanded and can report its own state
// over a binding, but has no way to issue that cluster's commands outward.
// Reuses .hint, the site's existing small-print explanatory-text style
// (see the search page's own hints), rather than introducing a new class.
const CAPABILITY_ROLE_LEGEND = `
  <div class="hint">
    <strong>Input</strong> = this device can be commanded with that cluster (by Home Assistant, or by another
    device bound to it). <strong>Output</strong> = this device declares, in its own Zigbee signature, that it can
    itself control another device using that cluster, via a direct Zigbee bind. That declaration isn't
    independently tested - it holds for the large majority of devices, but occasionally a device declares a
    capability its hardware doesn't actually use. Most switches and dimmers - even ones with a physical button -
    are Input only: the button operates the device's own load, it doesn't send Zigbee commands to anything else.
  </div>`;

export function capabilitiesGroupsHtml(entries) {
  const groups = groupCapabilitiesByOutcome(entries);
  if (!groups.length) return `<p class="muted">No confirmed commands or reporting clusters recorded yet.</p>`;
  // Same split as the card: a reports-only cluster this card/site can't
  // put a real name to (raw "Cluster 0xNNNN" fallback) gets combined into
  // one summary line instead of its own bold heading with nothing under
  // it, which reads as broken rather than as "reports data." An unscanned
  // output-only cluster is exempt from that merge even when unidentified -
  // "this device might control something over an undocumented cluster" is
  // worth its own line, not folded into a "reports on N clusters" summary
  // that would be describing the wrong thing entirely.
  const shown = groups.filter((g) => g.identified || !g.reportsOnly || g.unscanned);
  const unidentifiedEmpty = groups.filter((g) => !g.identified && g.reportsOnly && !g.unscanned);
  const groupsHtml = shown
    .map(
      (g) => `
      <div class="cap-group">
        <span class="cap-group-label">${escapeHtml(g.label)}</span>
        ${roleBadgeHtml(g.role)}
        ${
          g.items.length
            ? `<div class="cap-tags">${g.items
                .map(
                  (i) =>
                    `<span class="tag${i.firmwareDependent ? " tag-fwdep" : ""}">${escapeHtml(i.name)}${
                      i.firmwareDependent ? " · firmware-dependent" : ""
                    }</span>`
                )
                .join("")}</div>`
            : g.unscanned
            ? `<div class="cap-reportsonly muted">Declared as an output cluster - this device can potentially control another device with it, but this project's scans don't discover specific output-side commands.</div>`
            : `<div class="cap-reportsonly muted">Reports data on this cluster - no commands to send.</div>`
        }
      </div>`
    )
    .join("");
  const unidentifiedHtml = unidentifiedEmpty.length
    ? `<div class="cap-group cap-group-unidentified">
         <span class="cap-group-label">Other reported clusters</span>
         <div class="cap-reportsonly muted">Also reports on ${unidentifiedEmpty.length} manufacturer-specific
           cluster${unidentifiedEmpty.length === 1 ? "" : "s"} this site can't yet put a name to (${unidentifiedEmpty
        .map((g) => escapeHtml(g.clusterId))
        .join(", ")}) - no commands confirmed on any of them.</div>
       </div>`
    : "";
  return `<div class="cap-groups">${CAPABILITY_ROLE_LEGEND}${groupsHtml}${unidentifiedHtml}</div>`;
}

