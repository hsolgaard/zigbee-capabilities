"use strict";
const test = require("node:test");
const assert = require("node:assert");
const d = require("./discussions.cjs");

test("categories come from the words used, binding first, at most two", () => {
  assert.deepStrictEqual(d.categorise("Can't bind TS011F to IKEA bulb"), ["binding"]);
  assert.deepStrictEqual(d.categorise("Detach relay mode and binding the ZBM5"), ["binding", "settings"]);
  assert.deepStrictEqual(d.categorise("Smart socket with wrong data: current in A not mA"), ["readings"]);
  assert.deepStrictEqual(d.categorise("Won't pair after factory reset"), ["pairing"]);
  assert.deepStrictEqual(d.categorise("Keeps going unavailable"), ["reliability"]);
  assert.deepStrictEqual(d.categorise("OTA firmware for the RODRET"), ["firmware"]);
  
  assert.deepStrictEqual(d.categorise("Hello from Norway"), ["other"]);
});

test("search terms: Tuya by code, distinctive models alone, short ones with the maker, shared codes never", () => {
  assert.strictEqual(d.searchTerm("_TZ3000_okaz9tjs", "TS011F"), "_TZ3000_okaz9tjs");
  assert.strictEqual(d.searchTerm("SONOFF", "ZBMINIR2"), "ZBMINIR2");
  assert.strictEqual(d.searchTerm("IKEA of Sweden", "RODRET Dimmer"), '"RODRET Dimmer"');
  assert.strictEqual(d.searchTerm("X", "Moes-2-gang"), "\"Moes-2-gang\"");
  assert.ok(d.mentions("Help with my ZBM5-2C binding", "zbm5 2c"));
  assert.ok(!d.mentions("ZHA OTA thread", "lumi.motion.ac01"));
  assert.strictEqual(d.searchTerm("Shelly", "1PM"), "1PM Shelly");
  assert.strictEqual(d.searchTerm("Somebody", "TS0601"), null);
  assert.strictEqual(d.searchTerm("Unknown", "abc"), null);
});

test("a post from the Ask button is tied to the pair and devices it links to; other links don't count", () => {
  const body = `My question\n\n${d.ASK_MARK}: https://zigbee.solgaard.uk/pair.html?source=sonoff/zbm5-2c&amp;target=repenic/rs-r03azg`;
  assert.deepStrictEqual(d.linksBack(body), { devices: ["sonoff/zbm5-2c", "repenic/rs-r03azg"], pairs: ["sonoff/zbm5-2c~repenic/rs-r03azg"] });
  assert.deepStrictEqual(d.linksBack(`${d.ASK_MARK}: https://zigbee.solgaard.uk/d/sonoff/snzb-01m.html`).devices, ["sonoff/snzb-01m"]);
  assert.deepStrictEqual(d.linksBack(`${d.ASK_MARK}: https://zigbee.solgaard.uk/uat/device.html?manufacturer=IKEA%20of%20Sweden&model=RODRET%20Dimmer`).devices, ["ikea-of-sweden/rodret-dimmer"]);
  assert.deepStrictEqual(d.linksBack("See https://zigbee.solgaard.uk/d/sonoff/snzb-01m.html").devices, []);
});

const th = (id, extra = {}) => ({ id, source: "ha_forum", where: "x", url: "u", title: id, created: "2026-01-01", active: "2026-01-01", replies: 0, status: "open", categories: ["other"], ...extra });

test("one device's search replaces its threads; a thread two devices found is about both; orphans go", () => {
  const doc = d.emptyDoc();
  d.setDeviceThreads(doc, "a/1", [th("t1"), th("t2")]);
  d.setDeviceThreads(doc, "b/2", [th("t2"), th("t3")]);
  assert.deepStrictEqual(doc.threads.find((t) => t.id === "t2").devices.sort(), ["a/1", "b/2"]);
  d.setDeviceThreads(doc, "a/1", [th("t2")]);
  assert.ok(!doc.threads.some((t) => t.id === "t1"));
  assert.deepStrictEqual(doc.threads.find((t) => t.id === "t2").devices.sort(), ["a/1", "b/2"]);
});

test("a post from the Ask button stays tied to its page when a later search misses it", () => {
  const doc = d.emptyDoc();
  d.addLinkBack(doc, th("ask1"), { devices: ["a/1", "b/2"], pairs: ["a/1~b/2"] });
  d.setDeviceThreads(doc, "a/1", []);
  const t = doc.threads.find((x) => x.id === "ask1");
  assert.ok(t && t.asked_here && t.pairs.includes("a/1~b/2") && t.devices.includes("a/1"));
});

test("devices longest unsearched go first, and ones with no useful search term are skipped", () => {
  const devs = [{ key: "a", term: "A" }, { key: "b", term: "B" }, { key: "c", term: null }, { key: "d", term: "D" }];
  assert.deepStrictEqual(d.pickDevices(devs, { a: "2026-12-10", b: "2026-12-01" }, 2).map((x) => x.key), ["d", "b"]);
});

test("forum results become threads with replies, answered state and a link", () => {
  const [t] = d.forumThreads({
    topics: [{ id: 5, slug: "x-y", title: "Binding a remote", posts_count: 4, created_at: "2026-01-01", last_posted_at: "2026-02-01", has_accepted_answer: true }],
    posts: [{ topic_id: 5, blurb: "how do I bind" }],
  });
  assert.strictEqual(t.url, "https://community.home-assistant.io/t/x-y/5");
  assert.strictEqual(t.replies, 3);
  assert.strictEqual(t.status, "answered");
  assert.deepStrictEqual(t.categories, ["binding"]);
});

test("GitHub states mean what they say: closed isn't answered, and closed isn't merged", () => {
  const base = { repository_url: "https://api.github.com/repos/zigpy/zha-device-handlers", number: 9, html_url: "h", title: "Quirk for X", comments: 2, created_at: "c", updated_at: "u" };
  assert.strictEqual(d.githubIssueThread({ ...base, state: "closed", state_reason: "completed" }).status, "done");
  assert.strictEqual(d.githubIssueThread({ ...base, state: "closed", state_reason: "not_planned" }).status, "closed");
  assert.strictEqual(d.githubIssueThread({ ...base, state: "open" }).status, "open");
  assert.strictEqual(d.githubIssueThread({ ...base, state: "closed", pull_request: { merged_at: "2026-12-01T00:00:00Z" } }).status, "merged");
  assert.strictEqual(d.githubIssueThread({ ...base, state: "closed", pull_request: { merged_at: null } }).status, "closed");
  assert.strictEqual(d.githubIssueThread({ ...base, state: "closed" }).where, "ZHA quirks");
});

test("statuses stored before this change are corrected once, without guessing merges", async () => {
  const doc = d.emptyDoc();
  doc.threads = [
    { id: "gh:a#1", source: "github", url: "https://github.com/a/b/pull/1", status: "answered", devices: ["x/y"], pairs: [], kind: "change", categories: [] },
    { id: "gh:a#2", source: "github", url: "https://github.com/a/b/issues/2", status: "answered", devices: ["x/y"], pairs: [], kind: "question", categories: ["other"] },
    { id: "gh:a#3", source: "github", url: "https://github.com/a/b/discussions/3", status: "answered", devices: ["x/y"], pairs: [], kind: "question", categories: ["other"] },
    { id: "ha:4", source: "ha_forum", url: "https://community.home-assistant.io/t/x/4", status: "answered", devices: ["x/y"], pairs: [], kind: "question", categories: ["other"] },
  ];
  const out = await d.run({ doc, devices: [], http: async () => ({ ok: false, status: 404 }), sleep: async () => {}, token: "", limit: 0, log: () => {} });
  const st = Object.fromEntries(out.threads.map((t) => [t.id, t.status]));
  assert.deepStrictEqual(st, { "gh:a#1": "closed", "gh:a#2": "done", "gh:a#3": "answered", "ha:4": "answered" });
  assert.strictEqual(out.status_version, 2);
});

test("the new neutral link line ties a post back, and so does the old one", () => {
  const url = "https://zigbee.solgaard.uk/d/ikea-of-sweden/rodret-dimmer.html";
  assert.deepStrictEqual(d.linksBack(`Question\n\n${d.LINK_LINE}: ${url}`).devices, ["ikea-of-sweden/rodret-dimmer"]);
  assert.deepStrictEqual(d.linksBack(`Question\n\nAsked from the Zigbee Capabilities Database: ${url}`).devices, ["ikea-of-sweden/rodret-dimmer"]);
});

test("product codes are searched as aliases, but never for Tuya-style devices or generic codes", () => {
  const models = { "RODRET Dimmer": "E2201", TS011F: "TS011F_plug_1", ZBMINIR2: "ZBMINIR2", "lumi.x": "WS-E1" };
  assert.deepStrictEqual(d.aliasesOf("IKEA of Sweden", "RODRET Dimmer", models), ["E2201"]);
  assert.deepStrictEqual(d.aliasesOf("_TZ3000_abc", "TS011F", models), []);
  assert.deepStrictEqual(d.aliasesOf("SONOFF", "ZBMINIR2", models), []);
  assert.deepStrictEqual(d.aliasesOf("Aqara", "lumi.motion.ac01", { "lumi.motion.ac01": "RTCZCGQ11LM" }), ["RTCZCGQ11LM"]);
  for (const bad of ["99106", "E22xx", "E22x4", "E2001/E2002/E2313", "WS-E1"]) assert.deepStrictEqual(d.aliasesOf("Maker", "m", { m: bad }), [], bad);
  const [dev] = d.devicesFrom({ index: [{ manufacturer_slug: "ikea-of-sweden", model_slug: "rodret-dimmer", manufacturer: "IKEA of Sweden", model: "RODRET Dimmer" }], z2mModels: models });
  assert.deepStrictEqual(dev.aliases, ["E2201"]);
  assert.ok(d.mentionsAny("My E2201 won't bind", [dev.needle, ...dev.aliases]));
});

test("buying questions and button automations have their own categories", () => {
  assert.deepStrictEqual(d.categorise("Advice needed: Zigbee, Wi-Fi, or Matter ceiling lights"), ["choosing"]);
  assert.deepStrictEqual(d.categorise("Will Sonoff S26 Zigbee plug work with HA SkyConnect out of the box?"), ["choosing"]);
  assert.deepStrictEqual(d.categorise("Does HOBEIAN ZG-102ZM door sensor work for anyone?"), ["choosing"]);
  assert.deepStrictEqual(d.categorise("SNZB-01P short_double_long press actions"), ["automations"]);
});

test("kinds: code changes and new-device requests on GitHub are kept apart from questions", () => {
  assert.strictEqual(d.kindOf({ source: "github", title: "feat(add): Tuya air quality sensor _TZE204_c2fmom5z" }), "change");
  assert.strictEqual(d.kindOf({ source: "github", title: "fix(detect): Detect `CCT Light` as Paulmann" }), "change");
  assert.strictEqual(d.kindOf({ source: "github", title: "Added whiteLabel entries for AOYAN AY-302Z" }), "change");
  assert.strictEqual(d.kindOf({ source: "github", title: "Anything at all", isPullRequest: true }), "change");
  assert.strictEqual(d.kindOf({ source: "github", title: "[New device support]: TRADFRI bulb E27 WW G95" }), "request");
  assert.strictEqual(d.kindOf({ source: "github", title: "[Device Support Request] Schneider Wiser 2AX Switch" }), "request");
  assert.strictEqual(d.kindOf({ source: "github", title: "Aqara bulbs lose their colour" }), "question");
  assert.strictEqual(d.kindOf({ source: "ha_forum", title: "feat: something" }), "question");
  assert.deepStrictEqual(d.classify({ source: "github", title: "[New device support]: X" }).categories, []);
});

test("an issue template's wording doesn't decide the topic", () => {
  const body = "### What happened?\n\nThe light flickers when dimmed.\n\n### Did you try binding or configuring?\n\n_No response_\n\n- [x] I read the docs\n<!-- configure reporting -->";
  assert.strictEqual(d.openingText(body), "The light flickers when dimmed.");
  assert.deepStrictEqual(d.classify({ source: "github", title: "Bulb problem", opening: d.openingText(body) }).categories, ["lights"]);
});

test("topics that used to fall into Other: state, colour, two-way and work together", () => {
  assert.deepStrictEqual(d.categorise("Smoke alarm sounds locally but entity state never changes in ZHA"), ["readings"]);
  assert.deepStrictEqual(d.categorise("Aqara E26 bulbs lose their color"), ["lights"]);
  assert.deepStrictEqual(d.categorise("UK ZBMINIL2 two way switch with ZBMINIL2"), ["binding"]);
  assert.deepStrictEqual(d.categorise("TRADFRI bulb + STYRBAR remote: get it to work together?"), ["binding"]);
});

test("the title's topics come before the opening text's", () => {
  assert.deepStrictEqual(d.categorise("Firmware update failed", "it also drops off the network and the binding is lost"), ["firmware", "binding"]);
});
