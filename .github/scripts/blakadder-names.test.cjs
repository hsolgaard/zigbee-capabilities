"use strict";
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const b = require("./blakadder-names.cjs");
const src = b.load(path.join(__dirname, "fixtures", "blakadder"));

test("a Tuya-style device is named by its manufacturer code and model, with the brand", () => {
  assert.strictEqual(b.nameFor(src, "_TZ3000_aaaa1111", "TS011F"), "Nous Smart ZigBee Socket");
  assert.strictEqual(b.nameFor(src, "_TZ3000_aaaa1111", "TS0601"), null);
  assert.strictEqual(b.nameFor(src, "_TZ3000_zzzz9999", "TS011F"), null);
});

test("'Tuya' isn't repeated as a brand, and a device that couldn't read its model goes by its code", () => {
  assert.strictEqual(b.nameFor(src, "_TZ3210_bbbb2222", "TS0503B"), "RGB LED Controller");
  assert.strictEqual(b.nameFor(src, "_TZ3210_bbbb2222", "unk_model"), "RGB LED Controller");
});

test("one code sold as more than one product lists them", () => {
  assert.strictEqual(b.nameFor(src, "_TZ3210_cccc3333", "TS0505B"), "Moes Bulb E27 / Moes Bulb GU10");
});

test("a plain model is only named when the brand matches the maker; Tuya's shared codes never are", () => {
  assert.strictEqual(b.nameFor(src, "SONOFF", "TH01"), "Sonoff Temperature Sensor");
  assert.strictEqual(b.nameFor(src, "eWeLink", "TH01"), null);
  assert.strictEqual(b.nameFor(src, "Nous", "TS011F"), null);
});

test("no list on disk means no names, not an error", () => {
  const none = b.load("/nonexistent");
  assert.strictEqual(b.nameFor(none, "_TZ3000_aaaa1111", "TS011F"), null);
});
