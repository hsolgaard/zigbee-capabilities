"use strict";
// Submissions arrive either as a plain ```json block, or (ZHA Bindings
// Manager / Zigbee Network Manager / the Scanner 1.19.0+) as a
// ```zcd-deflate block when the plain JSON is too long for a pre-filled
// GitHub link: the same compact JSON, raw-DEFLATE compressed and
// base64url encoded. This unpacks either into the JSON text, so everything
// after it (parsing, checks, duplicate detection) sees exactly what was
// sent.

const zlib = require("zlib");

const FENCE = "zcd-deflate";
// Unpacked size limit, so a crafted block can't expand into something huge.
const MAX_BYTES = 2 * 1024 * 1024;
const JSON_RE = /```json\s*([\s\S]*?)```/;
const ENCODED_RE = new RegExp("```" + FENCE + "\\s*([A-Za-z0-9_\\-+/=\\s]*?)```");

const hasPayload = (body) => JSON_RE.test(body || "") || ENCODED_RE.test(body || "");

function decode(b64) {
  const clean = String(b64 || "").replace(/\s+/g, "");
  if (!clean) throw new Error("the compressed block is empty");
  const buf = Buffer.from(clean.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  let out;
  try {
    out = zlib.inflateRawSync(buf, { maxOutputLength: MAX_BYTES });
  } catch (e) {
    throw new Error(
      e && e.code === "ERR_BUFFER_TOO_LARGE" ? "the compressed block unpacks to more than 2 MB" : "the compressed block couldn't be unpacked"
    );
  }
  return out.toString("utf8");
}

/** { json, encoded } from an issue body, or null when it has no block.
 *  Throws (with a readable message) when an encoded block can't be
 *  unpacked. A plain block wins if both are present. */
function findPayload(body) {
  const text = body || "";
  const plain = text.match(JSON_RE);
  if (plain) return { json: plain[1], encoded: false };
  const packed = text.match(ENCODED_RE);
  if (packed) return { json: decode(packed[1]), encoded: true };
  return null;
}

/** The comment showing what an encoded submission contained, so anyone
 *  reading the issue can see it without decoding it themselves. */
const DECODED_MARKER = "<!-- decoded-submission -->";
function decodedComment(jsonText) {
  let pretty;
  try {
    pretty = JSON.stringify(JSON.parse(jsonText), null, 2);
  } catch (e) {
    pretty = jsonText;
  }
  const head =
    `${DECODED_MARKER}\n` +
    "This submission was sent compressed so it fits in a link. Here's exactly what it contains, unpacked:\n\n";
  // GitHub comments are limited to 65,536 characters.
  if (pretty.length > 60000)
    return head + "It's too long to show in a comment. The pull request for this issue has it in full.";
  return head + "<details><summary>Full data</summary>\n\n```json\n" + pretty + "\n```\n\n</details>";
}

module.exports = { FENCE, MAX_BYTES, hasPayload, decode, findPayload, decodedComment, DECODED_MARKER };
