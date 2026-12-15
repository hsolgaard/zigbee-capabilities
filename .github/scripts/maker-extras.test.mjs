// Tests for the manufacturer page helpers (docs/uat/maker-extras.js, UAT 25).
import test from "node:test";
import assert from "node:assert/strict";
import { makerPairs, makerTestCount, recentActivity, makerDiscussions, firstSeen } from "../../docs/uat/maker-extras.js";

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


test("a maker's binding tests count each test once", () => {
  const behaviour = { "acme/one": { binding: { direct: { reports: 3 } } }, "acme/two": { binding: { group: { reports: 1 } } } };
  const pairs = [
    { source: { key: "acme/one" }, target: { key: "acme/two" }, reports: 3 },
    { source: { key: "other/x" }, target: { key: "acme/two" }, reports: 2 },
  ];
  // 3 + 1 as controllers, + 2 controlled by another maker; the own pair isn't counted again.
  assert.equal(makerTestCount(keys, behaviour, pairs), 6);
});

test("the statements file is valid: every promise says what confirms it, with a public link", async () => {
  const fs = await import("node:fs");
  const doc = JSON.parse(fs.readFileSync(new URL("../../data/maker-statements.json", import.meta.url)));
  for (const s of doc.statements) {
    for (const f of ["id", "maker", "devices", "finding", "said", "url", "where", "firmware_then", "promises"]) assert.ok(s[f], `${s.id} needs ${f}`);
    assert.match(s.url, /^https:\/\//);
    for (const p of s.promises) {
      assert.ok(p.id && p.label && p.verify, `${s.id}/${p.id}`);
      // null: a change with no automatic check ("Something else" in the form).
      if (p.confirmed_by === null) continue;
      const c = p.confirmed_by || {};
      assert.ok(c.answer || c.binding || c.cluster_observed, `${s.id}/${p.id} needs confirmed_by`);
    }
  }
});
