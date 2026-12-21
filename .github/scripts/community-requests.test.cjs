const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("./community-requests.cjs");

const known = new Set(["sonoff/snzb-01m", "ewelink/snzb-01p"]);
const reqBody = (over = {}) => {
  const f = {
    "Who is asking?": "A community member",
    "What kind of help?": "Verify a firmware improvement",
    Manufacturer: "SONOFF",
    "Device keys": "https://zigbee.solgaard.uk/d/sonoff/snzb-01m.html, acme/unknown",
    "Question to answer": "Does Toggle work on 1.2.0?",
    "Why it matters": "_No response_",
    "What to test": "Bind it to a light and press it.",
    "How many homes would answer it?": "3 homes",
    ...over,
  };
  return Object.entries(f).map(([k, v]) => `### ${k}\n\n${v}`).join("\n\n");
};
const issue = (n, body, login = "owner1") => ({ number: n, body, user: { login }, html_url: `https://github.com/x/y/issues/${n}`, created_at: "2026-12-15T00:00:00Z" });

test("a request is listed when its devices are in the database; unknown ones are left out", () => {
  const r = lib.checkRequest(issue(7, reqBody()), { knownKeys: known });
  assert.equal(r.ok, true);
  assert.deepEqual(r.request.devices, ["sonoff/snzb-01m"]);
  assert.deepEqual(r.unknown, ["acme/unknown"]);
  assert.equal(r.request.requested_by, "@owner1");
  assert.equal(r.request.objective.homes, 3);
});

test("a maker's name is shown as claimed, not verified", () => {
  const r = lib.checkRequest(issue(8, reqBody({ "Who is asking?": "A manufacturer (I work for the company that makes the device)" })), { knownKeys: known });
  assert.equal(r.request.origin, "manufacturer_request");
  assert.match(r.request.requested_by, /SONOFF \(posted by @owner1, not verified\)/);
});

test("a request with no known devices, or no question or test, isn't listed", () => {
  assert.match(lib.checkRequest(issue(9, reqBody({ "Device keys": "the orb" })), { knownKeys: known }).errors[0], /No device keys/);
  assert.match(lib.checkRequest(issue(9, reqBody({ "Device keys": "acme/x" })), { knownKeys: known }).errors[0], /aren't in the database|in the database yet/);
  const e = lib.checkRequest(issue(9, reqBody({ "Question to answer": "_No response_", "What to test": "x" })), { knownKeys: known }).errors;
  assert.equal(e.length, 2);
});

test("at most 3 listed requests per account; editing one of them is fine", () => {
  const listed = [1, 2, 3].map((n) => ({ id: `issue-${n}`, issue: n, author: "owner1" }));
  assert.match(lib.checkRequest(issue(4, reqBody()), { knownKeys: known, listed }).errors[0], /already have 3 requests/);
  assert.equal(lib.checkRequest(issue(3, reqBody()), { knownKeys: known, listed }).ok, true);
  assert.equal(lib.checkRequest(issue(4, reqBody(), "someone"), { knownKeys: known, listed }).ok, true);
});

const stBody = (over = {}) => {
  const f = {
    "What would you like to do?": "Announce a product improvement",
    Company: "SONOFF",
    "Your role": "Product manager",
    Devices: "ewelink/snzb-01p",
    "What will change?": "- [X] Single press sends Toggle\n- [x] Binding switches lights on and off\n- [ ] Binding controls brightness (dimming)\n- [ ] Binding controls colour or colour temperature\n- [ ] Something else",
    "Something else: what?": "_No response_",
    "Firmware version that will have it": "1.3.0",
    "Which finding does this answer?": "Presses don't reach the bound light.",
    Details: "Binding support is coming.",
    "Public link": "https://example.com/notes",
    ...over,
  };
  return Object.entries(f).map(([k, v]) => `### ${k}\n\n${v}`).join("\n\n");
};

test("ticked changes become separately checked promises, unverified and attributed", () => {
  const s = lib.statementFromIssue(issue(20, stBody(), "peter"), { knownKeys: known, firmwareOf: () => ["0x00002200"], brandOf: () => "SONOFF" });
  assert.equal(s.ok, true);
  const st = s.statement;
  assert.deepEqual(st.promises.map((p) => p.id), ["toggle", "switching"]);
  assert.deepEqual(st.promises[1].confirmed_by, { binding: "any", cluster: "0x0006" });
  assert.equal(st.verified, false);
  assert.match(st.by, /@peter, posting for SONOFF \(role: Product manager; not verified\)/);
  assert.deepEqual(st.firmware_then, ["0x00002200"]);
  assert.equal(st.firmware_target, "1.3.0");
  assert.equal(st.public_link, "https://example.com/notes");
});

test("no ticked change means no statement; 'something else' has no automatic check", () => {
  assert.equal(lib.statementFromIssue(issue(21, stBody({ "What will change?": "- [ ] Single press sends Toggle" })), { knownKeys: known }).skip, true);
  const s = lib.statementFromIssue(issue(22, stBody({ "What will change?": "- [X] Something else", "Something else: what?": "Longer battery life" })), { knownKeys: known });
  assert.equal(s.statement.promises[0].label, "Longer battery life");
  assert.equal(s.statement.promises[0].confirmed_by, null);
});

test("a statement needs devices from the database and a company", () => {
  const s = lib.statementFromIssue(issue(23, stBody({ Devices: "acme/x", Company: "_No response_" })), { knownKeys: known });
  assert.equal(s.ok, false);
  assert.equal(s.errors.length, 2);
});

test("placeholder text, or the same text as question and test, isn't listed", () => {
  const same = lib.checkRequest(issue(10, reqBody({ "Question to answer": "test to be deleted", "What to test": "test to be deleted", "Why it matters": "test to be deleted" })), { knownKeys: known });
  assert.equal(same.ok, false);
  assert.match(same.errors.join(" "), /same text/);
  const ph = lib.checkRequest(issue(11, reqBody({ "Question to answer": "testing testing" })), { knownKeys: known });
  assert.equal(ph.ok, false);
  assert.match(ph.errors.join(" "), /placeholder/);
  // A real question that mentions a test mode is fine.
  assert.equal(lib.checkRequest(issue(12, reqBody({ "Question to answer": "Does test mode stop the relay from clicking?" })), { knownKeys: known }).ok, true);
});

test("a why that only repeats the question is dropped", () => {
  const r = lib.checkRequest(issue(13, reqBody({ "Why it matters": "Does Toggle work on 1.2.0?" })), { knownKeys: known });
  assert.equal(r.ok, true);
  assert.equal(r.request.why, "");
});
