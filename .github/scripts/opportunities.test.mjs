// Tests for community testing opportunities and statement verification (UAT 26).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { brandOf, compareFw, candidateFirmware, statementStatus, pairOpportunities, firmwareOpportunities, carryCompleted, buildAll, feedFor, TUYA_LABEL } from "./opportunities.mjs";

const require = createRequire(import.meta.url);
const fwNames = require("./firmware-names.cjs");
const RULES = { sonoff: { format: "nibble.nibble.byte" } };
fwNames.useFormats(RULES);

test("brand: Zigbee2MQTT's vendor, except platform names; Tuya codes stay generic", () => {
  assert.equal(brandOf("ewelink/snzb-01p", "eWeLink", { "ewelink/snzb-01p": "SONOFF" }).brand, "SONOFF");
  assert.equal(brandOf("sonoff/dongle-m", "SONOFF", { "sonoff/dongle-m": "Silabs" }).brand, "SONOFF");
  assert.equal(brandOf("ewelink/ck", "eWeLink", { "ewelink/ck": "Tuya" }).brand, "eWeLink");
  assert.equal(brandOf("x/ts0601", "_TZE200_abc", {}).brand, TUYA_LABEL);
  assert.equal(brandOf("x/ts0601", "_TZ3000_abc", { "x/ts0601": "Lidl" }).brand, "Lidl");
  assert.equal(brandOf("a/b", "IKEA of Sweden", {}).brand, "IKEA of Sweden");
});

test("firmware ordering reads file versions by the maker's numbering", () => {
  assert.equal(compareFw("SONOFF", "0x00001101", "1.1.0", RULES), 1);
  assert.equal(compareFw("SONOFF", "1.0.5", "0x00001100", RULES), -1);
  assert.equal(compareFw("SONOFF", "1.1.0", "0x00001100", RULES), 0);
  assert.equal(compareFw("Acme", "abc-2", "1.0", null), null);
});

test("candidate firmware: only newer versions; older ones are not candidates; text versions are 'unordered'", () => {
  const st = { maker: "SONOFF", firmware_then: ["0x00001100"] };
  const c = candidateFirmware(st, new Set(["1.0.5", "1.1.0", "0x00001101", "beta-7"]), RULES);
  assert.deepEqual(c.newer, ["1.1.1"]);
  assert.deepEqual(c.unordered, ["beta-7"]);
  const t = candidateFirmware({ maker: "SONOFF", firmware_then: ["1.0.0"], firmware_target: "1.2.0" }, new Set(["1.1.0", "1.2.0", "1.3.0"]), RULES);
  assert.deepEqual(t.newer, ["1.2.0", "1.3.0"]);
});

const base = (over = {}) => ({ index: [], behaviour: {}, answers: {}, pairs: [], ...over });
const st = {
  id: "s",
  maker: "SONOFF",
  devices: ["sonoff/btn"],
  firmware_then: ["1.1.0"],
  promises: [
    { id: "switching", confirmed_by: { binding: "any", cluster: "0x0006" } },
    { id: "toggle", confirmed_by: { answer: "press_sends", value: "toggle" } },
    { id: "level", confirmed_by: { binding: "any", cluster: "0x0008" } },
  ],
};
const pair = (fw, clusters, w, mode = "direct", homes = 1) => ({ mode, source: { key: "sonoff/btn", model: "BTN" }, target: { key: "x/light", model: "L" }, clusters, by_firmware: { [`${fw}|1`]: { source: fw, target: "1", works: w, homes } }, works: w });

test("a statement waits for firmware, then each promise is checked separately", () => {
  const index = [{ manufacturer_slug: "sonoff", model_slug: "btn", firmware: "1.1.0" }];
  assert.equal(statementStatus(st, base({ index }), RULES).status, "awaiting");
  const index2 = [...index, { manufacturer_slug: "sonoff", model_slug: "btn", firmware: "1.2.0" }];
  const pairs = [pair("1.2.0", ["0x0006"], { yes: 2, no: 0, some: 0 })];
  const behaviour = { "sonoff/btn": { binding: { direct: { by_firmware: { "1.2.0": { homes: 1 } } } } } };
  const r = statementStatus(st, base({ index: index2, pairs, behaviour }), RULES);
  const by = Object.fromEntries(r.promises.map((p) => [p.id, p.status]));
  assert.equal(by.switching, "confirmed_one");
  assert.equal(by.toggle, "candidate", "a switching test doesn't confirm Toggle");
  assert.equal(by.level, "candidate", "a switching test doesn't confirm level control");
});

test("tests on the old firmware don't count; two homes make it independent; failures make it mixed", () => {
  const index = [{ manufacturer_slug: "sonoff", model_slug: "btn", firmware: "1.2.0" }];
  const old = statementStatus(st, base({ index, pairs: [pair("1.1.0", ["0x0006"], { yes: 5 })] }), RULES);
  assert.equal(old.promises[0].status, "candidate");
  assert.equal(statementStatus(st, base({ index, pairs: [pair("1.2.0", ["0x0006"], { yes: 3 }, "direct", 2)] }), RULES).promises[0].status, "confirmed_many");
  assert.equal(statementStatus(st, base({ index, pairs: [pair("1.2.0", ["0x0006"], { yes: 1, no: 1 })] }), RULES).promises[0].status, "mixed");
  const answers = { "sonoff/btn": { by_firmware: { "1.2.0": { by_use: { u: { answers: { press_sends: { toggle: 1 } } } } } } } };
  assert.equal(statementStatus(st, base({ index, answers }), RULES).promises[1].status, "confirmed_one");
});

test("pair opportunities: one-home pairs, untried bindings and conflicting results, no others", () => {
  const P = (mode, w, homes, accepted = 1) => ({ mode, source: { key: "a/s", model: "S" }, target: { key: "b/t", model: "T" }, works: w, homes, reports: 2, accepted });
  const cats = (ps) => pairOpportunities(ps).map((o) => o.category);
  assert.deepEqual(cats([P("direct", { yes: 2, no: 0, some: 0 }, 1)]), ["confirm"]);
  assert.deepEqual(cats([P("direct", { yes: 2, no: 0, some: 0 }, 2)]), []);
  assert.deepEqual(cats([P("direct", { yes: 0, no: 0, some: 0 }, 0)]), ["untried"]);
  assert.deepEqual(cats([P("group", { yes: 2, no: 1, some: 0 }, 2)]), ["mixed"]);
  assert.deepEqual(cats([P("direct", { yes: 0, no: 0, some: 1 }, 1)]), ["mixed"], "partly works");
  assert.match(pairOpportunities([P("direct", { yes: 0, no: 1, some: 0 }, 1)])[0].question, /fail in another home/);
  assert.match(pairOpportunities([P("direct", { yes: 1, no: 0, some: 0 }, 1)])[0].test, /doesn't work is just as useful/);
});

test("firmware opportunities compare names, so 0x00001006 and 1.0.6 are the same version", () => {
  const index = [
    { manufacturer_slug: "sonoff", model_slug: "sw", manufacturer: "SONOFF", model: "SW", firmware: "1.0.6" },
    { manufacturer_slug: "sonoff", model_slug: "sw", manufacturer: "SONOFF", model: "SW", firmware: "1.1.0" },
  ];
  const behaviour = { "sonoff/sw": { binding: { direct: { by_firmware: { "0x00001006": {} } } } } };
  const o = firmwareOpportunities({ index, behaviour }, RULES);
  assert.equal(o.length, 1);
  assert.equal(o[0].needs.firmware, "1.1.0");
  assert.equal(o[0].priority, 45, "newer than anything tested");
});

test("finished opportunities are kept with an outcome; vanished ones without evidence aren't invented", () => {
  const prev = { opportunities: [{ id: "pair-direct-a-s--b-t", category: "confirm", mode: "direct", source: { model: "S" }, target: { model: "T" } }, { id: "gone", category: "confirm" }], completed: [] };
  const pairs = [{ mode: "direct", source: { key: "a/s" }, target: { key: "b/t" }, homes: 2, works: { yes: 3, no: 0, some: 0 } }];
  const done = carryCompleted(prev, new Set(), pairs, "2026-12-14");
  assert.equal(done.length, 1);
  assert.match(done[0].outcome, /Confirmed in 2 homes/);
  assert.equal(done[0].status, "met");
});

test("buildAll groups by brand and writes a feed", () => {
  const doc = buildAll(
    {
      index: [{ manufacturer_slug: "ewelink", model_slug: "btn", manufacturer: "eWeLink", model: "BTN", firmware: "1.0" }],
      behaviour: {},
      answers: {},
      pairs: [{ mode: "direct", source: { key: "ewelink/btn", manufacturer: "eWeLink", model: "BTN" }, target: { key: "x/l", manufacturer: "X", model: "L" }, works: { yes: 1, no: 0, some: 0 }, homes: 1, reports: 1 }],
      statements: { statements: [] },
      requests: { requests: [{ id: "r1", question: "Q?", devices: ["ewelink/btn"] }] },
      names: { brands: { "ewelink/btn": "SONOFF" } },
    },
    null,
    { now: "2026-12-14T00:00:00Z" }
  );
  assert.deepEqual(doc.opportunities.map((o) => o.category), ["request", "confirm"]);
  assert.ok(doc.opportunities.every((o) => o.brands.includes("SONOFF")));
  const feed = feedFor("SONOFF", doc);
  assert.match(feed, /<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
  assert.match(feed, /Help wanted: Q\?/);
});

test("pair requests carry the contributing homes' tags, so a card can skip its own", () => {
  const P = { mode: "direct", source: { key: "a/s", model: "S" }, target: { key: "b/t", model: "T" }, works: { yes: 1, no: 0, some: 0 }, homes: 1, reports: 1, home_tags: ["abc123def456"] };
  assert.deepEqual(pairOpportunities([P])[0].evidence.home_tags, ["abc123def456"]);
});

test("technical-only bindings never produce testing requests (UAT 29)", async () => {
  const { buildAll } = await import("./opportunities.mjs");
  const doc = buildAll(
    {
      index: [{ manufacturer_slug: "ikea", model_slug: "vind", manufacturer: "IKEA", model: "VIND", out_clusters: ["0x0003", "0x0202"] }, { manufacturer_slug: "y", model_slug: "fan", manufacturer: "Y", model: "FAN", in_clusters: ["0x0202"] }],
      behaviour: {},
      answers: {},
      pairs: [],
      technicalPairs: [{ source: { key: "ikea/vind", model: "VIND" }, target: { key: "x/light", model: "L" }, clusters: ["0x0003"] }],
      statements: { statements: [] },
      requests: { requests: [] },
      names: {},
    },
    null,
    { now: "2026-12-17T00:00:00Z" }
  );
  assert.equal(doc.opportunities.length, 0);
});

test("firmware known only by a number the maker's numbering can't name isn't called untested", () => {
  const index = [{ manufacturer_slug: "ikea", model_slug: "v", manufacturer: "IKEA of Sweden", model: "V", firmware: "1.0.11" }];
  const behaviour = { "ikea/v": { binding: { direct: { by_firmware: { "0x01000011": {} } } } } };
  assert.equal(firmwareOpportunities({ index, behaviour }, RULES).length, 0);
});

test("a request that disappears only counts as answered with evidence for it", () => {
  const prev = { opportunities: [
    { id: "firmware-x-1-1-0", category: "firmware", source: { key: "x/a" }, needs: { firmware: "1.1.0" } },
    { id: "firmware-x-1-2-0", category: "firmware", source: { key: "x/a" }, needs: { firmware: "1.2.0" } },
    { id: "verify-s-toggle", category: "verify", statement: "s", promise: "toggle" },
  ], completed: [] };
  const behaviour = { "x/a": { binding: { direct: { by_firmware: { "1.1.0": {} } } } } };
  const done = carryCompleted(prev, new Set(), [], "2026-12-17", { behaviour, statements: [{ id: "s", promises: [{ id: "toggle", status: "candidate" }] }] });
  assert.deepEqual(done.map((d) => d.id), ["firmware-x-1-1-0"]);
});

test("a failure to confirm is labelled as one, and progress says which way results went", async () => {
  const m = await import("./opportunities.mjs");
  const o = { evidence: { homes: 1, reports: 3, works: { yes: 0, no: 2, some: 1 } }, objective: { homes: 2 } };
  assert.deepEqual(m.progressOf(o), { homes: 1, target: 2, reports: 3, positive: 0, failed: 2, partial: 1 });
  assert.equal(m.CATEGORY.request, "Testing request");
});

test("results split by firmware are a firmware change, not mixed (2026.12.30)", async () => {
  const m = await import("./opportunities.mjs");
  const pair = (bf) => ({
    mode: "direct", source: { key: "ewelink/snzb-01p", model: "SNZB-01P", manufacturer: "eWeLink" }, target: { key: "sonoff/zbminir2", model: "ZBMINIR2", manufacturer: "SONOFF" },
    homes: 1, reports: 4, clusters: ["0x0006"],
    works: Object.values(bf).reduce((a, e) => ({ yes: a.yes + e.works.yes, some: a.some + e.works.some, no: a.no + e.works.no, not_sure: 0 }), { yes: 0, some: 0, no: 0, not_sure: 0 }),
    by_firmware: bf,
  });
  const fw = (source, target, yes, no, some = 0) => ({ [`${source}|${target}`]: { source, target, works: { yes, no, some, not_sure: 0 } } });
  const fixed = pair({ ...fw("2.2.0", "1.1.1", 0, 2), ...fw("2.2.2", "1.1.1", 2, 0) });
  assert.deepEqual(m.firmwareChange(fixed), { side: "source", from: "2.2.2", failedOn: ["2.2.0"] });
  const [o] = m.pairOpportunities([fixed]);
  assert.equal(o.category, "confirm");
  assert.match(o.question, /on SNZB-01P firmware 2\.2\.2 or newer\?$/);
  // The same firmware working and failing is still mixed.
  const mixed = pair({ ...fw("2.2.2", "1.1.1", 1, 1) });
  assert.equal(m.firmwareChange(mixed), null);
  assert.equal(m.pairOpportunities([mixed])[0].category, "mixed");
  // Working on the older firmware and failing on the newer is mixed too: not a fix.
  assert.equal(m.firmwareChange(pair({ ...fw("2.2.0", "1.1.1", 2, 0), ...fw("2.2.2", "1.1.1", 0, 2) })), null);
  // Versions that can't be put in order never count as explained.
  assert.equal(m.firmwareChange(pair({ ...fw("beta", "1.1.1", 0, 2), ...fw("2.2.2", "1.1.1", 2, 0) })), null);
});
