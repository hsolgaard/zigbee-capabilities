// Turns an approved "Request community testing" issue into an entry in
// data/test-requests.json (UAT 26). The opportunities workflow then lists it.
// Only the maintainer's approved-test-request label triggers this; a
// request is never evidence, it only asks for it.
const fs = require("fs");

/** GitHub issue-form body -> { "Label": "value" }. */
function parseForm(body) {
  const out = {};
  const parts = String(body || "").split(/^### /m).slice(1);
  for (const p of parts) {
    const nl = p.indexOf("\n");
    const label = p.slice(0, nl).trim();
    let value = p.slice(nl + 1).trim();
    if (value === "_No response_") value = "";
    out[label] = value;
  }
  return out;
}

const KEY = /^[a-z0-9-]+\/[a-z0-9-]+$/;

function requestFromIssue(issue) {
  const f = parseForm(issue.body);
  const devices = String(f["Device keys"] || "")
    .split(/[,\s]+/)
    .map((s) => s.trim().toLowerCase().replace(/^.*\/d\//, "").replace(/\.html$/, ""))
    .filter((s) => KEY.test(s));
  const errors = [];
  if (!devices.length) errors.push("No device keys found (they look like sonoff/snzb-01m).");
  if (!f["Question to answer"]) errors.push("The question is empty.");
  const maker = /manufacturer/i.test(f["Who is asking?"] || "");
  const homes = parseInt(String(f["How many homes would answer it?"] || "").match(/\d+/)?.[0] || "2", 10);
  return {
    errors,
    request: {
      id: `issue-${issue.number}`,
      origin: maker ? "manufacturer_request" : "community_request",
      requested_by: maker ? f["Manufacturer"] || null : "community member",
      journey: f["What kind of help?"] || null,
      devices,
      question: f["Question to answer"],
      why: f["Why it matters"] || "",
      known: "",
      test: f["What to test"] || "",
      needs: { devices, firmware: f["Firmware versions"] || null, targets: f["Other devices needed"] || null },
      objective: { homes: Math.min(Math.max(homes || 2, 1), 10), kind: "verify" },
      issue_url: issue.html_url,
      discussion_url: /^https?:\/\//.test(f["Existing discussion or issue"] || "") ? f["Existing discussion or issue"] : null,
      added_at: new Date().toISOString(),
    },
  };
}

function addRequest(file, req) {
  const doc = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { requests: [] };
  doc.requests = (doc.requests || []).filter((r) => r.id !== req.id).concat(req);
  fs.writeFileSync(file, JSON.stringify(doc, null, 1) + "\n");
  return doc;
}

module.exports = { parseForm, requestFromIssue, addRequest };
