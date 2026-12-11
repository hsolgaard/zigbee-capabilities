"use strict";
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const rs = require("./repeat-scans.cjs");

const real = require(path.join(__dirname, "fixtures", "repeat-3rss009z.json"));
const clone = (o) => JSON.parse(JSON.stringify(o));
const scan = (home, fw, issue, at, attrs, extra = {}) => ({
  schema: 2,
  model: "M1",
  installation_id: home,
  identity: { sw_build_id: fw },
  endpoints: [{ endpoint: { id: 1 }, scanned: true, clusters: { "0x0006": { name: "On/Off", commands_received: [], commands_received_confirmed: false, commands_generated: [], attributes_confirmed: attrs.map((id) => ({ id, name: `a${id}` })) } } }],
  provenance: { submitted_at: at, source_issue: issue },
  ...extra,
});
const H1 = "5a1a83f97ab688fc";
const H2 = "699535ec27245636";

test("three scans from one home on one firmware fold into one, keeping every attribute any of them confirmed", () => {
  const folded = rs.foldRepeats(real.observations);
  assert.strictEqual(folded.length, 1);
  assert.strictEqual(folded[0].provenance.source_issue, 756);
  assert.deepStrictEqual(folded[0].provenance.repeat_issues, [791, 816]);
  const counts = (o) => o.endpoints.map((ep) => Object.values(ep.clusters || {}).reduce((n, c) => n + (c.attributes_confirmed || []).length, 0));
  const most = real.observations.map(counts).reduce((m, c) => c.map((v, i) => Math.max(v, m[i] || 0)), []);
  counts(folded[0]).forEach((v, i) => assert.ok(v >= most[i]));
});

test("different homes, firmware or models stay separate; scans without a home are never folded", () => {
  const log = [
    scan(H1, "1.0", 1, "2026-12-01T00:00:00Z", [0]),
    scan(H2, "1.0", 2, "2026-12-01T00:01:00Z", [0]),
    scan(H1, "1.1", 3, "2026-12-01T00:02:00Z", [0]),
    { ...scan(H1, "1.0", 4, "2026-12-01T00:03:00Z", [0]), model: "M2" },
    { ...scan(H1, "1.0", 5, "2026-12-01T00:04:00Z", [0]), installation_id: undefined },
    { ...scan(H1, "1.0", 6, "2026-12-01T00:05:00Z", [0]), installation_id: undefined },
  ];
  assert.strictEqual(rs.foldRepeats(log).length, 6);
});

test("a repeat that confirms nothing new adds nothing", () => {
  const r = rs.addScan([scan(H1, "1.0", 10, "2026-12-01T00:00:00Z", [0, 1])], scan(H1, "1.0", 11, "2026-12-02T00:00:00Z", [1]));
  assert.strictEqual(r.added, true);
  assert.strictEqual(r.addsNothing, true);
  assert.strictEqual(r.repeatOf, 10);
  assert.strictEqual(r.observations.length, 1);
  assert.strictEqual(r.observations[0].provenance.repeat_issues, undefined);
});

test("a repeat that confirms more is folded in, and takes the newest bindings", () => {
  const r = rs.addScan(
    [scan(H1, "1.0", 10, "2026-12-01T00:00:00Z", [0], { observed: { bindings: { count: 0 } } })],
    scan(H1, "1.0", 11, "2026-12-02T00:00:00Z", [0, 5], { observed: { bindings: { count: 2 } } })
  );
  assert.strictEqual(r.addsNothing, false);
  const o = r.observations[0];
  assert.deepStrictEqual(o.endpoints[0].clusters["0x0006"].attributes_confirmed.map((a) => a.id), [0, 5]);
  assert.strictEqual(o.observed.bindings.count, 2);
  assert.strictEqual(o.provenance.source_issue, 10);
  assert.deepStrictEqual(o.provenance.repeat_issues, [11]);
});

test("a command seen as present in any scan is present; a confirmed command list wins over an unconfirmed one", () => {
  const a = scan(H1, "1.0", 1, "2026-12-01T00:00:00Z", []);
  const b = clone(a);
  b.provenance = { submitted_at: "2026-12-02T00:00:00Z", source_issue: 2 };
  b.endpoints[0].clusters["0x0006"].commands_received_confirmed = true;
  b.endpoints[0].clusters["0x0006"].commands_received = [{ id: 0, name: "off", present: true }, { id: 2, name: "toggle", present: false }];
  const c = clone(b);
  c.provenance = { submitted_at: "2026-12-03T00:00:00Z", source_issue: 3 };
  c.endpoints[0].clusters["0x0006"].commands_received = [{ id: 0, name: "off", present: false }, { id: 2, name: "toggle", present: true }];
  const [o] = rs.foldRepeats([a, b, c]);
  const cl = o.endpoints[0].clusters["0x0006"];
  assert.strictEqual(cl.commands_received_confirmed, true);
  assert.deepStrictEqual(cl.commands_received.map((r) => r.present), [true, true]);
});

test("folding is stable: folding a folded log changes nothing", () => {
  const once = rs.foldRepeats(real.observations);
  assert.deepStrictEqual(rs.foldRepeats(once), once);
});

test("Zigbee2MQTT's own version is never filed as a device's firmware", () => {
  const ctx = require("./context.cjs");
  const o = { identity: { sw_build_id: null, registry_firmware: "Zigbee2MQTT 2.14.4" } };
  assert.strictEqual(ctx.cleanScanFirmware(o), true);
  assert.strictEqual(o.identity.registry_firmware, null);
  const real = { identity: { registry_firmware: "0x00001007" } };
  assert.strictEqual(ctx.cleanScanFirmware(real), false);
  assert.strictEqual(real.identity.registry_firmware, "0x00001007");
  assert.strictEqual(ctx.realFirmware("zigbee2mqtt 2.0.0"), null);
  const br = require("./binding-reports.cjs");
  assert.strictEqual(typeof br.validate, "function");
  const da = require("./device-answers.cjs");
  assert.ok(da);
});
