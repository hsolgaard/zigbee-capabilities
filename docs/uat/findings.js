// Findings worked out from the data files: known problems, emerging signals,
// what works, firmware differences, design limits and untested claims.
// Shared by Real-world insights, the homepage and the manufacturer page.
// Nothing here is curated by hand.
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Owner answers that count as a positive finding when most owners gave them.
const POSITIVE = {
  direct_control: ["yes", "Controls lights directly, with Home Assistant off"],
  hold_to_dim: ["works", "Holding a button dims the lights"],
  presses_arrive: ["always", "Every press arrives"],
  stays_connected: ["always", "Stays connected"],
  keeps_bindings: ["yes", "Keeps its bindings after a battery change or power cut"],
  responds_to_bindings: ["always", "Responds every time to remotes bound to it"],
  ota: ["worked", "Firmware update over Zigbee worked"],
  pairing: ["first_time", "Paired first time"],
};

function positiveItems(behaviour, answers) {
  const out = [];
  Object.entries(behaviour || {}).forEach(([key, d]) => {
    ["direct_binding", "group_binding"].forEach((k) => {
      const c = d[k] && d[k].counts;
      if (!c || !c.works) return;
      const total = Object.values(c).reduce((s, n) => s + n, 0);
      const fws = Object.keys(d[k].by_firmware || {}).join(", ");
      const title = k === "direct_binding" ? "Direct binding worked" : "Group binding worked";
      const summary = `${c.works} of ${plural(total, "binding test")} worked${fws ? ` (firmware ${fws})` : ""}.`;
      out.push({ cat: "works", key, manufacturer: d.manufacturer, model: d.model, title, summary, support: c.works });
    });
  });
  Object.entries(answers || {}).forEach(([key, d]) => {
    const totals = {};
    Object.values(d.by_firmware || {}).forEach((fw) =>
      Object.values(fw.by_use || {}).forEach((u) =>
        Object.entries(u.answers || {}).forEach(([q, counts]) => {
          totals[q] = totals[q] || {};
          Object.entries(counts).forEach(([a, n]) => (totals[q][a] = (totals[q][a] || 0) + n));
        })
      )
    );
    Object.entries(POSITIVE).forEach(([q, [good, title]]) => {
      const counts = totals[q];
      if (!counts || !counts[good]) return;
      const n = Object.values(counts).reduce((s, x) => s + x, 0);
      if (counts[good] * 2 <= n) return; // a majority only
      out.push({ cat: "works", key, manufacturer: d.manufacturer, model: d.model, title, summary: `${counts[good]} of ${plural(n, "owner")} said so.`, support: counts[good] });
    });
  });
  return out;
}

function gapItems(index, behaviour) {
  const seen = new Map();
  index.forEach((e) => {
    if (!(e.out_clusters || []).includes("0x0006")) return;
    if ((e.in_clusters || []).includes("0x0006")) return; // a light or switch with its own load
    const key = `${e.manufacturer_slug}/${e.model_slug}`;
    if (behaviour[key] || seen.has(key) || !e.manufacturer || !e.model) return;
    seen.set(key, { cat: "gaps", key, manufacturer: e.manufacturer, model: e.model, title: "Declares it can control lights; binding not tested yet", summary: "Its scan says it can send On/Off commands to other devices. If you have one, a binding test would show whether that works.", support: 0 });
  });
  return [...seen.values()];
}

/** Results per firmware in words, e.g. "Worked on 0x0001 (2 of 2 tests); didn't on 0x0204 (1 of 1)". */
export function firmwareCompareText(i) {
  const rows = (i.firmware || []).filter((f) => f.good + f.bad > 0);
  if (rows.length < 2) return "";
  if (rows.every((f) => /^0x[0-9a-f]+$/i.test(f.firmware))) rows.sort((a, b) => parseInt(a.firmware, 16) - parseInt(b.firmware, 16));
  return rows
    .map((f) => {
      const n = f.good + f.bad;
      if (!f.bad) return `worked on ${f.firmware} (${f.good} of ${n})`;
      if (!f.good) return `didn't work on ${f.firmware} (${f.bad} of ${n})`;
      return `mixed on ${f.firmware} (${f.good} of ${n} worked)`;
    })
    .join("; ")
    .replace(/^./, (c) => c.toUpperCase()) + ".";
}

/** A finding needs 2 or more observations behind it; anything less is a signal. */
export const isFinding = (item) => (item.support || 0) >= 2;

export function buildFindings({ known, behaviour, answers, index }) {
  const items = [];
  Object.entries(known.devices || {}).forEach(([key, d]) => {
    (d.issues || []).forEach((i) => {
      // A firmware difference needs results on both sides of it.
      const compare = firmwareCompareText(i);
      const fwDiff = compare && (i.fixed_in || (i.broke_in && i.worked_on) || (i.different_on || []).length);
      let c;
      // Network figures have no denominators across homes yet, so they stay signals.
      if (i.kind === "not_supported") c = "design";
      else c = i.confirmed && i.source !== "network" ? "known" : "emerging";
      const support = i.source === "network" ? 1 : i.reports || 1;
      items.push({ cat: c, key, manufacturer: d.manufacturer, model: d.model, issue: i, support });
      if (fwDiff) {
        const total = (i.firmware || []).reduce((s, f) => s + f.good + f.bad, 0);
        items.push({ cat: "firmware", key, manufacturer: d.manufacturer, model: d.model, issue: i, title: i.title, summary: compare, support: total });
      }
    });
  });
  return items.concat(positiveItems(behaviour, answers), gapItems(index, behaviour));
}
