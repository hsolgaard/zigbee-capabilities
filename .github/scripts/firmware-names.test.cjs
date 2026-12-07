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
