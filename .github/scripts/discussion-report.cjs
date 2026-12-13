// Applies a labelled discussion report (UAT 23): reads the issue body from
// $ISSUE_BODY, the label from $LABEL and the issue number from $ISSUE,
// updates data/discussion-exclusions.json (the site applies it on load, and
// the next gathering run applies it to data/discussions.json), and
// prints a one-line summary (empty if there was nothing to do).
"use strict";
const fs = require("fs");
const path = require("path");
const ex = require("./discussion-exclusions.cjs");

const root = path.resolve(__dirname, "..", "..");
const file = (f) => path.join(root, "data", f);
const read = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file(f), "utf8"));
  } catch (e) {
    return fallback;
  }
};

const report = ex.parseReport(process.env.ISSUE_BODY || "");
const list = ex.normalise(read("discussion-exclusions.json", null));
const doc = read("discussions.json", null);
const thread = doc && report ? doc.threads.find((t) => t.id === report.id) : null;
const summary = ex.record(list, {
  label: process.env.LABEL,
  report,
  issue: Number(process.env.ISSUE) || null,
  at: new Date().toISOString(),
  currentDevices: thread ? thread.devices : [],
});
if (summary) {
  fs.writeFileSync(file("discussion-exclusions.json"), JSON.stringify(list, null, 1) + "\n");
}
process.stdout.write(summary || "");
