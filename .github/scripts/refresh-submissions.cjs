"use strict";
// Finds open submission PRs that can no longer be merged into main, and
// starts the ingest again for each one's issue, which rebuilds the PR from
// the latest main. Used by refresh-conflicting-submissions.yml.
//
// Why: two submissions for a model that's new to the database (say a
// binding test and then a scan, minutes apart) each create the model's
// file from scratch. Once the first is merged, the second PR conflicts
// (add/add). Ingesting it again from today's main adds it to the merged
// file instead.

const BRANCH = /^submission\/issue-(\d+)$/;

/** Open PRs from this repo's submission/issue-N branches: [{ pr, issue }]. */
async function openSubmissionPrs(github, repo) {
  const prs = await github.paginate(github.rest.pulls.list, { ...repo, state: "open", per_page: 100 });
  const out = [];
  for (const pr of prs) {
    const m = BRANCH.exec((pr.head && pr.head.ref) || "");
    const sameRepo = pr.head && pr.head.repo && pr.base && pr.base.repo && pr.head.repo.full_name === pr.base.repo.full_name;
    if (m && sameRepo && pr.base.ref === "main") out.push({ pr: pr.number, issue: Number(m[1]) });
  }
  return out;
}

/**
 * Whether GitHub can merge the PR. GitHub works this out in the background
 * after main changes and answers null until it has, so ask a few times.
 * Returns true, false, or null when it still doesn't know.
 */
async function mergeable(github, repo, number, { tries = 6, wait = 5000, sleep } = {}) {
  for (let i = 0; i < tries; i++) {
    const { data } = await github.rest.pulls.get({ ...repo, pull_number: number });
    if (data.state !== "open") return null;
    if (data.mergeable === true || data.mergeable === false) return data.mergeable;
    if (i < tries - 1) await sleep(wait);
  }
  return null;
}

/** Rebuilds every conflicting submission PR. Returns what it did, for the log. */
async function refreshConflicting({ github, repo, sleep, log = () => {}, workflow = "ingest-submission.yml", ref = "main" }) {
  const done = { rebuilt: [], fine: [], unknown: [] };
  for (const { pr, issue } of await openSubmissionPrs(github, repo)) {
    const ok = await mergeable(github, repo, pr, { sleep });
    if (ok === false) {
      await github.rest.actions.createWorkflowDispatch({ ...repo, workflow_id: workflow, ref, inputs: { issue_number: String(issue) } });
      log(`#${pr} conflicts with main: ingesting #${issue} again`);
      done.rebuilt.push(pr);
    } else if (ok === true) {
      done.fine.push(pr);
    } else {
      log(`#${pr}: GitHub hasn't worked out yet whether it can be merged; skipped this time`);
      done.unknown.push(pr);
    }
  }
  return done;
}

module.exports = { openSubmissionPrs, mergeable, refreshConflicting, BRANCH };
