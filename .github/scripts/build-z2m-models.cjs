// Builds data/z2m-models.json: which Zigbee2MQTT product code each device
// model belongs to, taken from Zigbee2MQTT's own device definitions
// (zigbee-herdsman-converters, MIT licence). Nothing here is maintained by
// hand; the weekly workflow regenerates it from the latest release.
//
// Why: devices report a Zigbee model string (what ZHA shows, e.g.
// "CH2AX/SWITCH/1" or "RODRET wireless dimmer"), but zigbee2mqtt.io names
// its device photos by product code ("41E2PBSWMZ/356PB2MBTZ", "E2201").
// Only about a third of models match their product code. ZHA Bindings
// Manager uses this file to find the right photo.
//
// Output:
//   { source, source_version, models: {"<zigbee model>": "<product code>"},
//     fingerprints: {"<manufacturer>|<zigbee model>": "<product code>"} }
// fingerprints covers Tuya-style devices, where one model string (TS011F,
// TS0601...) is shared by many products and only manufacturer + model
// identifies the product.
const fs = require("fs");
const path = require("path");

const pkgDir = path.dirname(require.resolve("zigbee-herdsman-converters/package.json"));
const version = require(path.join(pkgDir, "package.json")).version;
const dir = path.join(pkgDir, "dist", "devices");

const models = {};
const fingerprints = {};
// Product names (1.0, UAT 16): what people call a device ("Hue dimmer
// switch", "RODRET wireless dimmer"), by product code, so the site's search
// finds it by name as well as by model code. See device-names.json below.
const names = {};
let definitions = 0;
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort()) {
  let mod;
  try {
    mod = require(path.join(dir, file));
  } catch (e) {
    console.warn(`Skipping ${file}: ${e.message}`);
    continue;
  }
  for (const d of mod.definitions || []) {
    if (!d || !d.model) continue;
    definitions++;
    if (typeof d.description === "string" && !(d.model in names)) names[d.model] = d.description;
    for (const z of d.zigbeeModel || []) {
      if (typeof z === "string" && !(z in models)) models[z] = d.model;
    }
    for (const f of d.fingerprint || []) {
      if (f && typeof f.modelID === "string" && typeof f.manufacturerName === "string") {
        const key = `${f.manufacturerName}|${f.modelID}`;
        if (!(key in fingerprints)) fingerprints[key] = d.model;
      }
    }
    // Model-only fingerprints (no manufacturer) count as plain models.
    for (const f of d.fingerprint || []) {
      if (f && typeof f.modelID === "string" && typeof f.manufacturerName !== "string" && !(f.modelID in models)) {
        models[f.modelID] = d.model;
      }
    }
    // White-label products get their own code (and their own photo):
    // - one with its own fingerprint, by that fingerprint;
    // - one whose product code is itself one of the definition's Zigbee
    //   models (SONOFF "ZBM5-3C-80/86" sits under ZBM5-3C-120), by that model.
    const zigbeeModels = new Set(d.zigbeeModel || []);
    for (const w of d.whiteLabel || []) {
      if (!w || !w.model) continue;
      if (typeof w.description === "string" && !(w.model in names)) names[w.model] = w.description;
      if (zigbeeModels.has(w.model)) models[w.model] = w.model;
      for (const f of w.fingerprint || []) {
        if (!f || typeof f.modelID !== "string") continue;
        if (typeof f.manufacturerName === "string") {
          fingerprints[`${f.manufacturerName}|${f.modelID}`] = w.model;
        } else {
          models[f.modelID] = w.model;
        }
      }
    }
  }
}

const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const doc = {
  source: "zigbee-herdsman-converters (Zigbee2MQTT device definitions, MIT licence)",
  source_version: version,
  models: sortKeys(models),
  fingerprints: sortKeys(fingerprints),
};
const out = process.argv[2] || "data/z2m-models.json";
fs.writeFileSync(out, JSON.stringify(doc, null, 0) + "\n");
// Product names for the devices this database knows about (any scan,
// binding result or owner answer), by "<manufacturer slug>/<model slug>":
// data/device-names.json. Kept to our own devices so the site's search
// doesn't download every Zigbee2MQTT name.
const dataDir = path.dirname(out);
const known = new Map();
const keep = (key, manufacturer, model) => {
  if (key && manufacturer && model && !known.has(key)) known.set(key, { manufacturer, model });
};
const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));
  } catch (e) {
    return null;
  }
};
for (const e of readJson("index.json") || []) keep(`${e.manufacturer_slug}/${e.model_slug}`, e.manufacturer, e.model);
for (const f of ["behaviour.json", "answers.json"]) {
  const d = readJson(f);
  const devs = (d && (d.devices || d)) || {};
  for (const [key, v] of Object.entries(devs)) if (v && typeof v === "object") keep(key, v.manufacturer, v.model);
}
const deviceNames = {};
for (const [key, { manufacturer, model }] of known) {
  const code = fingerprints[`${manufacturer}|${model}`] || models[model];
  const name = code && names[code];
  if (name) deviceNames[key] = name;
}
const namesOut = path.join(dataDir, "device-names.json");
fs.writeFileSync(namesOut, JSON.stringify({ source: doc.source, source_version: version, names: sortKeys(deviceNames) }, null, 1) + "\n");
console.log(`${Object.keys(deviceNames).length} of ${known.size} known devices named -> ${namesOut}`);
console.log(
  `${definitions} definitions from zigbee-herdsman-converters ${version}: ` +
    `${Object.keys(models).length} models, ${Object.keys(fingerprints).length} fingerprints -> ${out}`
);
