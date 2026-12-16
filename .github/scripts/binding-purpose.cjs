// What a binding is for, from its clusters (UAT 29). Only control bindings
// say anything about whether one device can operate another, so only they
// count towards "works", Works together, testing requests and statistics.
// Technical bindings (Identify, updates, polling) are kept as evidence that
// a binding was accepted, and shown separately. Maker-specific clusters
// (0xFC00 and up) are unknown: their purpose can't be told from the cluster.
//
// Must match CONTROL_CLUSTERS in the card (src/binding-purpose.js).

const CONTROL = {
  "0x0005": "scenes",
  "0x0006": "on and off",
  "0x0008": "dimming",
  "0x0101": "locks",
  "0x0102": "blinds and covers",
  "0x0201": "heating and cooling",
  "0x0202": "fan speed",
  "0x0300": "colour",
};

const TECHNICAL = {
  "0x0000": "basic",
  "0x0001": "battery",
  "0x0003": "identify",
  "0x0004": "groups",
  "0x000a": "time",
  "0x0019": "firmware updates",
  "0x0020": "poll control",
  "0x0021": "green power",
  "0x1000": "touchlink",
};

const norm = (c) => String(c || "").toLowerCase();

/** "control" | "technical" | "reporting" | "unknown" for a binding's clusters. */
function purposeOf(clusters) {
  const cs = (clusters || []).map(norm);
  // Old (schema 1) behaviour reports had no clusters: they were all about switching.
  if (!cs.length) return "control";
  if (cs.some((c) => CONTROL[c] !== undefined)) return "control";
  if (cs.every((c) => TECHNICAL[c] !== undefined)) return "technical";
  if (cs.some((c) => parseInt(c, 16) >= 0xfc00)) return "unknown";
  // Measurement clusters (temperature, humidity, power...) bound to another device.
  return "reporting";
}

const isControlCluster = (c) => CONTROL[norm(c)] !== undefined;

module.exports = { purposeOf, isControlCluster, CONTROL, TECHNICAL };
