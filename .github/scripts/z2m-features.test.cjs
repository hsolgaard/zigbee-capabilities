// node --test .github/scripts/
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const zf = require("./z2m-features.cjs");

// Shaped like Zigbee2MQTT's ZBM5-3C definition: double and long press only
// from firmware 1.0.9.
const fakeZhc = {
  async findByDevice(device) {
    if (device.modelID !== "ZBM5-3C-80/86") return undefined;
    const newer = cmp(device.softwareBuildID, "1.0.9") >= 0;
    return {
      model: "ZBM5-3C-80/86",
      exposes: (d) => [
        ...["l1", "l2", "l3"].map((ep) => ({ type: "switch", endpoint: ep, features: [{ name: "state", access: 7, endpoint: ep }] })),
        { name: "action", type: "enum", access: 1, values: ["toggle_l1", "toggle_l2", "toggle_l3", ...(newer ? ["double_click_l1", "long_press_l1", "double_click_l2"] : [])] },
        ...(newer ? [{ name: "single_press_only", label: "Single press only", access: 7, endpoint: "l1", description: "Faster single press" }] : []),
        { name: "linkquality", access: 1 },
      ],
    };
  },
};
function cmp(a, b) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}
const entry = (fw, ep) => ({ manufacturer: "SONOFF", model: "ZBM5-3C-80/86", manufacturer_slug: "sonoff", model_slug: "zbm5-3c-80-86", firmware: fw, endpoint: ep });

test("orders dotted versions and leaves out hex ones", () => {
  assert.deepStrictEqual(zf.orderVersions(["1.1.0", "1.0.10", "1.0.6", "0x00001006", "1.0.6"]), ["1.0.6", "1.0.10", "1.1.0"]);
});

test("actions lose their endpoint suffix and keep the endpoints", () => {
  const f = zf.flattenExposes([
    { type: "switch", endpoint: "l1", features: [{ name: "state", access: 7 }] },
    { name: "action", values: ["double_click_l1", "double_click_l2", "toggle"] },
  ]);
  const dbl = f.find((x) => x.id === "double_click");
  assert.deepStrictEqual(dbl.endpoints, ["l1"]);
  assert.strictEqual(dbl.label, "double press");
  assert.ok(f.find((x) => x.kind === "setting" && x.id === "state"));
});

test("finds what 1.1.0 adds over 1.0.6, and nothing for unknown models", async () => {
  const index = [entry("1.0.6", 1), entry("1.0.6", 2), entry("1.1.0", 1), entry("1.1.0", 242), { ...entry("1.0.0", 1), model: "Other", model_slug: "other" }];
  const { models } = await zf.build(fakeZhc, index);
  const m = models["sonoff/zbm5-3c-80-86"];
  assert.deepStrictEqual(m.versions, ["1.0.6", "1.1.0"]);
  assert.strictEqual(m.changes.length, 1);
  const added = m.changes[0].added.map((f) => `${f.kind}:${f.id}`).sort();
  assert.deepStrictEqual(added, ["action:double_click", "action:long_press", "setting:single_press_only"]);
  assert.strictEqual(m.newer, null);
  assert.ok(!models["sonoff/other"]);
});

test("what newer firmware than any scan would add", async () => {
  const { models } = await zf.build(fakeZhc, [entry("1.0.6", 1)]);
  const m = models["sonoff/zbm5-3c-80-86"];
  assert.strictEqual(m.changes.length, 0);
  assert.strictEqual(m.newer.from, "1.0.6");
  assert.strictEqual(m.newer.added.length, 3);
});

test("one setting per endpoint is one feature, and camel-case labels read as words", () => {
  const f = zf.flattenExposes([
    { type: "switch", endpoint: "l1", features: [{ name: "state", access: 7 }] },
    { type: "switch", endpoint: "l2", features: [{ name: "state", access: 7 }] },
    { name: "single_press_only_l1", label: "Single press only l1", access: 7 },
    { name: "single_press_only_l2", label: "Single press only l2", access: 7 },
    { name: "auxDetectionLevel", label: "AuxDetectionLevel", access: 7 },
  ]);
  const sp = f.filter((x) => x.id === "single_press_only");
  assert.strictEqual(sp.length, 1);
  assert.strictEqual(sp[0].label, "Single press only");
  assert.deepStrictEqual(sp[0].endpoints, ["l1", "l2"]);
  assert.strictEqual(f.find((x) => x.id === "auxDetectionLevel").label, "Aux detection level");
});
