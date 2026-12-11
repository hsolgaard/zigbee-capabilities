"use strict";
const test = require("node:test");
const assert = require("node:assert");
const ba = require("./binding-ask.cjs");

const repo = { owner: "hsolgaard", repo: "zigbee-capabilities" };
const NOW = new Date("2026-12-11T15:00:00Z");

// A fake github client: search answers come from `issues` (filtered the way
// the real search would), comments from `comments` by issue number.
function fakeGithub({ issues = [], comments = {} }) {
  const calls = { search: [], comments: [] };
  const search = (q) => {
    calls.search.push(q);
    const author = (q.match(/author:(\S+)/) || [])[1];
    const prefix = q.includes(ba.BINDING_PREFIX) ? ba.BINDING_PREFIX : ba.DEVICE_PREFIX;
    return issues.filter((i) => (!author || i.user.login === author) && i.title.includes(prefix.slice(1, -1)));
  };
  const github = {
    rest: { search: { issuesAndPullRequests: "search" }, issues: { listComments: "comments" } },
    paginate: async (fn, args) => {
      if (fn === "search") return search(args.q);
      calls.comments.push(args.issue_number);
      return comments[args.issue_number] || [];
    },
  };
  return { github, calls };
}
const issue = (number, login, title, created_at = "2026-12-08T10:00:00Z", type = "User") => ({
  number,
  title,
  created_at,
  user: { login, type },
});

test("askText as part of the thank-you", () => {
  const t = ba.askText({ login: "alice", device: "SONOFF SNZB-01M" });
  assert.ok(t.startsWith(ba.MARKER));
  assert.match(t, /One more thing: does \*\*SONOFF SNZB-01M\*\* actually work/);
  assert.ok(!t.includes("@alice"), "the thank-you already mentions them");
  assert.ok(t.includes(ba.CONTRIBUTE_URL));
  assert.match(t, /SNZB-01P, they never did/);
});

test("askText as a follow-up mentions them", () => {
  const t = ba.askText({ login: "alice", device: "IKEA E1743", followUp: true });
  assert.match(t, /^<!-- binding-ask follow-up -->\nHi @alice, thank you again for sharing your scan of \*\*IKEA E1743\*\*/);
});

test("askText without a device name", () => {
  assert.match(ba.askText({ login: "a" }), /does this device actually work/);
});

test("deviceFromTitle strips the prefix", () => {
  assert.strictEqual(ba.deviceFromTitle("[Device Submission] SONOFF ZBM5-2C"), "SONOFF ZBM5-2C");
  assert.strictEqual(ba.deviceFromTitle("Something else"), "Something else");
});

test("shouldFollowUp: not someone who has shared bindings", async () => {
  const { github } = fakeGithub({ issues: [issue(5, "bob", "[Binding Report] 2 bindings")] });
  assert.strictEqual(await ba.shouldFollowUp(github, repo, "bob"), false);
});

test("shouldFollowUp: not the repo owner", async () => {
  const { github, calls } = fakeGithub({});
  assert.strictEqual(await ba.shouldFollowUp(github, repo, "HSolgaard"), false);
  assert.strictEqual(calls.search.length, 0);
});

test("shouldFollowUp: not if a follow-up was ever posted, however long ago", async () => {
  const { github } = fakeGithub({
    issues: [issue(7, "carol", "[Device Submission] A", "2026-01-02T10:00:00Z")],
    comments: { 7: [{ body: ba.askText({ login: "carol", device: "A", followUp: true }) }] },
  });
  assert.strictEqual(await ba.shouldFollowUp(github, repo, "carol"), false);
});

test("shouldFollowUp: not if a thank-you already included the ask", async () => {
  const { github } = fakeGithub({
    issues: [issue(7, "carol", "[Device Submission] A"), issue(8, "carol", "[Device Submission] B")],
    comments: { 8: [{ body: "<!-- submitter-thanks -->\nThank you\n\n---\n\n" + ba.askText({ login: "carol", device: "B" }) }] },
  });
  assert.strictEqual(await ba.shouldFollowUp(github, repo, "carol"), false);
});

test("shouldFollowUp: no search window, so old issues are checked too", async () => {
  const { github, calls } = fakeGithub({ issues: [issue(7, "dave", "[Device Submission] A")] });
  await ba.shouldFollowUp(github, repo, "dave");
  assert.ok(calls.search.every((q) => !/updated:|created:/.test(q)));
});

test("shouldFollowUp: yes for a scan-only submitter never asked", async () => {
  const { github } = fakeGithub({
    issues: [issue(7, "dave", "[Device Submission] A")],
    comments: { 7: [{ body: "<!-- submitter-thanks -->\nThank you" }] },
  });
  assert.strictEqual(await ba.shouldFollowUp(github, repo, "dave"), true);
});

test("recentSubmitters: one entry per person, latest scan, no bots or owner", async () => {
  const { github, calls } = fakeGithub({
    issues: [
      issue(10, "erin", "[Device Submission] Old", "2026-12-05T09:00:00Z"),
      issue(12, "erin", "[Device Submission] New", "2026-12-09T09:00:00Z"),
      issue(11, "frank", "[Device Submission] F"),
      issue(13, "hsolgaard", "[Device Submission] Mine"),
      issue(14, "renovate", "[Device Submission] X", undefined, "Bot"),
      issue(15, "gina", "Re: [Device Submission] not really one"),
    ],
  });
  const got = await ba.recentSubmitters(github, repo, 7, NOW);
  assert.deepStrictEqual(got.map((s) => [s.login, s.issue, s.device]), [
    ["erin", 12, "New"],
    ["frank", 11, "F"],
  ]);
  assert.match(calls.search[0], /created:>=2026-12-04/);
  assert.match(calls.search[0], /is:closed reason:completed/);
});
