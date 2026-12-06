// Builds data/z2m-features.json: what Zigbee2MQTT says changes between the
// firmware versions the database has seen, for each model. Taken from
// Zigbee2MQTT's own device definitions (zigbee-herdsman-converters, MIT
// licence), by asking each definition what it offers a device on a given
// firmware: its actions, settings and readings. Nothing is maintained by
// hand; the workflow regenerates it from the latest release.
//
// This is Zigbee2MQTT's claim, not evidence from a scan: the website and
// ZHA Bindings Manager show it as "Zigbee2MQTT says", not yet confirmed by
// an owner. Many definitions offer the same everywhere; only models where
// the answer depends on the firmware are written.
//
// Output:
//   { source, source_version, models: { "<mfr slug>/<model slug>": {
//       z2m_model, versions: ["1.0.6", "1.1.0"],
//       changes: [{ from, to, added: [feature], removed: [feature] }],
//       newer: { from, added, removed } | null } } }
// feature: { kind: "action"|"setting"|"reading", id, label, description, endpoints }
// "newer" is what Zigbee2MQTT offers on firmware newer than any scan.
"use strict";
const fs = require("fs");

const SET = 0b010; // exposes access: STATE 1, SET 2, GET 4

const ACTION_WORDS = {
  single: "single press",
  single_click: "single press",
  double: "double press",
  double_click: "double press",
  triple: "triple press",
  long: "long press",
  long_press: "long press",
  hold: "hold",
  release: "release",
  toggle: "toggle",
  on: "on",
  off: "off",
};

const human = (s) => String(s || "").replace(/_/g, " ");
/** "AuxDetectionLevel" → "Aux detection level"; anything else as it is. */
const readable = (s) =>
  /^[A-Z][a-z]+(?:[A-Z][a-z0-9]+)+$/.test(s) ? s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/ (\w)/g, (_, c) => ` ${c.toLowerCase()}`) : s;

/** Version names the database uses that Zigbee2MQTT can compare: dotted
 *  numbers ("1.0.6"), oldest first. Hex file versions are left out. */
function orderVersions(names) {
  const ok = [...new Set(names)].filter((n) => typeof n === "string" && /^\d+(\.\d+)+$/.test(n));
  const parts = (n) => n.split(".").map(Number);
  return ok.sort((a, b) => {
    const x = parts(a);
    const y = parts(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d;
    }
    return 0;
  });
}

/** A definition's exposes, flattened to features. Composite exposes
 *  (a light, a switch, a climate) contribute their parts. Actions become
 *  one feature per value, with an endpoint suffix ("double_click_l1")
 *  folded into that feature's endpoints. */
function flattenExposes(list) {
  const flat = [];
  const walk = (x, parentEndpoint) => {
    if (!x) return;
    if (Array.isArray(x.features) && x.features.length) {
      for (const f of x.features) walk(f, x.endpoint || parentEndpoint);
      return;
    }
    if (x.name) flat.push({ ...x, endpoint: x.endpoint || parentEndpoint || null });
  };
  for (const x of list || []) walk(x, null);
  const endpointNames = new Set(flat.map((x) => x.endpoint).filter(Boolean));
  const byKey = new Map();
  const add = (kind, id, label, description, endpoint) => {
    const key = `${kind}:${id}`;
    if (!byKey.has(key)) byKey.set(key, { kind, id, label, description: description || "", endpoints: [] });
    const f = byKey.get(key);
    if (endpoint && !f.endpoints.includes(endpoint)) f.endpoints.push(endpoint);
  };
  for (const x of flat) {
    if (x.name === "action" && Array.isArray(x.values)) {
      for (const v of x.values) {
        let id = String(v);
        let ep = x.endpoint;
        const m = id.match(/^(.*)_([^_]+)$/);
        if (m && endpointNames.has(m[2])) {
          id = m[1];
          ep = m[2];
        }
        add("action", id, ACTION_WORDS[id] || human(id), "", ep);
      }
      continue;
    }
    if (x.name === "linkquality") continue;
    const kind = typeof x.access === "number" && x.access & SET ? "setting" : "reading";
    // One setting per endpoint ("single_press_only_l1") is one feature with
    // those endpoints.
    let id = x.name;
    let label = x.label || human(x.name);
    let ep = x.endpoint;
    const m = id.match(/^(.*)_([^_]+)$/);
    if (m && endpointNames.has(m[2])) {
      id = m[1];
      ep = ep || m[2];
      label = label.replace(new RegExp(`[ _]${m[2]}$`, "i"), "");
    }
    add(kind, id, readable(label), x.description, ep);
  }
  for (const f of byKey.values()) f.endpoints.sort();
  return [...byKey.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

/** What's in b and not in a, and the other way round. */
function diffFeatures(a, b) {
  const key = (f) => `${f.kind}:${f.id}`;
  const ka = new Set(a.map(key));
  const kb = new Set(b.map(key));
  return { added: b.filter((f) => !ka.has(key(f))), removed: a.filter((f) => !kb.has(key(f))) };
}

/** A pretend device on a firmware, enough for a definition to answer. */
function fakeDevice(entry, firmware, endpointIds) {
  const endpoints = endpointIds.map((ID) => ({
    ID,
    inputClusters: [],
    outputClusters: [],
    supportsInputCluster: () => false,
    supportsOutputCluster: () => false,
    getDevice: () => device,
  }));
  const device = {
    ieeeAddr: "0x0000000000000001",
    networkAddress: 1,
    type: "Router",
    modelID: entry.model,
    manufacturerName: entry.manufacturer,
    softwareBuildID: firmware,
    powerSource: "Mains (single phase)",
    endpoints,
    getEndpoint: (id) => endpoints.find((e) => e.ID === id),
    customClusters: {},
    meta: {},
  };
  return device;
}

async function featuresFor(zhc, entry, firmware, endpointIds) {
  const device = fakeDevice(entry, firmware, endpointIds);
  const def = await zhc.findByDevice(device);
  if (!def) return null;
  const list = typeof def.exposes === "function" ? def.exposes(device, {}) : def.exposes;
  return { model: def.model, features: flattenExposes(list) };
}

/** Far beyond any real firmware: what the definition offers the newest. */
const NEWEST = "999.0.0";

async function build(zhc, index) {
  const groups = new Map();
  for (const e of index) {
    if (!e.manufacturer || !e.model) continue;
    const key = `${e.manufacturer_slug}/${e.model_slug}`;
    if (!groups.has(key)) groups.set(key, { entry: e, firmware: [], endpoints: new Set() });
    const g = groups.get(key);
    g.firmware.push(e.firmware);
    if (Number(e.endpoint) !== 242) g.endpoints.add(Number(e.endpoint));
  }
  const models = {};
  let failed = 0;
  for (const [key, g] of [...groups].sort()) {
    const versions = orderVersions(g.firmware);
    if (!versions.length) continue;
    const eps = [...g.endpoints].sort((a, b) => a - b);
    let per;
    try {
      per = [];
      for (const v of [...versions, NEWEST]) per.push({ v, r: await featuresFor(zhc, g.entry, v, eps.length ? eps : [1]) });
    } catch (e) {
      failed++;
      console.warn(`${key}: ${e.message}`);
      continue;
    }
    if (!per[0].r) continue;
    const changes = [];
    for (let i = 1; i < versions.length; i++) {
      const d = diffFeatures(per[i - 1].r.features, per[i].r.features);
      if (d.added.length || d.removed.length) changes.push({ from: versions[i - 1], to: versions[i], ...d });
    }
    const last = per[versions.length - 1].r.features;
    const n = diffFeatures(last, per[versions.length].r.features);
    const newer = n.added.length || n.removed.length ? { from: versions[versions.length - 1], ...n } : null;
    if (!changes.length && !newer) continue;
    models[key] = { z2m_model: per[0].r.model, versions, changes, newer };
  }
  return { models, failed };
}

async function main(out) {
  const zhc = require("zigbee-herdsman-converters");
  const version = require("zigbee-herdsman-converters/package.json").version;
  const index = JSON.parse(fs.readFileSync("data/index.json", "utf8"));
  const { models, failed } = await build(zhc, index);
  const doc = {
    source: "zigbee-herdsman-converters (Zigbee2MQTT device definitions, MIT licence)",
    source_version: version,
    note: "What Zigbee2MQTT offers a device on each firmware version. Zigbee2MQTT's claim, not scan evidence.",
    models,
  };
  fs.writeFileSync(out, JSON.stringify(doc, null, 1) + "\n");
  console.log(`${Object.keys(models).length} models whose features depend on firmware; ${failed} couldn't be checked.`);
}

module.exports = { readable, orderVersions, flattenExposes, diffFeatures, fakeDevice, build, NEWEST };

if (require.main === module) {
  main(process.argv[2] || "data/z2m-features.json").catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
