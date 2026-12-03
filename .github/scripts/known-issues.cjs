// Known issues: problems people actually observed, per manufacturer, model
// and firmware, with the firmware that fixed or broke each one where the
// data shows it. Built by rebuild-capability-index.yml into
// data/known-issues.json and shown on the website (issues.html, and on
// each device's card).
//
// Everything here is derived from submissions already in the database.
// Nothing is inferred from manufacturer claims, and nothing is hand-written
// except optional links to existing reports (data/known-issue-links.json).
//
// Sources:
//   binding  behaviour_reports: a binding that was stored but ignored,
//            rejected, or only partly worked
//   answers  device_answers: answers that describe a problem (drops off,
//            presses missed, lost its bindings…)
//   scan     the device's own signature: a mains device advertising
//            itself as a firmware update server (OTA Upgrade, 0x0019, as
//            an input cluster), which captures other devices' updates
//   firmware a newer firmware no longer lists a standard cluster an older
//            one did
//   network  network reports: remotes whose presses a directly bound
//            light didn't follow
//
// Firmware order: "fixed in" and "broke in" are only claimed when every
// firmware involved can be put in order (dotted 1.0.6, hex 0x00001006 or
// plain numbers, one kind per check). Otherwise the result just lists the
// firmware where the result differed.
"use strict";

const BINDING_BAD = ["stored_ignored", "rejected", "partial"];
const RESULT_TEXT = { stored_ignored: "accepted but ignored", rejected: "refused", partial: "partly worked", works: "worked" };
const BINDING_LABEL = { direct_binding: "Direct binding", group_binding: "Group binding" };
const CLUSTER_NAMES = {
  "0x0006": "On/Off",
  "0x0008": "Level Control",
  "0x0300": "Colour Control",
  "0x0102": "Window Covering",
  "0x0005": "Scenes",
};

// Answers that describe a problem, and answers to the same question that
// say it's fine (used for "fixed in"). Anything else (not sure, doesn't
// apply) counts as neither.
const ANSWER_CHECKS = {
  stays_connected: { bad: ["drops_occasionally", "drops_often"], good: ["always"] },
  rejoins: { bad: ["needs_repair"], good: ["by_itself", "after_press", "never_dropped"] },
  presses_arrive: { bad: ["sometimes_missed", "often_missed"], good: ["always"] },
  keeps_bindings: { bad: ["lost_them"], good: ["yes"] },
  responds_to_bindings: { bad: ["misses_some", "stops_until_rebound"], good: ["always"] },
  needed_setting: { bad: ["never_worked"], good: ["no", "mode_setting", "button_sequence"] },
  wiring: { bad: ["no_neutral_problems"], good: ["no_neutral_fine", "with_neutral"] },
  power_on: { bad: ["ignores_setting"], good: ["last_state", "always_on", "always_off"] },
  router_quality: { bad: ["children_drop"], good: ["good"] },
  position_accurate: { bad: ["drifts", "no"], good: ["yes"] },
  reports_promptly: { bad: ["delayed", "misses_some"], good: ["instant"] },
  battery_life: { bad: ["lt_1m"], good: ["m1_6", "m6_12", "gt_1y"] },
  battery_report: { bad: ["drops_suddenly", "stuck"], good: ["accurate"] },
  ota: { bad: ["failed"], good: ["worked"] },
  update_changed: { bad: ["worse"], good: ["better", "no_change"] },
};

// Clusters whose disappearance between firmware versions isn't a lost
// feature (identify, update client, green power, diagnostics, touchlink…).
const INFRA_CLUSTERS = new Set(["0x0000", "0x0003", "0x0019", "0x0021", "0x0b05", "0x1000", "0x0004", "0x0005"]);

const slugify = (s) =>
  (s || "unknown")
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "unknown";

/** Firmware text as recorded: sw_build_id, else the registry version. */
function fwOf(fw) {
  if (!fw) return null;
  if (typeof fw === "string") return fw.trim() || null;
  if (typeof fw === "object") return (fw.sw_build_id || fw.registry_sw_version || "").toString().trim() || null;
  return null;
}

/** Sort key for a firmware string: [kind, value], or null if it can't be ordered. */
function fwKey(fw) {
  if (fw == null) return null;
  const s = String(fw).trim();
  if (/^\d+(\.\d+)+$/.test(s)) return ["dotted", s.split(".").map(Number)];
  if (/^0x[0-9a-f]+$/i.test(s)) return ["hex", [parseInt(s, 16)]];
  if (/^\d+$/.test(s)) return ["number", [parseInt(s, 10)]];
  return null;
}

function cmpKey(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d;
  }
  return 0;
}

/**
 * Puts firmware strings in order, oldest first. Returns null when any of
 * them can't be ordered, or they mix kinds (1.0.6 next to 0x00001006).
 */
function orderFirmware(list) {
  const keys = list.map((f) => [f, fwKey(f)]);
  if (!keys.length || keys.some(([, k]) => !k)) return null;
  if (new Set(keys.map(([, k]) => k[0])).size > 1) return null;
  return keys.sort((a, b) => cmpKey(a[1][1], b[1][1])).map(([f]) => f);
}

/**
 * The firmware story of one check, from per-firmware outcomes
 * { fw: { bad, good } } ("unknown" for firmware nobody recorded) and the
 * other firmware known for this model (scanned or answered about).
 */
function firmwareStory(perFw, knownFirmware = []) {
  const fws = Object.keys(perFw).filter((f) => f !== "unknown");
  const bad = fws.filter((f) => perFw[f].bad > 0);
  const goodOnly = fws.filter((f) => perFw[f].bad === 0 && perFw[f].good > 0);
  const mixed = bad.filter((f) => perFw[f].good > 0);
  const story = {
    firmware: fws
      .map((f) => ({ firmware: f, bad: perFw[f].bad, good: perFw[f].good }))
      .concat(perFw.unknown ? [{ firmware: "unknown", bad: perFw.unknown.bad, good: perFw.unknown.good }] : []),
    fixed_in: null,
    broke_in: null,
    worked_on: null,
    mixed,
    different_on: [],
    newer_untested: [],
    ordered: false,
  };
  if (!bad.length) return story;
  // Other firmware known for the model only counts when it's written the
  // same way (a scan's 1.0.6 can't be placed among answers' 0x00001006).
  const kinds = new Set(fws.map((f) => (fwKey(f) || [null])[0]));
  const sameKind = knownFirmware.filter((f) => f && f !== "unknown" && kinds.has((fwKey(f) || [undefined])[0]));
  const allFw = [...new Set([...fws, ...sameKind])];
  const order = orderFirmware(allFw);
  if (!order) {
    story.different_on = goodOnly;
    return story;
  }
  story.ordered = true;
  const pos = (f) => order.indexOf(f);
  const firstBad = Math.min(...bad.map(pos));
  const lastBad = Math.max(...bad.map(pos));
  const goodAfter = goodOnly.filter((f) => pos(f) > lastBad).sort((a, b) => pos(a) - pos(b));
  const goodBefore = goodOnly.filter((f) => pos(f) < firstBad).sort((a, b) => pos(a) - pos(b));
  if (goodAfter.length) {
    story.fixed_in = { firmware: goodAfter[0], reports: perFw[goodAfter[0]].good };
  } else {
    story.newer_untested = order.filter((f) => pos(f) > lastBad && !perFw[f]);
  }
  if (goodBefore.length) {
    const last = goodBefore[goodBefore.length - 1];
    story.broke_in = { firmware: order[firstBad], reports: perFw[order[firstBad]].bad };
    story.worked_on = { firmware: last, reports: perFw[last].good };
  }
  return story;
}

const add = (perFw, fw, kind, n = 1) => {
  const k = fw || "unknown";
  perFw[k] = perFw[k] || { bad: 0, good: 0 };
  perFw[k][kind] += n;
};

/** Firmware seen for this model in scans and answers. */
function knownFirmwareOf(doc) {
  const out = new Set();
  for (const c of Object.values(doc.capabilities || {})) if (c && c.firmware) out.add(String(c.firmware));
  for (const a of doc.device_answers || []) {
    const f = fwOf(a.firmware);
    if (f) out.add(f);
  }
  return [...out];
}

const clusterText = (ids) => (ids || []).map((c) => CLUSTER_NAMES[c] || c).join(" + ");

/** Does the device declare it can send these clusters from this endpoint? */
function declaresOutput(doc, endpoint, clusters) {
  if (!clusters || !clusters.length) return false;
  return Object.values(doc.capabilities || {}).some(
    (c) => c && (endpoint == null || c.endpoint === endpoint) && clusters.every((id) => (c.out_clusters || []).includes(id))
  );
}

const issueNumbers = (items) =>
  [...new Set(items.map((x) => x && x.provenance && x.provenance.source_issue).filter((n) => Number.isInteger(n)))].sort((a, b) => a - b);

function bindingIssues(doc) {
  const out = [];
  const reports = (doc.behaviour_reports || []).filter((r) => r && BINDING_LABEL[r.behaviour] && r.result);
  for (const behaviour of Object.keys(BINDING_LABEL)) {
    const rs = reports.filter((r) => r.behaviour === behaviour);
    const badRs = rs.filter((r) => BINDING_BAD.includes(r.result));
    if (!badRs.length) continue;
    const perFw = {};
    for (const r of rs) {
      if (BINDING_BAD.includes(r.result)) add(perFw, fwOf(r.firmware), "bad");
      else if (r.result === "works") add(perFw, fwOf(r.firmware), "good");
    }
    const results = [...new Set(badRs.map((r) => r.result))];
    const label = BINDING_LABEL[behaviour];
    const title =
      results.length === 1 && results[0] === "rejected"
        ? `${label} refused`
        : results.length === 1 && results[0] === "stored_ignored"
          ? `${label} accepted but ignored`
          : results.length === 1 && results[0] === "partial"
            ? `${label} only partly works`
            : `${label} doesn't work`;
    const clusters = [...new Set(badRs.flatMap((r) => r.clusters || []))];
    const scanned = Object.keys(doc.capabilities || {}).length > 0;
    const declared = badRs.some((r) => declaresOutput(doc, r.endpoint, r.clusters));
    out.push({
      id: `binding:${behaviour}`,
      source: "binding",
      kind: !scanned ? "not_scanned" : declared ? "contradicts_declaration" : "not_supported",
      title,
      summary:
        `${badRs.length} binding test${badRs.length === 1 ? "" : "s"} (${clusterText(clusters) || "clusters not recorded"}): ` +
        badRs.map((r) => RESULT_TEXT[r.result] || r.result).join(", ") +
        (!scanned
          ? ". Nobody has shared a scan of this device yet, so it isn't known whether it declares it can send these commands."
          : declared
            ? ". The device declares it can send these commands, so this contradicts its own signature."
            : ". The device doesn't declare it can send these commands this way, so this is likely a limit of the device rather than a fault."),
      reports: badRs.length,
      evidence: issueNumbers(badRs),
      perFw,
    });
  }
  return out;
}

function answerIssues(doc, questions) {
  const out = [];
  const qById = Object.fromEntries((questions.questions || []).map((q) => [q.id, q]));
  const answers = (doc.device_answers || []).filter((a) => a && a.answers);
  for (const [qid, check] of Object.entries(ANSWER_CHECKS)) {
    const relevant = answers.filter((a) => a.answers[qid] != null);
    const badAs = relevant.filter((a) => check.bad.includes(a.answers[qid]));
    if (!badAs.length) continue;
    const perFw = {};
    for (const a of relevant) {
      const v = a.answers[qid];
      if (check.bad.includes(v)) add(perFw, fwOf(a.firmware), "bad");
      else if (check.good.includes(v)) add(perFw, fwOf(a.firmware), "good");
    }
    const q = qById[qid] || { text: qid, answers: [] };
    const labelOf = (id) => ((q.answers || []).find((x) => x.id === id) || { label: id }).label;
    const counts = {};
    for (const a of badAs) counts[a.answers[qid]] = (counts[a.answers[qid]] || 0) + 1;
    const said = Object.entries(counts)
      .map(([v, n]) => `${labelOf(v)} (${n})`)
      .join(", ");
    out.push({
      id: `answers:${qid}`,
      source: "answers",
      kind: "reported_problem",
      title: `${q.text} ${labelOf(badAs[0].answers[qid])}`.trim(),
      question: q.text,
      summary: `Owners answered: ${said}.`,
      reports: badAs.length,
      evidence: issueNumbers(badAs),
      perFw,
    });
  }
  return out;
}

const isCoordinatorEndpoint = (inC) => ["0x000a", "0x0019", "0x0501"].every((c) => inC.includes(c));

function scanIssues(doc) {
  const caps = Object.values(doc.capabilities || {}).filter(Boolean);
  if (!caps.length) return [];
  // Battery devices (Power Configuration) don't answer update-server
  // searches; coordinators are meant to be the server.
  if (caps.some((c) => (c.in_clusters || []).includes("0x0001"))) return [];
  if (caps.some((c) => isCoordinatorEndpoint(c.in_clusters || []))) return [];
  const perFw = {};
  const flagged = [];
  const byFw = {};
  for (const c of caps) (byFw[c.firmware || "unknown"] = byFw[c.firmware || "unknown"] || []).push(c);
  for (const [fw, list] of Object.entries(byFw)) {
    const hit = list.filter((c) => (c.in_clusters || []).includes("0x0019"));
    if (hit.length) {
      add(perFw, fw === "unknown" ? null : fw, "bad");
      flagged.push(...hit.map((c) => c.endpoint));
    } else {
      add(perFw, fw === "unknown" ? null : fw, "good");
    }
  }
  if (!flagged.length) return [];
  const obs = (doc.observations || []).filter((o) =>
    (o.endpoints || []).some((e) => e && e.endpoint && (e.endpoint.in_clusters || []).includes("0x0019"))
  );
  return [
    {
      id: "scan:ota_server",
      source: "scan",
      kind: "signature_fault",
      title: "Advertises itself as a firmware update server",
      summary:
        `Its signature lists OTA Upgrade (0x0019) as an input cluster on endpoint ${[...new Set(flagged)].join(", ")}. ` +
        "A device that answers other devices' search for an update server can capture their update requests, so their firmware updates time out.",
      reports: obs.length || 1,
      evidence: issueNumbers(obs),
      perFw,
    },
  ];
}

function firmwareIssues(doc) {
  const out = [];
  const caps = Object.values(doc.capabilities || {}).filter((c) => c && c.firmware);
  const byEp = {};
  for (const c of caps) (byEp[c.endpoint] = byEp[c.endpoint] || []).push(c);
  for (const [ep, list] of Object.entries(byEp)) {
    const order = orderFirmware([...new Set(list.map((c) => String(c.firmware)))]);
    if (!order || order.length < 2) continue;
    const at = (f) => list.find((c) => String(c.firmware) === f);
    for (let i = 1; i < order.length; i++) {
      const a = at(order[i - 1]);
      const b = at(order[i]);
      for (const side of ["out_clusters", "in_clusters"]) {
        const gone = (a[side] || []).filter(
          (c) => !(b[side] || []).includes(c) && !INFRA_CLUSTERS.has(c) && parseInt(c, 16) < 0xfc00
        );
        for (const c of gone) {
          const perFw = {};
          for (const f of order.slice(0, i)) add(perFw, f, "good");
          for (const f of order.slice(i)) {
            const has = (at(f)[side] || []).includes(c);
            add(perFw, f, has ? "good" : "bad");
          }
          out.push({
            id: `firmware:${side}:${ep}:${c}`,
            source: "firmware",
            kind: "removed_in_update",
            title: `${CLUSTER_NAMES[c] || c} ${side === "out_clusters" ? "output" : "input"} no longer listed`,
            summary: `Endpoint ${ep} lists ${CLUSTER_NAMES[c] || c} as ${side === "out_clusters" ? "an output" : "an input"} on ${order[i - 1]} but not on ${order[i]}.`,
            reports: 1,
            evidence: [],
            perFw,
          });
        }
      }
    }
  }
  return out;
}

function networkIssues(remotes) {
  const out = {};
  for (const [k, v] of Object.entries(remotes || {})) {
    if (!v || !v.missed) continue;
    const [manufacturer, model] = k.split("|");
    const key = `${slugify(manufacturer)}/${slugify(model)}`;
    const pct = v.presses ? Math.round((100 * v.missed) / v.presses) : null;
    out[key] = {
      manufacturer,
      model,
      issue: {
        id: "network:missed_presses",
        source: "network",
        kind: "reported_problem",
        title: "Presses missed by directly bound lights",
        summary:
          `${v.missed} of ${v.presses} presses${pct != null ? ` (${pct}%)` : ""} weren't followed by the bound light` +
          (v.missed_after_address_change != null
            ? `; ${v.missed_after_address_change} came after the light's network address had changed.`
            : "."),
        reports: v.missed,
        evidence: [],
        perFw: {},
      },
    };
  }
  return out;
}

/**
 * devices: [{ key: "manufacturer-slug/model-slug", file: <device file> }]
 * questions: data/questions.json
 * networkSummary: data/network-reports.json
 * links: data/known-issue-links.json ({ key: { issueId: [{ label, url }] } })
 */
function build({ devices, questions = {}, networkSummary = {}, links = {} }) {
  const out = {};
  const put = (key, manufacturer, model, issue, known) => {
    const story = firmwareStory(issue.perFw, known);
    delete issue.perFw;
    const l = (links[key] && links[key][issue.id]) || [];
    const entry = { ...issue, confirmed: issue.reports >= 2, ...story, links: l };
    const d = (out[key] = out[key] || { manufacturer, model, issues: [] });
    d.issues.push(entry);
  };
  for (const { key, file } of devices) {
    if (!file || typeof file !== "object") continue;
    const first = (file.observations || [])[0] || (file.behaviour_reports || [])[0] || (file.device_answers || [])[0] || {};
    const manufacturer = first.manufacturer || key.split("/")[0];
    const model = first.model || key.split("/")[1];
    const known = knownFirmwareOf(file);
    for (const i of [...bindingIssues(file), ...answerIssues(file, questions), ...scanIssues(file), ...firmwareIssues(file)]) {
      put(key, manufacturer, model, i, known);
    }
  }
  for (const [key, { manufacturer, model, issue }] of Object.entries(networkIssues(networkSummary.remotes))) {
    put(key, (out[key] && out[key].manufacturer) || manufacturer, (out[key] && out[key].model) || model, issue, []);
  }
  const sorted = Object.fromEntries(
    Object.keys(out)
      .sort()
      .map((k) => [k, { ...out[k], issues: out[k].issues.sort((a, b) => a.id.localeCompare(b.id)) }])
  );
  const all = Object.values(sorted).flatMap((d) => d.issues);
  return {
    schema: 1,
    about:
      "Problems people observed, per manufacturer, model and firmware, built from this database's own submissions. " +
      "No entry means nobody has reported a problem, not that a device has none.",
    totals: {
      devices: Object.keys(sorted).length,
      issues: all.length,
      fixed: all.filter((i) => i.fixed_in).length,
      broke: all.filter((i) => i.broke_in).length,
    },
    devices: sorted,
  };
}

module.exports = { build, firmwareStory, orderFirmware, fwKey, fwOf, ANSWER_CHECKS, slugify };
