// node --test .github/scripts/
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const ki = require("./known-issues.cjs");

const br = (behaviour, result, fw, extra = {}) => ({
  kind: "behaviour_report", behaviour, result, endpoint: 1, clusters: ["0x0006"],
  firmware: { registry_sw_version: fw }, provenance: { source_issue: extra.issue || 1 }, ...extra,
});
const caps = (out, fw = "1.0.0", inC = ["0x0000"]) => ({ "1|fw": { endpoint: 1, firmware: fw, in_clusters: inC, out_clusters: out } });

test("orders dotted, hex and plain numbers, but never mixed", () => {
  assert.deepStrictEqual(ki.orderFirmware(["1.10.0", "1.2.0", "1.9.3"]), ["1.2.0", "1.9.3", "1.10.0"]);
  assert.deepStrictEqual(ki.orderFirmware(["0x00001008", "0x00001004"]), ["0x00001004", "0x00001008"]);
  assert.strictEqual(ki.orderFirmware(["1.0.6", "0x00001006"]), null);
  assert.strictEqual(ki.orderFirmware(["SW Release", "1.0.0"]), null);
});

test("fixed in: an issue on old firmware and a good result on newer firmware", () => {
  const s = ki.firmwareStory({ "0x01": { bad: 1, good: 0 }, "0x02": { bad: 0, good: 2 } });
  assert.deepStrictEqual(s.fixed_in, { firmware: "0x02", reports: 2 });
  assert.strictEqual(s.broke_in, null);
});

test("broke in: good on old firmware, the issue on newer firmware", () => {
  const s = ki.firmwareStory({ "1.0.0": { bad: 0, good: 1 }, "1.1.0": { bad: 1, good: 0 } });
  assert.deepStrictEqual(s.broke_in, { firmware: "1.1.0", reports: 1 });
  assert.deepStrictEqual(s.worked_on, { firmware: "1.0.0", reports: 1 });
  assert.strictEqual(s.fixed_in, null);
});

test("newer firmware nobody has checked is listed, not assumed fixed", () => {
  const s = ki.firmwareStory({ "1.0.6": { bad: 1, good: 0 } }, ["1.0.6", "1.0.7", "0x00001006"]);
  assert.deepStrictEqual(s.newer_untested, ["1.0.7"]);
  assert.strictEqual(s.fixed_in, null);
});

test("firmware that can't be ordered: only says where the result differed", () => {
  const s = ki.firmwareStory({ "R880_#162": { bad: 1, good: 0 }, "SW Release": { bad: 0, good: 1 } });
  assert.strictEqual(s.ordered, false);
  assert.deepStrictEqual(s.different_on, ["SW Release"]);
  assert.strictEqual(s.fixed_in, null);
});

test("mixed results on one firmware are called out", () => {
  const s = ki.firmwareStory({ "0x01": { bad: 1, good: 1 } });
  assert.deepStrictEqual(s.mixed, ["0x01"]);
});

test("binding tests: declared output vs not declared vs no scan", () => {
  const out = ki.build({
    devices: [
      { key: "a/declared", file: { observations: [{}], capabilities: caps(["0x0006"]), behaviour_reports: [br("group_binding", "stored_ignored", "0x01")] } },
      { key: "a/undeclared", file: { observations: [{}], capabilities: caps([]), behaviour_reports: [br("group_binding", "rejected", "0x01")] } },
      { key: "a/unscanned", file: { behaviour_reports: [br("direct_binding", "stored_ignored", "0x01")] } },
      { key: "a/fine", file: { behaviour_reports: [br("direct_binding", "works", "0x01")] } },
    ],
  });
  assert.strictEqual(out.devices["a/declared"].issues[0].kind, "contradicts_declaration");
  assert.strictEqual(out.devices["a/declared"].issues[0].title, "Group binding accepted but ignored");
  assert.strictEqual(out.devices["a/undeclared"].issues[0].kind, "not_supported");
  assert.strictEqual(out.devices["a/undeclared"].issues[0].title, "Group binding refused");
  assert.strictEqual(out.devices["a/unscanned"].issues[0].kind, "not_scanned");
  assert.strictEqual(out.devices["a/fine"], undefined);
});

test("two reports make an issue confirmed; evidence lists the issues", () => {
  const out = ki.build({
    devices: [{ key: "a/b", file: { behaviour_reports: [br("group_binding", "stored_ignored", "0x01", { issue: 7 }), br("group_binding", "stored_ignored", "0x01", { issue: 3 })] } }],
  });
  const i = out.devices["a/b"].issues[0];
  assert.strictEqual(i.reports, 2);
  assert.strictEqual(i.confirmed, true);
  assert.deepStrictEqual(i.evidence, [3, 7]);
});

test("device answers: only problem answers make an issue, with fixed in from later answers", () => {
  const questions = { questions: [{ id: "stays_connected", text: "Does it stay connected?", answers: [{ id: "always", label: "Always" }, { id: "drops_often", label: "Drops off often" }] }] };
  const ans = (v, fw) => ({ kind: "device_answers", firmware: { registry_sw_version: fw }, answers: { stays_connected: v, pairing: "several_tries" } });
  const out = ki.build({ devices: [{ key: "a/b", file: { device_answers: [ans("drops_often", "0x10"), ans("always", "0x20")] } }], questions });
  const issues = out.devices["a/b"].issues;
  assert.strictEqual(issues.length, 1);
  assert.strictEqual(issues[0].title, "Does it stay connected? Drops off often");
  assert.deepStrictEqual(issues[0].fixed_in, { firmware: "0x20", reports: 1 });
});

test("update server in a mains device's signature, not in a coordinator or battery device", () => {
  const mk = (inC) => ({ observations: [{}], capabilities: { x: { endpoint: 3, firmware: "1.0.6", in_clusters: inC, out_clusters: [] } } });
  const out = ki.build({
    devices: [
      { key: "s/switch", file: mk(["0x0000", "0x0006", "0x0019"]) },
      { key: "s/dongle", file: mk(["0x0000", "0x000a", "0x0019", "0x0501"]) },
      { key: "s/sensor", file: mk(["0x0000", "0x0001", "0x0019"]) },
    ],
    links: { "s/switch": { "scan:ota_server": [{ label: "report", url: "https://example.org" }] } },
  });
  assert.strictEqual(out.devices["s/switch"].issues[0].id, "scan:ota_server");
  assert.strictEqual(out.devices["s/switch"].issues[0].links[0].label, "report");
  assert.strictEqual(out.devices["s/dongle"], undefined);
  assert.strictEqual(out.devices["s/sensor"], undefined);
});

test("update server fixed when a newer firmware's scan no longer lists it", () => {
  const file = {
    observations: [{}],
    capabilities: {
      a: { endpoint: 3, firmware: "1.0.6", in_clusters: ["0x0006", "0x0019"], out_clusters: [] },
      b: { endpoint: 3, firmware: "1.0.7", in_clusters: ["0x0006"], out_clusters: [] },
    },
  };
  const i = ki.build({ devices: [{ key: "s/switch", file }] }).devices["s/switch"].issues[0];
  assert.deepStrictEqual(i.fixed_in, { firmware: "1.0.7", reports: 1 });
});

test("a standard cluster dropped by newer firmware; infrastructure clusters ignored", () => {
  const file = {
    observations: [{}],
    capabilities: {
      a: { endpoint: 1, firmware: "1.0.0", in_clusters: [], out_clusters: ["0x0006", "0x0008", "0x0021"] },
      b: { endpoint: 1, firmware: "1.1.0", in_clusters: [], out_clusters: ["0x0006"] },
    },
  };
  const issues = ki.build({ devices: [{ key: "x/y", file }] }).devices["x/y"].issues;
  assert.strictEqual(issues.length, 1);
  assert.strictEqual(issues[0].kind, "removed_in_update");
  assert.deepStrictEqual(issues[0].broke_in, { firmware: "1.1.0", reports: 1 });
});

test("network reports: remotes with missed presses", () => {
  const out = ki.build({
    devices: [],
    networkSummary: { remotes: { "IKEA of Sweden|TRADFRI on/off switch": { presses: 963, missed: 57, missed_after_address_change: 6 }, "X|Y": { presses: 5, missed: 0 } } },
  });
  const i = out.devices["ikea-of-sweden/tradfri-on-off-switch"].issues[0];
  assert.match(i.summary, /57 of 963 presses \(6%\)/);
  assert.strictEqual(out.devices["x/y"], undefined);
});
