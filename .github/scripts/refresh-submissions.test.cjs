// node --test .github/scripts/
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const rs = require("./refresh-submissions.cjs");

const repo = { owner: "hsolgaard", repo: "zigbee-capabilities" };
const full = "hsolgaard/zigbee-capabilities";
const pr = (number, ref, headRepo = full) => ({
  number, head: { ref, repo: { full_name: headRepo } }, base: { ref: "main", repo: { full_name: full } },
});

function fakeGithub(prs, mergeableSeq) {
  const dispatched = [];
  const asked = {};
  const github = {
    paginate: async (fn, args) => (await fn(args)).data,
    rest: {
      pulls: {
        list: async () => ({ data: prs }),
        get: async ({ pull_number }) => {
          asked[pull_number] = (asked[pull_number] || 0) + 1;
          const seq = mergeableSeq[pull_number];
          const v = seq[Math.min(asked[pull_number] - 1, seq.length - 1)];
          return { data: { state: "open", mergeable: v } };
        },
      },
      actions: { createWorkflowDispatch: async (args) => dispatched.push(args) },
    },
  };
  return { github, dispatched, asked };
}
const sleep = async () => {};

test("only this repo's submission/issue-N branches count", async () => {
  const { github } = fakeGithub([
    pr(552, "submission/issue-551"),
    pr(530, "automation/external-references-review"),
    pr(600, "submission/issue-599", "someone/fork"),
    pr(601, "submission/issue-12x"),
  ], {});
  assert.deepStrictEqual(await rs.openSubmissionPrs(github, repo), [{ pr: 552, issue: 551 }]);
});

test("a conflicting PR gets its issue ingested again; a mergeable one is left alone", async () => {
  const { github, dispatched } = fakeGithub(
    [pr(552, "submission/issue-551"), pr(554, "submission/issue-553")],
    { 552: [false], 554: [true] },
  );
  const done = await rs.refreshConflicting({ github, repo, sleep });
  assert.deepStrictEqual(done, { rebuilt: [552], fine: [554], unknown: [] });
  assert.strictEqual(dispatched.length, 1);
  assert.deepStrictEqual(dispatched[0], { ...repo, workflow_id: "ingest-submission.yml", ref: "main", inputs: { issue_number: "551" } });
});

test("waits while GitHub is still working it out", async () => {
  const { github, dispatched, asked } = fakeGithub([pr(542, "submission/issue-541")], { 542: [null, null, false] });
  const done = await rs.refreshConflicting({ github, repo, sleep });
  assert.deepStrictEqual(done.rebuilt, [542]);
  assert.strictEqual(asked[542], 3);
  assert.strictEqual(dispatched.length, 1);
});

test("gives up quietly when GitHub never knows", async () => {
  const { github, dispatched } = fakeGithub([pr(542, "submission/issue-541")], { 542: [null] });
  const done = await rs.refreshConflicting({ github, repo, sleep });
  assert.deepStrictEqual(done, { rebuilt: [], fine: [], unknown: [542] });
  assert.strictEqual(dispatched.length, 0);
});
