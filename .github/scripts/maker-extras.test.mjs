// Tests for the manufacturer page helpers (docs/uat/maker-extras.js, UAT 25).
import test from "node:test";
import assert from "node:assert/strict";
import { makerPairs, helpConfirm, recentActivity, statementStatus, statementsFor, makerDiscussions, firstSeen } from "../../docs/uat/maker-extras.js";

const dev = (key, m, model) => ({ key, manufacturer: m, model });
const pair = (s, t, extra = {}) => ({ mode: "direct", source: s, target: t, reports: 2, homes: 1, accepted: 2, refused: 0, works: { yes: 2, some: 0, no: 0, not_sure: 0 }, ...extra });
const A = dev("acme/one", "Acme", "ONE");
const B = dev("acme/two", "Acme", "TWO");
const X = dev("other/x", "Other", "X");
const keys = new Set(["acme/one", "acme/two"]);

test("pairs split into own and other makers, direct and group as one", () => {
  const pairs = [pair(A, B), pair(A, B, { mode: "group" }), pair(X, A), pair(X, dev("other/y", "Other", "Y"))];
  const { own, cross } = makerPairs(pairs, keys);
  assert.equal(own.length, 1);
  assert.equal(own[0].modes.length, 2);
  assert.equal(cross.length, 1);
  assert.equal(cross[0].source.key, "other/x");
});

test("help confirm: one-home pairs, untried pairs and untested firmware", () => {
  const pairs = [
    pair(A, B),
    pair(A, X, { homes: 2 }),
    pair(B, X, { works: { yes: 0, some: 0, no: 0, not_sure: 0 } }),
  ];
  const index = [
    { manufacturer_slug: "acme", model_slug: "one", manufacturer: "Acme", model: "ONE", firmware: "1.0" },
    { manufacturer_slug: "acme", model_slug: "one", manufacturer: "Acme", model: "ONE", firmware: "2.0" },
    { manufacturer_slug: "acme", model_slug: "two", manufacturer: "Acme", model: "TWO", firmware: "1.0" },
  ];
  const behaviour = { "acme/one": { direct_binding: { by_firmware: { "1.0": { works: 1 } } } } };
  const items = helpConfirm(pairs, keys, { behaviour, index });
  assert.deepEqual(items.map((i) => i.kind).sort(), ["firmware", "pair", "untried"]);
  const fw = items.find((i) => i.kind === "firmware");
  assert.deepEqual(fw.firmware, ["2.0"]);
  assert.equal(fw.key, "acme/one");
});

test("first seen falls back to last seen for a single scan", () => {
  assert.equal(firstSeen({ first_seen: "2026-01-01" }), "2026-01-01");
  assert.equal(firstSeen({ scan_count: 1, last_seen: "2026-02-01" }), "2026-02-01");
  assert.equal(firstSeen({ scan_count: 3, last_seen: "2026-02-01" }), null);
});

test("recent activity: new model, new firmware, binding results, inside 30 days only", () => {
  const now = Date.parse("2026-12-14T00:00:00Z");
  const index = [
    { manufacturer_slug: "acme", model_slug: "one", manufacturer: "Acme", model: "ONE", firmware: "1.0", first_seen: "2026-01-01" },
    { manufacturer_slug: "acme", model_slug: "one", manufacturer: "Acme", model: "ONE", firmware: "2.0", first_seen: "2026-12-10" },
    { manufacturer_slug: "acme", model_slug: "two", manufacturer: "Acme", model: "TWO", firmware: "1.0", first_seen: "2026-12-01" },
    { manufacturer_slug: "other", model_slug: "x", manufacturer: "Other", model: "X", firmware: "1.0", first_seen: "2026-12-12" },
  ];
  const pairs = [pair(A, X, { last_reported: "2026-12-13T00:00:00Z" }), pair(B, X, { last_reported: "2026-10-01T00:00:00Z" })];
  const items = recentActivity({ index, pairs }, keys, { now });
  assert.deepEqual(items.map((i) => i.kind), ["pair", "firmware", "device"]);
  assert.equal(items[1].firmware, "2.0");
  assert.equal(items[2].key, "acme/two");
});

const st = {
  devices: ["acme/one"],
  firmware_then: ["1.0"],
  confirmed_by: { answer: "press_sends", value: "toggle" },
};

test("a statement stays 'said' until newer firmware is seen", () => {
  const index = [{ manufacturer_slug: "acme", model_slug: "one", firmware: "1.0" }];
  assert.equal(statementStatus(st, { index }).status, "said");
});

test("newer firmware asks for help; owners' answers confirm it", () => {
  const index = [
    { manufacturer_slug: "acme", model_slug: "one", firmware: "1.0" },
    { manufacturer_slug: "acme", model_slug: "one", firmware: "1.1" },
  ];
  const s1 = statementStatus(st, { index, answers: {} });
  assert.equal(s1.status, "new");
  assert.deepEqual(s1.firmware, ["1.1"]);
  const onOld = { "acme/one": { by_firmware: { "1.0": { by_use: { x: { answers: { press_sends: { toggle: 1 } } } } } } } };
  assert.equal(statementStatus(st, { index, answers: onOld }).status, "new");
  const onNew = { "acme/one": { by_firmware: { "1.1": { by_use: { x: { answers: { press_sends: { toggle: 1 } } } } } } } };
  assert.equal(statementStatus(st, { index, answers: onNew }).status, "confirmed");
});

test("binding results can confirm a statement too", () => {
  const s = { devices: ["acme/one"], firmware_then: ["1.0"], confirmed_by: { binding: "direct_binding", result: "works" } };
  const index = [{ manufacturer_slug: "acme", model_slug: "one", firmware: "2.0" }];
  const behaviour = { "acme/one": { direct_binding: { by_firmware: { "2.0": { works: 1 } } } } };
  assert.equal(statementStatus(s, { index, behaviour }).status, "confirmed");
  assert.equal(statementStatus(s, { index, behaviour: {} }).status, "new");
});

test("statements are only shown for the maker's own devices", () => {
  const doc = { statements: [{ id: "a", ...st }, { id: "b", devices: ["other/x"] }] };
  assert.deepEqual(statementsFor(doc, keys, { index: [] }).map((s) => s.id), ["a"]);
  assert.deepEqual(statementsFor(null, keys, {}), []);
});

test("discussions about a maker's devices, counted by topic in the site's order", () => {
  const doc = {
    categories: [{ id: "binding" }, { id: "pairing" }],
    threads: [
      { devices: ["acme/one"], categories: ["pairing"] },
      { devices: ["acme/two", "other/x"], categories: ["binding", "pairing"] },
      { devices: ["other/x"], categories: ["binding"] },
    ],
  };
  const { threads, topics } = makerDiscussions(doc, keys);
  assert.equal(threads.length, 2);
  assert.deepEqual(topics, [["binding", 1], ["pairing", 2]]);
});

test("the statements file is valid and every statement has a public link", async () => {
  const fs = await import("node:fs");
  const doc = JSON.parse(fs.readFileSync(new URL("../../data/maker-statements.json", import.meta.url)));
  for (const s of doc.statements) {
    for (const f of ["id", "maker", "devices", "finding", "said", "url", "where", "firmware_then", "verify", "confirmed_by"]) assert.ok(s[f], `${s.id} needs ${f}`);
    assert.match(s.url, /^https:\/\//);
  }
});

test("recent activity counts a firmware once, whatever its endpoints", () => {
  const now = Date.parse("2026-12-14T00:00:00Z");
  const e = { manufacturer_slug: "acme", model_slug: "one", manufacturer: "Acme", model: "ONE" };
  const index = [
    { ...e, firmware: "1.0", first_seen: "2026-01-01" },
    { ...e, firmware: "2.0", first_seen: "2026-12-10" },
    { ...e, firmware: "2.0", first_seen: "2026-12-11" },
  ];
  const items = recentActivity({ index, pairs: [] }, keys, { now });
  assert.equal(items.length, 1);
  assert.equal(items[0].at, Date.parse("2026-12-10"));
});

const sonoffRead = (m, f) => ({ "0x00001006": "1.0.6", "0x00001100": "1.1.0", "0x00001101": "1.1.1" })[f] || f;

test("firmware recorded by number and by name counts as the same version", () => {
  const index = [
    { manufacturer_slug: "acme", model_slug: "one", manufacturer: "Acme", model: "ONE", firmware: "1.0.6" },
    { manufacturer_slug: "acme", model_slug: "one", manufacturer: "Acme", model: "ONE", firmware: "1.1.0" },
  ];
  const behaviour = { "acme/one": { direct_binding: { by_firmware: { "0x00001006": { works: 1 }, "1.1.0": { works: 1 } } } } };
  assert.deepEqual(helpConfirm([], keys, { behaviour, index, readFw: sonoffRead }), []);
  assert.equal(helpConfirm([], keys, { behaviour, index }).length, 1);
});

test("a statement made on 0x00001100 isn't new when scans say 1.1.0, and answers by number confirm", () => {
  const s = { maker: "Acme", devices: ["acme/one"], firmware_then: ["0x00001100"], confirmed_by: { answer: "press_sends", value: "toggle" } };
  const index = [{ manufacturer_slug: "acme", model_slug: "one", firmware: "1.1.0" }];
  assert.equal(statementStatus(s, { index, readFw: sonoffRead }).status, "said");
  const index2 = [...index, { manufacturer_slug: "acme", model_slug: "one", firmware: "1.1.1" }];
  const answers = { "acme/one": { by_firmware: { "0x00001101": { by_use: { x: { answers: { press_sends: { toggle: 2 } } } } } } } };
  const r = statementStatus(s, { index: index2, answers, readFw: sonoffRead });
  assert.equal(r.status, "confirmed");
  assert.deepEqual(r.firmware, ["1.1.1"]);
});

test("a binding statement marked 'any' is confirmed by direct or group binding", () => {
  const s = { devices: ["acme/one"], firmware_then: ["1.0"], confirmed_by: { binding: "any", result: "works" } };
  const index = [{ manufacturer_slug: "acme", model_slug: "one", firmware: "2.0" }];
  assert.equal(statementStatus(s, { index, behaviour: { "acme/one": { group_binding: { by_firmware: { "2.0": { works: 1 } } } } } }).status, "confirmed");
  assert.equal(statementStatus(s, { index, behaviour: { "acme/one": { direct_binding: { by_firmware: { "2.0": { works: 1 } } } } } }).status, "confirmed");
});

test("the maker's latest update is shown, newest last in the file", async () => {
  const { latestUpdateHtml } = await import("../../docs/uat/maker-extras.js");
  const esc = (x) => String(x);
  assert.equal(latestUpdateHtml({}, esc), "");
  const html = latestUpdateHtml({ updates: [{ date: "2026-12-03", text: "old" }, { date: "2026-12-10", text: "By the end of December.", url: "https://example.com" }] }, esc);
  assert.match(html, /10 Dec 2026/);
  assert.match(html, /By the end of December\./);
  assert.doesNotMatch(html, /old/);
});
