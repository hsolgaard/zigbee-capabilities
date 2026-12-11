"use strict";
// Asking device submitters to share their bindings too.
//
// Used by notify-submitter.yml (added to every thank-you comment when a scan
// is merged) and ask-recent-submitters-for-bindings.yml (a follow-up to
// people who shared a scan recently). GitHub never gives workflows anyone's
// email address, so the ask is an issue comment that @mentions the
// submitter: GitHub emails them about it.
//
// The follow-up reaches each person at most once, ever: nobody who has
// shared a binding report, and nobody who has already been asked in any
// form (a follow-up, or a thank-you that included the ask).

const MARKER = "<!-- binding-ask -->";
const FOLLOW_UP_MARKER = "<!-- binding-ask follow-up -->";
const ANY_ASK = "<!-- binding-ask"; // matches both markers
const DEVICE_PREFIX = "[Device Submission]";
const BINDING_PREFIX = "[Binding Report]";
const CONTRIBUTE_URL = "https://zigbee.solgaard.uk/contribute.html#test";

const deviceFromTitle = (title) => {
  const t = (title || "").trim();
  return (t.startsWith(DEVICE_PREFIX) ? t.slice(DEVICE_PREFIX.length) : t).trim();
};

// The ask itself. As part of the thank-you it follows on from that comment;
// as a follow-up it opens with its own greeting.
function askText({ login, device, followUp = false }) {
  const it = device ? `**${device}**` : "this device";
  const opening = followUp
    ? `Hi @${login}, thank you again for sharing your scan of ${it} recently.\n\n` +
      `It shows what the device says it supports. But does it actually work with your other Zigbee devices?`
    : `**One more thing: does ${it} actually work with your other Zigbee devices?**\n\n` +
      `Your scan shows what it says it supports.`;
  return (
    `${followUp ? FOLLOW_UP_MARKER : MARKER}\n` +
    `${opening}\n\n` +
    `A scan can't answer that. Two SONOFF remotes that look almost identical both accepted a binding to a group of lights. ` +
    `With the SNZB-01M, the lights responded. With the SNZB-01P, they never did: it stored the binding and then ignored it. ` +
    `Only someone who tried it could tell.\n\n` +
    `If you use direct bindings with this device, please share them too. ` +
    `In ZHA Bindings Manager or Zigbee Network Manager (1.17 or later), use the notice at the top of the card, or **Share** in the Bindings tab. ` +
    `Whether the device accepted each binding is read automatically, and you just say whether it works. ` +
    `Only models, firmware and clusters are shared, never names or addresses.\n\n` +
    `That's the answer people look for before they buy a remote or switch, and it's the part of the database with the fewest contributions so far. ` +
    `Every binding helps, even for combinations others have already reported.\n\n` +
    `How to share your bindings: ${CONTRIBUTE_URL}`
  );
}

const isoDaysAgo = (days, now = new Date()) =>
  new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);

async function search(github, q) {
  return github.paginate(github.rest.search.issuesAndPullRequests, { q, per_page: 100 });
}

// Has this person ever shared a binding report?
async function hasSharedBindings(github, repo, login) {
  const items = await search(github, `repo:${repo.owner}/${repo.repo} is:issue author:${login} in:title "${BINDING_PREFIX}"`);
  return items.some((i) => (i.title || "").startsWith(BINDING_PREFIX));
}

// Have they ever been asked, on any of their scans?
async function everAsked(github, repo, login) {
  const issues = await search(github, `repo:${repo.owner}/${repo.repo} is:issue author:${login} in:title "${DEVICE_PREFIX}"`);
  for (const issue of issues) {
    const comments = await github.paginate(github.rest.issues.listComments, {
      ...repo,
      issue_number: issue.number,
      per_page: 100,
    });
    if (comments.some((c) => (c.body || "").includes(ANY_ASK))) return true;
  }
  return false;
}

// Should the follow-up ask this person? Only once, ever.
async function shouldFollowUp(github, repo, login) {
  if (!login || login.toLowerCase() === repo.owner.toLowerCase()) return false;
  if (await hasSharedBindings(github, repo, login)) return false;
  return !(await everAsked(github, repo, login));
}

// Everyone whose scan was merged (issue closed as completed) in the last
// `days` days, with their most recent such issue. Bots and the repo owner
// are left out.
async function recentSubmitters(github, repo, days, now = new Date()) {
  const since = isoDaysAgo(days, now);
  const items = await search(
    github,
    `repo:${repo.owner}/${repo.repo} is:issue is:closed reason:completed in:title "${DEVICE_PREFIX}" created:>=${since}`
  );
  const latest = new Map();
  for (const i of items) {
    if (!(i.title || "").startsWith(DEVICE_PREFIX) || i.pull_request) continue;
    const login = i.user && i.user.login;
    if (!login || i.user.type === "Bot" || login.toLowerCase() === repo.owner.toLowerCase()) continue;
    const prev = latest.get(login);
    if (!prev || i.created_at > prev.created_at) latest.set(login, i);
  }
  return [...latest.values()]
    .map((i) => ({ login: i.user.login, issue: i.number, device: deviceFromTitle(i.title), created_at: i.created_at }))
    .sort((a, b) => a.login.localeCompare(b.login));
}

module.exports = {
  MARKER,
  FOLLOW_UP_MARKER,
  DEVICE_PREFIX,
  BINDING_PREFIX,
  CONTRIBUTE_URL,
  askText,
  deviceFromTitle,
  hasSharedBindings,
  everAsked,
  shouldFollowUp,
  recentSubmitters,
};
