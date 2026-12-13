"use strict";
const test = require("node:test");
const assert = require("node:assert");
const ex = require("./discussion-exclusions.cjs");
const d = require("./discussions.cjs");

const body = (id, from = "") =>
  `What's wrong? (tick one)\n- [x] Please remove this thread from the site\n\n---\nThread: Some title\nLink: https://x/y\nThread ID: ${id}\n${from ? `Reported from: ${from}\n` : ""}Listed under: A, B`;

test("a report's thread ID and the page it came from are read from the issue", () => {
  assert.deepStrictEqual(ex.parseReport(body("ha:123", "sonoff/zbm5-1c, ikea/e2201")), { id: "ha:123", url: "https://x/y", from: ["sonoff/zbm5-1c", "ikea/e2201"], listedUnder: "A, B" });
  assert.strictEqual(ex.parseReport(body("gh:Koenkk/zigbee2mqtt#31536")).id, "gh:Koenkk/zigbee2mqtt#31536");
  assert.strictEqual(ex.parseReport("no id here"), null);
  assert.strictEqual(ex.parseReport(body("rm -rf")), null);
});

const thread = (id, devices, pairs = []) => ({ id, devices, pairs, title: id, source: "ha_forum", status: "open", kind: "question", categories: ["other"], active: "2026-12-01" });

test("remove-listing takes a thread off for good; wrong-match only drops the devices it was reported from", () => {
  const list = ex.empty();
  assert.match(ex.record(list, { label: "remove-listing", report: ex.parseReport(body("ha:1")), issue: 5, at: "t" }), /won't be listed again/);
  assert.match(ex.record(list, { label: "wrong-match", report: ex.parseReport(body("ha:2", "a/1")), issue: 6, at: "t" }), /a\/1/);
  assert.strictEqual(ex.record(list, { label: "something-else", report: ex.parseReport(body("ha:3")) }), null);
  const doc = { threads: [thread("ha:1", ["a/1"]), thread("ha:2", ["a/1", "b/2"], ["a/1~b/2"]), thread("ha:3", ["a/1"])] };
  ex.apply(doc, list);
  assert.deepStrictEqual(doc.threads.map((t) => [t.id, t.devices, t.pairs]), [["ha:2", ["b/2"], []], ["ha:3", ["a/1"], []]]);
});

test("a wrong match reported from the feed, with no device page, drops every device it was listed under", () => {
  const list = ex.empty();
  ex.record(list, { label: "wrong-match", report: ex.parseReport(body("ha:9")), currentDevices: ["a/1", "b/2"] });
  const doc = ex.apply({ threads: [thread("ha:9", ["a/1", "b/2"])] }, list);
  assert.strictEqual(doc.threads.length, 0);
});

test("the next gathering run doesn't bring a removed thread back", async () => {
  const list = ex.empty();
  ex.record(list, { label: "remove-listing", report: ex.parseReport(body("ha:77")) });
  const forum = { topics: [{ id: 77, slug: "x", title: "RODRET binding question", posts_count: 2, created_at: "2026-01-01", last_posted_at: "2026-02-01" }], posts: [{ topic_id: 77, blurb: "RODRET" }] };
  const http = async (url) => ({ ok: true, status: 200, json: async () => (url.includes("search.json") ? forum : {}) });
  const out = await d.run({ doc: null, devices: [{ key: "ikea/rodret", term: "RODRET", needle: "RODRET", label: "IKEA RODRET", manufacturer: "IKEA", model: "RODRET" }], http, sleep: async () => {}, token: "", limit: 5, log: () => {}, exclusions: list });
  assert.ok(!out.threads.some((t) => t.id === "ha:77"));
  assert.strictEqual(out.searchable_devices, 1);
  assert.strictEqual(out.per_run, 5);
});

test("a wrong match reported from a pair page only takes it off the pair", () => {
  const list = ex.empty();
  assert.match(ex.record(list, { label: "wrong-match", report: ex.parseReport(body("ha:5", "a/1, b/2")) }), /each device's own page/);
  const doc = ex.apply({ threads: [thread("ha:5", ["a/1", "b/2"], ["a/1~b/2"])] }, list);
  assert.deepStrictEqual(doc.threads[0].devices, ["a/1", "b/2"]);
  assert.deepStrictEqual(doc.threads[0].pairs, []);
  assert.deepStrictEqual(doc.threads[0].not_pairs, ["a/1~b/2"]);
});

test("excluded threads never take a device's places in the search", async () => {
  const list = ex.empty();
  ex.record(list, { label: "wrong-match", report: ex.parseReport(body("ha:1", "ikea/rodret")) });
  const topics = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, slug: "x", title: `RODRET question ${i + 1}`, posts_count: 1, created_at: "2026-01-01", last_posted_at: `2026-02-0${(i % 9) + 1}` }));
  const forum = { topics, posts: topics.map((t) => ({ topic_id: t.id, blurb: "RODRET" })) };
  const http = async () => ({ ok: true, status: 200, json: async () => forum });
  const out = await d.run({ doc: null, devices: [{ key: "ikea/rodret", term: "RODRET", needle: "RODRET", label: "IKEA RODRET", manufacturer: "IKEA", model: "RODRET" }], http, sleep: async () => {}, token: "", limit: 5, log: () => {}, exclusions: list });
  const ids = out.threads.filter((t) => t.devices.includes("ikea/rodret")).map((t) => t.id);
  assert.ok(!ids.includes("ha:1"));
  assert.strictEqual(ids.length, 7);
});

test("deleting an exclusion lets the thread back in, and leaves the others alone", () => {
  const list = ex.empty();
  ex.record(list, { label: "remove-listing", report: ex.parseReport(body("ha:1")) });
  ex.record(list, { label: "remove-listing", report: ex.parseReport(body("ha:2")) });
  delete list.removed["ha:1"];
  const doc = ex.apply({ threads: [thread("ha:1", ["a/1"]), thread("ha:2", ["a/1"])] }, list);
  assert.deepStrictEqual(doc.threads.map((t) => t.id), ["ha:1"]);
  const back = ex.apply({ threads: [{ ...thread("ha:3", ["a/1", "b/2"], []), not_pairs: ["a/1~b/2"] }] }, ex.empty());
  assert.strictEqual(back.threads[0].not_pairs, undefined);
});
