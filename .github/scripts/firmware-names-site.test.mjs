// The device page shows one row per firmware version, even when results
// were filed under Home Assistant's number and the device's name (UAT 34).
import test from "node:test";
import assert from "node:assert/strict";
import { byFirmwareName, addUpResults } from "../../docs/uat/firmware-updates.js";

const nameOf = (f) => ({ "0x00001100": "1.1.0", "0x00001101": "1.1.1" })[f] || f;

test("numbers become names", () => {
  assert.deepEqual(byFirmwareName({ "0x00001101": { works: 8 } }, nameOf), { "1.1.1": { works: 8 } });
});

test("a number and its name are added up into one", () => {
  const out = byFirmwareName({ "0x00001100": { accepted: 21, works: { yes: 20, some: 1 }, homes: 1 }, "1.1.0": { accepted: 2, works: { yes: 2 }, homes: 1 } }, nameOf);
  assert.deepEqual(Object.keys(out), ["1.1.0"]);
  assert.equal(out["1.1.0"].accepted, 23);
  assert.deepEqual(out["1.1.0"].works, { yes: 22, some: 1 });
  assert.equal(out["1.1.0"].homes, 1);
});

test("a number with no known name stays as it is", () => {
  assert.deepEqual(byFirmwareName({ "0x00009999": { works: 1 } }, nameOf), { "0x00009999": { works: 1 } });
  assert.deepEqual(byFirmwareName({ "0x00001100": { works: 1 } }, null), { "0x00001100": { works: 1 } });
});

test("averages aren't added up", () => {
  assert.equal(addUpResults({ rating_average: 4 }, { rating_average: 3 }).rating_average, 4);
});
