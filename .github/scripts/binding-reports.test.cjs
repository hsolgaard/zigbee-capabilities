"use strict";
const test = require("node:test");
const assert = require("node:assert");
const br = require("./binding-reports.cjs");

const binding = (over = {}) => ({
  report_id: "0123456789abcdef",
  mode: "direct",
  source: { manufacturer: "SONOFF", model: "ZBM5-3C-80/86", firmware: { sw_build_id: "1.0.6", registry_sw_version: "0x00001006" }, endpoint: 1 },
  target: { manufacturer: "SONOFF", model: "ZBMINIR2", firmware: { registry_sw_version: "0x00001008" }, endpoint: 1 },
  clusters: ["0x0006"],
  accepted: "accepted",
  works: "yes",
  seen: { presses: 10, followed: 9, missed: 1 },
  ...over,
});
const report = (bindings, home = "00ff00ff00ff00ff", at = "2026-12-08T10:00:00Z") => ({
  kind: "binding_report",
  installation_id: home,
  bindings,
  provenance: { submitted_at: at },
});

test("validate keeps known fields and refuses bad ones", () => {
  const { record, errors } = br.validate({ ...report([binding({ source: { ...binding().source, ieee: "aa:bb" }, extra: 1 })]), card_version: "1.17.0" });
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(record.installation_id, "00ff00ff00ff00ff");
  assert.ok(!JSON.stringify(record).includes("aa:bb"));
  assert.ok(!("extra" in record.bindings[0]));
  assert.ok(br.validate(report([binding({ report_id: "x" })])).errors.length);
  assert.ok(br.validate(report([binding({ clusters: ["nope"] })])).errors.length);
  assert.strictEqual(br.validate(report([binding({ accepted: "refused", works: "yes" })])).record.bindings[0].works, null);
});

test("counts both ends, by firmware, with homes", () => {
  const events = [
    ...br.eventsFromReport(br.validate(report([binding()])).record),
    ...br.eventsFromReport(br.validate(report([binding({ report_id: "1111111111111111", works: "no" })], "1111111111111111")).record),
  ].map((e) => ({ ...e, at: "2026-12-08" }));
  const s = br.summarise(events);
  const src = s["sonoff/zbm5-3c-80-86"].binding.direct;
  assert.strictEqual(src.accepted, 2);
  assert.deepStrictEqual(src.works, { yes: 1, some: 0, no: 1, not_sure: 0 });
  assert.strictEqual(src.homes, 2);
  assert.strictEqual(src.by_firmware["1.0.6"].accepted, 2);
  const p = src.partners["sonoff/zbminir2"];
  assert.strictEqual(p.model, "ZBMINIR2");
  assert.strictEqual(p.reports, 2);
  assert.deepStrictEqual(p.works, { yes: 1, some: 0, no: 1, not_sure: 0 });
  const tgt = s["sonoff/zbminir2"].controlled_by.direct;
  assert.strictEqual(tgt.reports, 2);
  assert.strictEqual(tgt.by_firmware["0x00001008"].works.yes, 1);
  assert.deepStrictEqual(Object.keys(tgt.partners), ["sonoff/zbm5-3c-80-86"]);
  assert.strictEqual(tgt.seen.presses, 20);
});

test("a binding shared again replaces its earlier report", () => {
  const a = br.eventsFromReport(br.validate(report([binding({ works: "not_sure" })], undefined, "2026-12-01")).record);
  const b = br.eventsFromReport(br.validate(report([binding({ works: "yes" })], undefined, "2026-12-08")).record);
  const s = br.summarise([...a, ...b]);
  const src = s["sonoff/zbm5-3c-80-86"].binding.direct;
  assert.strictEqual(src.reports, 1);
  assert.strictEqual(src.works.yes, 1);
  assert.strictEqual(src.works.not_sure, 0);
});

test("old behaviour reports count for the source", () => {
  const e = br.eventFromBehaviourReport(
    { behaviour: "group_binding", result: "stored_ignored", manufacturer: "IKEA of Sweden", model: "TRADFRI on/off switch", firmware: { sw_build_id: null, registry_sw_version: "0x22010631" }, clusters: ["0x0006"], provenance: { source_issue: 5 } },
    0
  );
  const s = br.summarise([e]);
  const g = s["ikea-of-sweden/tradfri-on-off-switch"].binding.group;
  assert.strictEqual(g.accepted, 1);
  assert.strictEqual(g.works.no, 1);
  assert.strictEqual(g.by_firmware["0x22010631"].accepted, 1);
});

test("group bindings count each member model once", () => {
  const g = binding({ mode: "group", target: { group_members: [{ manufacturer: "IKEA of Sweden", model: "TRADFRI bulb", firmware: {}, count: 3 }, { manufacturer: "SONOFF", model: "ZBMINIR2", firmware: {}, count: 1 }], member_count: 4 } });
  const s = br.summarise(br.eventsFromReport(br.validate(report([g])).record));
  assert.strictEqual(s["ikea-of-sweden/tradfri-bulb"].controlled_by.group.reports, 1);
  assert.strictEqual(s["sonoff/zbminir2"].controlled_by.group.reports, 1);
  assert.deepStrictEqual(Object.keys(s["sonoff/zbm5-3c-80-86"].binding.group.partners).sort(), ["ikea-of-sweden/tradfri-bulb", "sonoff/zbminir2"]);
});

test("firmware is named by the scans' pairing, so a version isn't counted under two names", () => {
  const ev = br.eventsFromReport(br.validate(report([binding()])).record);
  const s = br.summarise(ev, { pairsByKey: { "sonoff/zbminir2": new Map([[0x1008, "1.0.8"]]) } });
  assert.deepStrictEqual(Object.keys(s["sonoff/zbminir2"].controlled_by.direct.by_firmware), ["1.0.8"]);
});

test("pairs: one entry per source, target and mode, with firmware on both sides", () => {
  const ev = [
    ...br.eventsFromReport(br.validate(report([binding()])).record),
    ...br.eventsFromReport(br.validate(report([binding({ report_id: "1111111111111111", works: "some" })], "1111222233334444")).record),
    ...br.eventsFromReport(br.validate(report([binding({ report_id: "2222222222222222", mode: "group", target: { group_members: [{ manufacturer: "IKEA of Sweden", model: "TRADFRI bulb", firmware: {}, count: 2 }, { manufacturer: "SONOFF", model: "ZBMINIR2", firmware: {} }], member_count: 3 } })])).record),
  ];
  const { pairs } = br.pairs(ev, { pairsByKey: { "sonoff/zbminir2": new Map([[0x1008, "1.0.8"]]) } });
  const direct = pairs.filter((p) => p.mode === "direct");
  assert.strictEqual(direct.length, 1);
  assert.strictEqual(direct[0].reports, 2);
  assert.strictEqual(direct[0].homes, 2);
  assert.deepStrictEqual(direct[0].works, { yes: 1, some: 1, no: 0, not_sure: 0 });
  assert.strictEqual(direct[0].seen.followed, 18);
  assert.deepStrictEqual(Object.keys(direct[0].by_firmware), ["1.0.6|1.0.8"]);
  assert.strictEqual(direct[0].source.key, "sonoff/zbm5-3c-80-86");
  const group = pairs.filter((p) => p.mode === "group").map((p) => p.target.model).sort();
  assert.deepStrictEqual(group, ["TRADFRI bulb", "ZBMINIR2"]);
});

test("pairs: a shared-again binding replaces the earlier one", () => {
  const ev = [
    ...br.eventsFromReport(br.validate(report([binding({ works: "no" })], undefined, "2026-12-01T00:00:00Z")).record),
    ...br.eventsFromReport(br.validate(report([binding({ works: "yes" })], undefined, "2026-12-08T00:00:00Z")).record),
  ];
  const { pairs } = br.pairs(ev);
  assert.strictEqual(pairs.length, 1);
  assert.deepStrictEqual(pairs[0].works, { yes: 1, some: 0, no: 0, not_sure: 0 });
});

const withSetup = (detach, home) => ({
  ...report(
    [
      binding({
        report_id: home.slice(0, 16),
        works: detach === "on" ? "yes" : "no",
        source: {
          ...binding().source,
          quirk: { name: "zbm5", builtin: true },
          settings: [
            { key: "detach_relay_1", label: "Detach relay 1", kind: "on_off", value: detach },
            { key: "bad key!", label: "x", kind: "on_off", value: "on" },
            { key: "notes", label: "Notes", kind: "text", value: "my kitchen" },
          ],
        },
      }),
    ],
    home
  ),
  schema: 2,
});

test("schema 2: each end's setup is kept, cleaned, and counted by setting value and quirk", () => {
  const { record, errors } = br.validate(withSetup("on", "aaaaaaaaaaaaaaaa"));
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(record.schema, 2);
  assert.deepStrictEqual(record.bindings[0].source.settings, [{ key: "detach_relay_1", label: "Detach relay 1", kind: "on_off", value: "on" }]);
  assert.deepStrictEqual(record.bindings[0].source.quirk, { name: "zbm5", builtin: true });
  const events = ["on:aaaaaaaaaaaaaaaa", "on:bbbbbbbbbbbbbbbb", "off:cccccccccccccccc"].flatMap((x) => {
    const [v, h] = x.split(":");
    return br.eventsFromReport(br.validate(withSetup(v, h)).record);
  });
  const b = br.summarise(events)["sonoff/zbm5-3c-80-86"].binding.direct;
  assert.strictEqual(b.by_setting.detach_relay_1.label, "Detach relay 1");
  assert.deepStrictEqual(b.by_setting.detach_relay_1.values.on.works, { yes: 2, some: 0, no: 0, not_sure: 0 });
  assert.strictEqual(b.by_setting.detach_relay_1.values.on.homes, 2);
  assert.strictEqual(b.by_setting.detach_relay_1.values.off.works.no, 1);
  assert.deepStrictEqual(b.by_setting.detach_relay_1.quirks, { zbm5: 3 });
  assert.strictEqual(b.by_quirk.zbm5.reports, 3);
  assert.strictEqual(b.by_quirk.zbm5.builtin, true);
});

test("a binding shared again as withdrawn is removed", () => {
  const ev = [
    ...br.eventsFromReport(br.validate(report([binding({ works: "no" })], undefined, "2026-12-01T00:00:00Z")).record),
    ...br.eventsFromReport(br.validate(report([binding({ withdrawn: true })], undefined, "2026-12-09T00:00:00Z")).record),
  ];
  assert.strictEqual(br.validate(report([binding({ withdrawn: true })])).record.bindings[0].works, null);
  assert.deepStrictEqual(br.summarise(ev), {});
  assert.deepStrictEqual(br.pairs(ev).pairs, []);
});

test("schema 3: settings keep their endpoint, and a binding counts its own endpoint's setting", () => {
  const src = (ep) => ({
    ...binding().source,
    endpoint: ep,
    quirk: { name: "zbm5", builtin: null },
    settings: [
      { key: "detach_relay_id", label: "Detach relay 1", kind: "on_off", value: "on", endpoint: 1 },
      { key: "detach_relay_id", label: "Detach relay 2", kind: "on_off", value: "off", endpoint: 2 },
      { key: "detach_relay_id", label: "Detach relay 2", kind: "on_off", value: "on", endpoint: 2 },
    ],
  });
  const r = { ...report([binding({ report_id: "1111111111111111", source: src(1) }), binding({ report_id: "2222222222222222", source: src(2), works: "no" })]), schema: 3 };
  const { record, errors } = br.validate(r);
  assert.deepStrictEqual(errors, []);
  assert.strictEqual(record.schema, 3);
  assert.strictEqual(record.bindings[0].source.settings.length, 2);
  const b = br.summarise(br.eventsFromReport(record))["sonoff/zbm5-3c-80-86"].binding.direct;
  assert.strictEqual(b.by_setting.detach_relay_id.label, "Detach relay");
  assert.strictEqual(b.by_setting.detach_relay_id.values.on.works.yes, 1);
  assert.strictEqual(b.by_setting.detach_relay_id.values.off.works.no, 1);
});

test("pairs: each pair records both ends' quirk and settings, its endpoints and systems", () => {
  const src = (value, ep) => ({
    ...binding().source,
    endpoint: ep,
    quirk: { name: "zbm5", builtin: true },
    settings: [
      { key: "detach_relay", label: "Detach relay 3", kind: "on_off", value, endpoint: 3 },
      { key: "detach_relay", label: "Detach relay 1", kind: "on_off", value: "off", endpoint: 1 },
    ],
  });
  const tgt = { ...binding().target, quirk: { name: "zbminir2", builtin: true }, settings: [{ key: "detach_relay", label: "Detach relay", kind: "on_off", value: "off" }] };
  const r1 = { ...report([binding({ report_id: "aaaaaaaaaaaaaaa1", source: src("on", 3), target: tgt })], "00000000000000a1"), environment: { system: "zha" } };
  const r2 = { ...report([binding({ report_id: "aaaaaaaaaaaaaaa2", source: src("off", 3), target: tgt, works: "no" })], "00000000000000a2"), environment: { system: "zha" } };
  const ev = [r1, r2].flatMap((r) => br.eventsFromReport(br.validate(r).record));
  const [p] = br.pairs(ev).pairs;
  const dr = p.setup.source.by_setting.detach_relay;
  assert.strictEqual(dr.label, "Detach relay");
  assert.strictEqual(dr.values.on.works.yes, 1);
  assert.strictEqual(dr.values.off.works.no, 1);
  assert.strictEqual(dr.values.on.homes, 1);
  assert.strictEqual(p.setup.source.by_quirk.zbm5.reports, 2);
  assert.strictEqual(p.setup.target.by_setting.detach_relay.values.off.reports, 2);
  assert.deepStrictEqual(p.endpoints, { "3|1": 2 });
  assert.deepStrictEqual(p.systems, { zha: 2 });
});

test("pairs and summaries count a model reported under another name as one device", () => {
  br.setAliases({ "ikea-of-sweden/rodret-wireless-dimmer": "ikea-of-sweden/rodret-dimmer" });
  try {
    const mk = (model, id) =>
      report([binding({ report_id: id, source: { ...binding().source, manufacturer: "IKEA of Sweden", model } })], "00000000000000b1");
    const ev = [mk("RODRET Dimmer", "bbbbbbbbbbbbbbb1"), mk("RODRET wireless dimmer", "bbbbbbbbbbbbbbb2")].flatMap((r) => br.eventsFromReport(br.validate(r).record));
    const ps = br.pairs(ev).pairs;
    assert.strictEqual(ps.length, 1);
    assert.strictEqual(ps[0].source.key, "ikea-of-sweden/rodret-dimmer");
    assert.strictEqual(ps[0].reports, 2);
    const sum = br.summarise(ev);
    assert.ok(sum["ikea-of-sweden/rodret-dimmer"]);
    assert.ok(!sum["ikea-of-sweden/rodret-wireless-dimmer"]);
  } finally {
    br.setAliases({});
  }
});

test("home tags are a short one-way hash of the installation ID", () => {
  const { homeTag } = require("./binding-reports.cjs");
  assert.equal(homeTag("0123456789abcdef"), require("crypto").createHash("sha256").update("0123456789abcdef").digest("hex").slice(0, 12));
  assert.match(homeTag("x"), /^[0-9a-f]{12}$/);
});

test("purpose: control if any control cluster, technical if only Identify and the like (UAT 29)", () => {
  const { purposeOf } = require("./binding-purpose.cjs");
  assert.equal(purposeOf(["0x0003"]), "technical");
  assert.equal(purposeOf(["0x0003", "0x0006"]), "control");
  assert.equal(purposeOf(["0x0202"]), "control");
  assert.equal(purposeOf(["0xfc12"]), "unknown");
  assert.equal(purposeOf(["0x0402"]), "reporting");
  assert.equal(purposeOf([]), "control");
});

test("an Identify-only binding answered 'works' is kept as accepted, never as working (UAT 29)", () => {
  const lib = require("./binding-reports.cjs");
  const end = (model) => ({ manufacturer: "Acme", model, firmware: {}, endpoint: 1 });
  const r = (rid, clusters, home) => ({ installation_id: home, provenance: {}, environment: { system: "zha" }, bindings: [{ report_id: rid, mode: "direct", source: end("SENSOR"), target: end("LIGHT"), clusters, accepted: "accepted", works: "yes" }] });
  const events = [...lib.eventsFromReport(r("aaaaaaaaaaaaaaa1", ["0x0003"], "h1")), ...lib.eventsFromReport(r("aaaaaaaaaaaaaaa2", ["0x0003", "0x0006"], "h1"))];
  assert.equal(events[0].works, null);
  assert.equal(events[0].works_reported, "yes");
  assert.equal(events[1].works, "yes");
  const P = lib.pairs([events[0]]);
  assert.equal(P.pairs.length, 0, "not in Works together");
  assert.equal(P.technical_pairs.length, 1);
  assert.deepEqual(P.technical_pairs[0].clusters, ["0x0003"]);
  const S = lib.summarise([events[0]]);
  assert.equal(S["acme/sensor"].binding, undefined, "no binding result on the device");
  assert.equal(S["acme/sensor"].technical.accepted, 1);
  assert.equal(lib.pairs(events).pairs.length, 1, "the mixed binding still counts, as control");
});

test("a technical binding can be shared without a works answer", () => {
  const lib = require("./binding-reports.cjs");
  const end = { manufacturer: "Acme", model: "S", firmware: {}, endpoint: 1 };
  const v = lib.validate({ kind: "binding_report", schema: 3, installation_id: "0123456789abcdef", bindings: [{ report_id: "0123456789abcdef", mode: "direct", source: end, target: { ...end, model: "T" }, clusters: ["0x0003"], accepted: "accepted", works: null, how: "existing" }] });
  assert.deepEqual(v.errors || [], []);
  assert.equal((v.record || v).bindings[0].works, null);
});

// UAT 32
const withEnv = (r, coord = "Home Assistant Connect ZBT-2", system = "zha", issue = 1) => ({ ...r, environment: { system, coordinator: { model: coord } }, provenance: { ...r.provenance, source_issue: issue } });
const three = (prefix) => ["ZBMINIR2", "MINI-ZB2GS", "MINI-ZBDIM"].map((m, i) => binding({ report_id: `${prefix}${i}`.padEnd(16, "0"), target: { manufacturer: "SONOFF", model: m, firmware: { registry_sw_version: "0x1" }, endpoint: 1 } }));

test("the same bindings shared under a second installation ID count as one home (UAT 32)", () => {
  const a = withEnv(report(three("a"), "aaaaaaaaaaaaaaaa", "2026-12-10T10:00:00Z"), undefined, undefined, 748);
  const b = withEnv(report([...three("b"), binding({ report_id: "bbbbbbbbbbbbbbb9", source: { ...binding().source, model: "ZBM5-2C-80/86" } })], "bbbbbbbbbbbbbbbb", "2026-12-22T10:00:00Z"), undefined, undefined, 1219);
  const same = br.sameHomes([a, b]);
  assert.deepStrictEqual(same, { bbbbbbbbbbbbbbbb: "aaaaaaaaaaaaaaaa" });
  const homeOf = (id) => same[id] || id;
  const { pairs } = br.pairs([a, b].flatMap((r) => br.eventsFromReport(r, { homeOf })));
  const p = pairs.find((x) => x.target.model === "ZBMINIR2");
  assert.strictEqual(p.homes, 1);
  // Both IDs' tags kept, so either recognises its own result.
  assert.deepStrictEqual(p.home_tags, [br.homeTag("aaaaaaaaaaaaaaaa"), br.homeTag("bbbbbbbbbbbbbbbb")].sort());
});

test("different homes stay different: other coordinator, other firmware or settings, or too little in common", () => {
  const a = withEnv(report(three("a"), "aaaaaaaaaaaaaaaa"));
  assert.deepStrictEqual(br.sameHomes([a, withEnv(report(three("b"), "bbbbbbbbbbbbbbbb"), "Sonoff Dongle Plus MG24")]), {});
  const otherFw = three("b").map((x) => ({ ...x, source: { ...x.source, firmware: { registry_sw_version: "0x00001100" } } }));
  assert.deepStrictEqual(br.sameHomes([a, withEnv(report(otherFw, "bbbbbbbbbbbbbbbb"))]), {});
  const otherSetting = three("b").map((x) => ({ ...x, target: { ...x.target, settings: [{ key: "detach_relay", value: true }] } }));
  assert.deepStrictEqual(br.sameHomes([a, withEnv(report(otherSetting, "bbbbbbbbbbbbbbbb"))]), {});
  // Two in common is not enough.
  assert.deepStrictEqual(br.sameHomes([withEnv(report(three("a").slice(0, 2), "aaaaaaaaaaaaaaaa")), withEnv(report(three("b").slice(0, 2), "bbbbbbbbbbbbbbbb"))]), {});
  // Three in common out of many more is not enough either.
  const many = Array.from({ length: 10 }, (_, i) => binding({ report_id: `c${i}`.padEnd(16, "0"), target: { manufacturer: "IKEA", model: `M${i}`, firmware: {}, endpoint: 1 } }));
  assert.deepStrictEqual(br.sameHomes([withEnv(report([...three("a"), ...many], "aaaaaaaaaaaaaaaa")), withEnv(report([...three("b"), ...many.map((x, i) => ({ ...x, report_id: `d${i}`.padEnd(16, "0"), target: { ...x.target, model: `N${i}` } }))], "bbbbbbbbbbbbbbbb"))]), {});
});

test("separate working bindings of a pair in one home are counted; the same binding shared again is not (UAT 32)", () => {
  const two = [binding({ report_id: "1000000000000000" }), binding({ report_id: "2000000000000000" }), binding({ report_id: "3000000000000000", works: "no" })];
  const first = withEnv(report(two), undefined, undefined, 10);
  const again = withEnv(report([binding({ report_id: "1000000000000000" })], undefined, "2026-12-09T10:00:00Z"), undefined, undefined, 11);
  const { pairs } = br.pairs([first, again].flatMap((r) => br.eventsFromReport(r)));
  assert.strictEqual(pairs[0].separate_working, 2);
  const { pairs: p2 } = br.pairs(br.eventsFromReport(first));
  assert.strictEqual(p2[0].separate_working, 2);
  // Not added up across two IDs of one home.
  const otherId = withEnv(report([binding({ report_id: "4000000000000000" })], "1111111111111111"), undefined, undefined, 12);
  const same = { "1111111111111111": "00ff00ff00ff00ff" };
  const { pairs: p3 } = br.pairs([first, otherId].flatMap((r) => br.eventsFromReport(r, { homeOf: (id) => same[id] || id })));
  assert.strictEqual(p3[0].separate_working, 2);
  assert.strictEqual(p3[0].homes, 1);
});
