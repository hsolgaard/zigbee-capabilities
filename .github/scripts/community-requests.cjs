// Community testing requests and manufacturer statements from GitHub issue
// forms, with no maintainer step (UAT 27). A request is listed as soon as it
// passes the checks below; a manufacturer's announcement becomes a statement
// straight away, attributed to the GitHub account that posted it and marked
// unverified. The maintainer only acts on something wrong: the take-down
// label removes whatever the issue added.
//
// Pure functions; .github/workflows/community-requests.yml applies them.

const KEY = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const MAX_OPEN_PER_USER = 3;

/** GitHub issue-form body -> { "Label": "value" }. */
function parseForm(body) {
  const out = {};
  const parts = String(body || "").split(/^### /m).slice(1);
  for (const p of parts) {
    const nl = p.indexOf("\n");
    const label = (nl < 0 ? p : p.slice(0, nl)).trim();
    let value = nl < 0 ? "" : p.slice(nl + 1).trim();
    if (value === "_No response_") value = "";
    out[label] = value;
  }
  return out;
}

/** Ticked boxes of a checkboxes field: "- [X] Text" lines. */
const ticked = (value) =>
  String(value || "")
    .split("\n")
    .map((l) => l.match(/^\s*-\s*\[[xX]\]\s*(.+)$/))
    .filter(Boolean)
    .map((m) => m[1].trim());

/** "https://zigbee.solgaard.uk/d/sonoff/snzb-01m.html, ewelink/snzb-01p" -> keys. */
function deviceKeys(text) {
  return [
    ...new Set(
      String(text || "")
        .split(/[,\s]+/)
        .map((s) => s.trim().toLowerCase().replace(/^.*\/d\//, "").replace(/\.html$/, "").replace(/\/$/, ""))
        .filter((s) => KEY.test(s))
    ),
  ];
}

const clip = (s, n) => String(s || "").trim().slice(0, n);
const httpUrl = (s) => (/^https?:\/\/\S+$/.test(String(s || "").trim()) ? String(s).trim() : null);

const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Short text with a placeholder word and no question in it, like
// "test to be deleted" or "testing". A real question can mention a test
// mode, so it needs all three.
function looksLikePlaceholder(text) {
  const t = norm(text);
  if (!t) return false;
  const words = t.split(" ").length;
  return words < 6 && !/\?/.test(text) && /\b(test|testing|tests|delete|deleted|ignore|dummy|placeholder|asdf|lorem|foo|xxx|todo|tbd)\b/.test(t);
}

/**
 * A test request from its issue, checked:
 *  - device keys that are in the database;
 *  - a question and something to test, not placeholder text and not
 *    the same text twice;
 *  - at most MAX_OPEN_PER_USER listed requests per GitHub account.
 * Returns { ok, errors, request }.
 */
function checkRequest(issue, { knownKeys, listed = [] }) {
  const f = parseForm(issue.body);
  const errors = [];
  const keys = deviceKeys(f["Device keys"]);
  const unknown = keys.filter((k) => !knownKeys.has(k));
  const known = keys.filter((k) => knownKeys.has(k));
  if (!keys.length) errors.push("No device keys found. They're the part of a device page's address after /d/, like `sonoff/snzb-01m`.");
  else if (!known.length) errors.push(`None of these devices are in the database yet: ${unknown.map((k) => `\`${k}\``).join(", ")}. A device appears once someone shares a scan of it.`);
  const question = clip(f["Question to answer"], 400);
  const test = clip(f["What to test"], 1500);
  if (question.length < 10) errors.push("The question is missing or too short.");
  if (test.length < 10) errors.push("What to test is missing or too short.");
  const same = (a, b) => norm(a) && norm(a) === norm(b);
  if (question.length >= 10 && test.length >= 10 && same(question, test)) errors.push("The question and what to test are the same text. Say what you want to know, and separately what someone should do to find out.");
  else if (looksLikePlaceholder(question)) errors.push("The question looks like placeholder text. Ask what you want to know about the device, for example \"Does a long press dim a bound light?\"");
  const author = (issue.user && issue.user.login) || null;
  const mine = listed.filter((r) => r.author && r.author === author && r.issue !== issue.number);
  if (author && mine.length >= MAX_OPEN_PER_USER) errors.push(`You already have ${mine.length} requests listed (${mine.map((r) => `#${r.issue}`).join(", ")}). Close one to list another.`);
  const maker = /manufacturer/i.test(f["Who is asking?"] || "");
  const homes = parseInt(String(f["How many homes would answer it?"] || "").match(/\d+/)?.[0] || "2", 10);
  return {
    ok: !errors.length,
    errors,
    unknown,
    request: {
      id: `issue-${issue.number}`,
      issue: issue.number,
      author,
      origin: maker ? "manufacturer_request" : "community_request",
      // A maker's name as typed: shown as claimed, not verified.
      requested_by: maker ? `${clip(f["Manufacturer"], 60) || "a manufacturer"} (posted by @${author}, not verified)` : `@${author}`,
      journey: clip(f["What kind of help?"], 80) || null,
      devices: known,
      question,
      // A "why" that only repeats the question adds nothing to show.
      why: same(f["Why it matters"], question) ? "" : clip(f["Why it matters"], 800),
      known: "",
      test,
      needs: { devices: known, firmware: clip(f["Firmware versions"], 60) || null, targets: clip(f["Other devices needed"], 120) || null },
      objective: { homes: Math.min(Math.max(homes || 2, 1), 10), kind: "verify" },
      issue_url: issue.html_url,
      discussion_url: httpUrl(f["Existing discussion or issue"]),
      added_at: issue.created_at || new Date().toISOString(),
    },
  };
}

// What an announced change is confirmed by. "Something else" has no
// automatic check: shown, but only owners' own reports can speak to it.
const CHANGES = {
  "Single press sends Toggle": { id: "toggle", label: "Single press sends Toggle", verify: "On the new firmware, does a single press toggle the bound light, even after it was switched another way?", test: "Update to the new firmware, bind the button to a light, switch the light another way, then press once. Answer 'What does a single press send?' for your device.", confirmed_by: { answer: "press_sends", value: "toggle" } },
  "Binding switches lights on and off": { id: "switching", label: "Binding switches lights", verify: "On the new firmware, does a press switch a bound light or group?", test: "Update to the new firmware, bind the device to a light or group (On/Off), press it, and share the binding result.", confirmed_by: { binding: "any", cluster: "0x0006" } },
  "Binding controls brightness (dimming)": { id: "level", label: "Binding controls brightness", verify: "On the new firmware, does a long press dim a bound light?", test: "Bind the device to a dimmable light for Level Control, hold the button, and share the binding result.", confirmed_by: { binding: "any", cluster: "0x0008" } },
  "Binding controls colour or colour temperature": { id: "colour", label: "Binding controls colour", verify: "On the new firmware, does the device change a bound light's colour or colour temperature?", test: "Bind the device to a colour light for Color Control, use it, and share the binding result.", confirmed_by: { binding: "any", cluster: "0x0300" } },
};

/**
 * A manufacturer statement from a "Manufacturer participation" issue, when
 * it announces changes (any of the change boxes ticked). firmware_then is
 * every firmware already seen for those devices, so only firmware seen
 * after the announcement can confirm it. Returns { ok, errors, statement }
 * or { ok: false, skip: true } when the issue doesn't announce a change.
 */
function statementFromIssue(issue, { knownKeys, firmwareOf = () => [], brandOf = () => null }) {
  const f = parseForm(issue.body);
  const changes = ticked(f["What will change?"]);
  if (!changes.length) return { ok: false, skip: true, errors: [] };
  const errors = [];
  const keys = deviceKeys(f["Devices"]).filter((k) => knownKeys.has(k));
  if (!keys.length) errors.push("No device keys from the database found under Devices. They look like `sonoff/snzb-01m` (the part of a device page's address after /d/).");
  const company = clip(f["Company"], 60);
  if (!company) errors.push("The company is missing.");
  const author = (issue.user && issue.user.login) || null;
  const promises = changes.map((c) => CHANGES[c]).filter(Boolean);
  const other = changes.filter((c) => !CHANGES[c]);
  const details = clip(f["Details"], 1500);
  return {
    ok: !errors.length,
    errors,
    statement: {
      id: `issue-${issue.number}`,
      source_issue: issue.number,
      author,
      maker: company,
      brand: brandOf(keys[0]) || company,
      devices: keys,
      finding: clip(f["Which finding does this answer?"], 600) || "Announced improvement.",
      said: details || changes.join("; "),
      by: `@${author}, posting for ${company} (role: ${clip(f["Your role"], 80) || "not given"}; not verified)`,
      verified: false,
      where: `GitHub issue #${issue.number}`,
      url: issue.html_url,
      public_link: httpUrl(f["Public link"]),
      firmware_then: [...new Set(keys.flatMap((k) => firmwareOf(k)))],
      firmware_target: clip(f["Firmware version that will have it"], 40) || null,
      updates: [],
      promises: [
        ...promises,
        ...other.map((o, i) => ({ id: `other-${i + 1}`, label: clip(f["Something else: what?"], 120) || o, verify: "Owners' reports on the new firmware", test: "Update to the new firmware and describe what you see in the device's questions.", confirmed_by: null })),
      ],
      added_at: issue.created_at || new Date().toISOString(),
    },
  };
}

/** Replace or remove an entry by id in a list. */
function upsert(list, entry) {
  return [...(list || []).filter((x) => x.id !== entry.id), entry];
}
function remove(list, id) {
  return (list || []).filter((x) => x.id !== id);
}

module.exports = { parseForm, ticked, deviceKeys, checkRequest, statementFromIssue, upsert, remove, MAX_OPEN_PER_USER, CHANGES };
