"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fn = require("./firmware-names.cjs");

test("names a version Home Assistant holds as a number by the scan that paired it", () => {
  const pairs = fn.pairsFromObservations([
    { identity: { sw_build_id: "1.0.5" } },
    { identity: { sw_build_id: "1.0.7", registry_firmware: "0x00001007" } },
  ]);
  assert.strictEqual(fn.firmwareName({ registry_sw_version: "0x00001007" }, pairs), "1.0.7");
  assert.strictEqual(fn.firmwareName("0x00001007", pairs), "1.0.7");
  assert.strictEqual(fn.firmwareName({ registry_sw_version: "0x00001009" }, pairs), "0x00001009");
  assert.strictEqual(fn.firmwareName({ sw_build_id: "1.0.9", registry_sw_version: "0x00001007" }, pairs), "1.0.9");
  assert.strictEqual(fn.firmwareName(null, pairs), "unknown");
});

const obs = (manufacturer, model, pairs) => ({ manufacturer, model, observations: pairs.map(([reg, sw]) => ({ manufacturer, model, identity: { registry_firmware: reg, sw_build_id: sw } })) });

test("learns a maker's format from every paired scan, and names its other numbers with it", () => {
  const rules = fn.learnFormats([
    obs("SONOFF", "ZBM5-3C-80/86", [["0x00001006", "1.0.6"], ["0x00001100", "1.1.0"]]),
    obs("SONOFF", "MINI-ZBDIM", [["0x00001007", "1.0.7"]]),
    obs("Repenic Ltd.", "RS-R03AZG", [["0x00000017", "1.0.5"]]),
  ]);
  assert.deepStrictEqual(Object.keys(rules), ["sonoff"]);
  assert.strictEqual(rules.sonoff.format, "nibble.nibble.byte");
  assert.strictEqual(rules.sonoff.pairs, 3);
  fn.useFormats(rules);
  assert.strictEqual(fn.formatName("SONOFF", 0x1100), "1.1.0");
  assert.strictEqual(fn.formatName("SONOFF", 0x2103), "2.1.3");
  assert.strictEqual(fn.formatName("IKEA of Sweden", 0x23086631), null);
  // Filing stays evidence-only.
  const pairs = fn.pairsFromObservations([{ manufacturer: "SONOFF", identity: {} }]);
  assert.strictEqual(fn.firmwareName("0x00001100", pairs), "0x00001100");
  fn.useFormats({});
});

test("no rule from too few pairs, one model, or one pair that doesn't fit", () => {
  assert.deepStrictEqual(fn.learnFormats([obs("SONOFF", "A", [["0x00001006", "1.0.6"], ["0x00001100", "1.1.0"]])]), {});
  assert.deepStrictEqual(fn.learnFormats([obs("SONOFF", "A", [["0x00001006", "1.0.6"]]), obs("SONOFF", "B", [["0x00001100", "1.1.0"]])]), {});
  assert.deepStrictEqual(
    fn.learnFormats([obs("SONOFF", "A", [["0x00001006", "1.0.6"], ["0x00001100", "1.1.0"]]), obs("SONOFF", "B", [["0x00000017", "1.0.5"]])]),
    {}
  );
});
