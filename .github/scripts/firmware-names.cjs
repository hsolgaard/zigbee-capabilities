// One name per firmware version. Home Assistant holds a device's version as
// a number ("0x00001007"); the device itself names it ("1.0.7"). Scans
// since schema 2 record both, and that pairing (evidence, never a guess
// from the digits) lets everything else use the device's own name, so a
// version doesn't show up twice ("1.0.7, 0x00001007"). Where no scan has
// paired a number, it stays as it is.
"use strict";

/** A firmware file version as an integer, from 0x hex or decimal; else null. */
function fileVersionInt(v) {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? v : null;
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (/^0x[0-9a-f]{1,8}$/i.test(s)) return parseInt(s, 16);
  if (/^\d{1,10}$/.test(s)) return Number(s);
  return null;
}

/** Map<int, name> from a device file's observations (scans that recorded both). */
function pairsFromObservations(observations) {
  const pairs = new Map();
  for (const o of observations || []) {
    const id = (o && o.identity) || {};
    const n = fileVersionInt(id.registry_firmware);
    if (n == null || !id.sw_build_id) continue;
    if (!pairs.has(n)) pairs.set(n, String(id.sw_build_id));
  }
  return pairs;
}

/** The name to use for a firmware: given as { sw_build_id, registry_sw_version }
 *  or a plain string. The device's own name when known or paired. */
function firmwareName(fw, pairs) {
  if (fw == null) return "unknown";
  if (typeof fw === "string") {
    const n = fileVersionInt(fw);
    return (n != null && pairs && pairs.get(n)) || fw || "unknown";
  }
  if (fw.sw_build_id) return String(fw.sw_build_id);
  const reg = fw.registry_sw_version || fw.registry_firmware;
  if (!reg) return "unknown";
  const n = fileVersionInt(String(reg));
  return (n != null && pairs && pairs.get(n)) || String(reg);
}

module.exports = { fileVersionInt, pairsFromObservations, firmwareName };
