// Submission context (schema 2, ZHA Bindings Manager 1.14.0+): which home a
// submission came from and what it ran on. Shared by every submission kind
// (device scans, binding tests, device answers, network reports).
//
//   installation_id: 16 hex characters, random, made once per Home Assistant
//     install (by the integration; per browser for card-only installs). It
//     only links submissions from the same home, so the site can count homes
//     instead of submissions. Never derived from an address.
//   environment: { system, ha_version, zigpy_version, radio_type,
//     coordinator: { manufacturer, model, firmware }, card_version,
//     integration_version }
//
// Anything else is dropped; strings are trimmed and capped.
"use strict";

const str = (v, n = 80) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const ID = /^[0-9a-f]{16}$/;

function cleanContext(input) {
  const out = {};
  if (!input || typeof input !== "object") return out;
  if (typeof input.installation_id === "string" && ID.test(input.installation_id)) out.installation_id = input.installation_id;
  const e = input.environment;
  if (e && typeof e === "object") {
    const c = e.coordinator && typeof e.coordinator === "object" ? e.coordinator : {};
    const env = {
      system: str(e.system, 20),
      ha_version: str(e.ha_version, 30),
      zigpy_version: str(e.zigpy_version, 30),
      radio_type: str(e.radio_type, 30),
      coordinator: { manufacturer: str(c.manufacturer), model: str(c.model), firmware: str(c.firmware, 60) },
      card_version: str(e.card_version, 30),
      integration_version: str(e.integration_version, 30),
    };
    Object.keys(env).forEach((k) => typeof env[k] === "string" && !env[k] && delete env[k]);
    if (!env.coordinator.manufacturer && !env.coordinator.model && !env.coordinator.firmware) delete env.coordinator;
    if (Object.keys(env).length) out.environment = env;
  }
  return out;
}

const HEX = /^0x[0-9a-f]{4}$/;

/** Device facts on a scan (schema 2): role, power, manufacturer code, quirk. */
function cleanDeviceFacts(d) {
  if (!d || typeof d !== "object") return undefined;
  const code = Number(d.manufacturer_code);
  return {
    role: ["coordinator", "router", "end_device", "unknown"].includes(d.role) ? d.role : "unknown",
    power_source: ["mains", "battery", "other", "unknown"].includes(d.power_source) ? d.power_source : "unknown",
    manufacturer_code: Number.isInteger(code) && code > 0 && code <= 0xffff ? code : null,
    quirk: str(d.quirk, 80) || null,
  };
}

/** What the card had seen of the device (schema 2): a binding summary with
 *  target makes and models only, and which update server it uses. */
function cleanObserved(o) {
  if (!o || typeof o !== "object") return undefined;
  const out = {};
  const b = o.bindings;
  if (b && typeof b === "object") {
    const n = (v) => (Number.isInteger(v) && v >= 0 && v < 10000 ? v : 0);
    const to = b.to && typeof b.to === "object" ? b.to : {};
    const clusters = {};
    Object.entries(b.clusters && typeof b.clusters === "object" ? b.clusters : {})
      .slice(0, 50)
      .forEach(([k, v]) => HEX.test(k) && (clusters[k] = n(v)));
    out.bindings = {
      count: n(b.count),
      to: { device: n(to.device), group: n(to.group), coordinator: n(to.coordinator) },
      clusters,
      target_models: (Array.isArray(b.target_models) ? b.target_models : [])
        .slice(0, 20)
        .map((m) => ({ manufacturer: str(m && m.manufacturer), model: str(m && m.model) }))
        .filter((m) => m.manufacturer || m.model),
    };
  }
  if (["coordinator", "another_device", "not_set"].includes(o.update_server)) out.update_server = o.update_server;
  return Object.keys(out).length ? out : undefined;
}

/** Distinct installation IDs across a list of submissions. */
function homes(list) {
  const ids = new Set();
  (list || []).forEach((r) => r && ID.test(r.installation_id || "") && ids.add(r.installation_id));
  return ids.size;
}

// Zigbee2MQTT tells Home Assistant every device's version is
// "Zigbee2MQTT 2.14.4" (its own version) when the device doesn't report a
// build of its own. That isn't the device's firmware, so it's dropped.
const PLACEHOLDER_FW = /^\s*zigbee2mqtt\b/i;
const isPlaceholderFirmware = (v) => typeof v === "string" && PLACEHOLDER_FW.test(v);
const realFirmware = (v) => (isPlaceholderFirmware(v) ? null : v);

/** Drop a placeholder version from a scan's identity. True if it changed. */
function cleanScanFirmware(o) {
  const id = o && o.identity;
  if (!id || !isPlaceholderFirmware(id.registry_firmware)) return false;
  id.registry_firmware = null;
  return true;
}

module.exports = { cleanContext, cleanDeviceFacts, cleanObserved, homes, isPlaceholderFirmware, realFirmware, cleanScanFirmware };
