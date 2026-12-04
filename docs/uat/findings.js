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
      out.push({ cat: "works", key, manufacturer: d.manufacturer, model: d.model, title, summary });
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
      out.push({ cat: "works", key, manufacturer: d.manufacturer, model: d.model, title, summary: `${counts[good]} of ${plural(n, "owner")} said so.` });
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
    seen.set(key, { cat: "gaps", key, manufacturer: e.manufacturer, model: e.model, title: "Declares it can control lights; binding not tested yet", summary: "Its scan says it can send On/Off commands to other devices. If you have one, a binding test would show whether that works." });
  });
  return [...seen.values()];
}

export function buildFindings({ known, behaviour, answers, index }) {
  const items = [];
  Object.entries(known.devices || {}).forEach(([key, d]) => {
    (d.issues || []).forEach((i) => {
      const fwDiff = i.fixed_in || i.broke_in || (i.mixed || []).length || (i.different_on || []).length;
      let c;
      // Network figures have no denominators yet, so they stay preliminary.
      if (i.kind === "not_supported") c = "design";
      else c = i.confirmed && i.source !== "network" ? "known" : "emerging";
      items.push({ cat: c, key, manufacturer: d.manufacturer, model: d.model, issue: i });
      if (fwDiff) items.push({ cat: "firmware", key, manufacturer: d.manufacturer, model: d.model, issue: i });
    });
  });
  return items.concat(positiveItems(behaviour, answers), gapItems(index, behaviour));
}

