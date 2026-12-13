// Runs discussions.cjs over the database's devices and writes
// data/discussions.json. Usage: node discussions-run.cjs [limit]
// GITHUB_TOKEN, when set, adds GitHub issues and discussions.
"use strict";
const fs = require("fs");
const path = require("path");
const disc = require("./discussions.cjs");

const root = path.resolve(__dirname, "..", "..");
const read = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, "data", f), "utf8"));
  } catch (e) {
    return fallback;
  }
};

(async () => {
  const devices = disc.devicesFrom({
    index: read("index.json", []),
    behaviour: read("behaviour.json", {}),
    answers: read("answers.json", {}),
    names: (read("device-names.json", {}) || {}).names || {},
    z2mModels: (read("z2m-models.json", {}) || {}).models || {},
  });
  const doc = await disc.run({
    doc: read("discussions.json", null),
    devices,
    http: (url, opts) => fetch(url, { ...opts, headers: { "User-Agent": "zigbee-capabilities (zigbee.solgaard.uk)", ...((opts && opts.headers) || {}) } }),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    token: process.env.GITHUB_TOKEN || "",
    limit: Number(process.argv[2]) || 50,
    exclusions: require("./discussion-exclusions.cjs").normalise(read("discussion-exclusions.json", null)),
  });
  fs.writeFileSync(path.join(root, "data", "discussions.json"), JSON.stringify(doc, null, 0) + "\n");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
