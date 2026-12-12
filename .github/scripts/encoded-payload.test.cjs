"use strict";
const test = require("node:test");
const assert = require("node:assert");
const zlib = require("zlib");
const ep = require("./encoded-payload.cjs");

// The same encoding the card uses (fflate deflateSync, base64url, no padding).
const encode = (obj) => zlib.deflateRawSync(Buffer.from(JSON.stringify(obj)), { level: 9 }).toString("base64url");
const record = { kind: "network_report", installation_id: "a1b2c3d4e5f60718", devices: [{ id: "d1", model: "ZBMINIR2" }] };

test("plain json block", () => {
  const got = ep.findPayload("Shared.\n\n```json\n" + JSON.stringify(record) + "\n```");
  assert.deepStrictEqual(JSON.parse(got.json), record);
  assert.strictEqual(got.encoded, false);
});

test("encoded block unpacks to exactly the record", () => {
  const body = "Shared.\n\n**What's in it**\n- 1 device\n\n```zcd-deflate\n" + encode(record) + "\n```";
  const got = ep.findPayload(body);
  assert.strictEqual(got.encoded, true);
  assert.strictEqual(got.json, JSON.stringify(record));
});

test("encoded block survives line wrapping and padding", () => {
  const b64 = zlib.deflateRawSync(Buffer.from(JSON.stringify(record))).toString("base64");
  const wrapped = b64.replace(/(.{20})/g, "$1\n");
  assert.deepStrictEqual(JSON.parse(ep.findPayload("```zcd-deflate\n" + wrapped + "\n```").json), record);
});

test("nothing to find", () => {
  assert.strictEqual(ep.findPayload("Paste the copied JSON below this line:\n\n"), null);
  assert.strictEqual(ep.hasPayload("Paste below"), false);
  assert.strictEqual(ep.hasPayload("```zcd-deflate\nabc\n```"), true);
});

test("a damaged block gives a readable error", () => {
  assert.throws(() => ep.findPayload("```zcd-deflate\nnot-really-deflate\n```"), /couldn't be unpacked/);
  assert.throws(() => ep.findPayload("```zcd-deflate\n\n```"), /empty/);
});

test("a block that unpacks too big is refused", () => {
  const bomb = zlib.deflateRawSync(Buffer.alloc(ep.MAX_BYTES + 10, 32)).toString("base64url");
  assert.throws(() => ep.findPayload("```zcd-deflate\n" + bomb + "\n```"), /more than 2 MB/);
});

test("decoded comment shows the pretty JSON, folded", () => {
  const c = ep.decodedComment(JSON.stringify(record));
  assert.ok(c.startsWith(ep.DECODED_MARKER));
  assert.ok(c.includes('<details><summary>Full data</summary>'));
  assert.ok(c.includes('"installation_id": "a1b2c3d4e5f60718"'));
  assert.match(ep.decodedComment(JSON.stringify({ x: "y".repeat(70000) })), /too long to show/);
});
