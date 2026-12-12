// Product names from Blakadder's Zigbee Device Compatibility Repository
// (github.com/blakadder/zigbee, MIT licence): one Markdown file per product,
// whose front matter lists the Zigbee model strings and Tuya-style
// manufacturer codes it reports ("zigbeemodel: ['TS011F', '_TZ3000_…']").
// Used only to name devices Zigbee2MQTT doesn't name (build-z2m-models.cjs).
"use strict";
const fs = require("fs");
const path = require("path");

const field = (text, key) => {
  const m = text.match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
  return m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
};
const GENERIC_MODEL = /^TS\d/i; // Tuya's shared model codes: never a product on their own
const TUYA_CODE = /^_T[ZY]/;

/** Read the repository's _zigbee folder. Returns { byCode, byModel }. */
function load(dir) {
  const byCode = new Map(); // "_TZ3000_xxxx" -> [{ vendor, title, models }]
  const byModel = new Map(); // "RODRET Dimmer" -> [{ vendor, title }]
  const folder = path.join(dir, "_zigbee");
  if (!fs.existsSync(folder)) return { byCode, byModel };
  for (const f of fs.readdirSync(folder).filter((x) => x.endsWith(".md"))) {
    const text = fs.readFileSync(path.join(folder, f), "utf8").split(/^---\s*$/m)[1] || "";
    const title = field(text, "title");
    const vendor = field(text, "vendor");
    const list = (text.match(/^zigbeemodel:\s*\[(.*)\]\s*$/m) || [])[1];
    if (!title || !list) continue;
    const ids = list.split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    const models = ids.filter((s) => !TUYA_CODE.test(s));
    const entry = { vendor, title, models };
    for (const id of ids) {
      const map = TUYA_CODE.test(id) ? byCode : GENERIC_MODEL.test(id) ? null : byModel;
      if (!map) continue;
      const l = map.get(id) || [];
      if (!l.some((e) => e.title === title && e.vendor === vendor)) l.push(entry);
      map.set(id, l);
    }
  }
  return { byCode, byModel };
}

const label = (e) => (e.vendor && !/^tuya$/i.test(e.vendor) ? `${e.vendor} ${e.title}` : e.title);
const join = (list) => {
  const names = [...new Set(list.map(label))];
  return names.length > 2 ? `${names.slice(0, 2).join(" / ")} and others` : names.join(" / ");
};
const word = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The name for one device, or null. Tuya-style devices are matched by their
 * manufacturer code plus model (the code alone when the product lists no
 * model); others by model, and only when the vendor matches the maker, as
 * plain model strings like "TH01" are used by more than one maker.
 */
function nameFor(src, manufacturer, model) {
  if (TUYA_CODE.test(manufacturer || "")) {
    const list = src.byCode.get(manufacturer) || [];
    // A device that couldn't read its own model ("unk_model") goes by its code.
    const unknownModel = !model || /^unk/i.test(model);
    const exact = list.filter((e) => unknownModel || !e.models.length || e.models.includes(model));
    return exact.length ? join(exact) : null;
  }
  if (GENERIC_MODEL.test(model || "")) return null;
  const maker = word(manufacturer);
  const list = (src.byModel.get(model) || []).filter((e) => {
    const v = word(e.vendor);
    return v && maker && (maker.includes(v) || v.includes(maker));
  });
  return list.length ? join(list) : null;
}

module.exports = { load, nameFor };
