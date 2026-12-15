// One testing opportunity (UAT 26): the question, what's known, who can
// help, what to test, how to share a result, progress from qualifying
// evidence, what happens next, and text to post in an existing community.
import { fetchOpportunities, progressHtml, statusChip, promiseChip, contributeHtml, shareText, ORIGIN_TEXT, EVIDENCE_ORIGIN, REPO_URL } from "./opportunities-data.js?v=2026.12.15";
import { escapeHtml as esc, deviceUrl } from "./evidence.js?v=2026.12.15";

const $ = (id) => document.getElementById(id);
const devLink = (d) => (d && d.manufacturer && d.model ? `<a href="${esc(deviceUrl(d.manufacturer, d.model))}">${esc(d.model)}</a>` : d ? esc(d.model || d.key || "") : "");

function nextText(o, done) {
  if (done) return "This question is answered. The outcome is kept here and on the device pages, so future buyers see it.";
  switch (o.status) {
    case "awaiting_firmware":
      return "Nothing to test yet. As soon as a scan, binding test or owner answer shows the new firmware, this page asks owners to check it.";
    case "mixed":
      return "Results disagree, so both are kept. The next step is finding what differs (firmware, settings, platform). More results, good or bad, help narrow it down.";
    case "more_needed":
      return `Once ${o.progress.target} homes have a result, this is marked as answered, and the device pages show it as proven (or not).`;
    default:
      return "When owners share matching results, they're counted here automatically. Once enough homes agree, the outcome is published and kept.";
  }
}

function render(o, doc, done) {
  document.title = `${o.question} - Zigbee Capabilities`;
  const st = o.statement ? doc.statements.find((s) => s.id === o.statement) : null;
  const promise = st && (st.promises || []).find((p) => p.id === o.promise);
  const ev = o.evidence || {};
  const links = o.links || {};
  const devs = [o.source, o.target].filter(Boolean);
  const share = shareText(o);
  $("opp-body").innerHTML = `
    <section class="opp-top">
      <p>${statusChip(o)} <span class="muted small">${esc(o.category_text || "")} · ${esc(ORIGIN_TEXT[o.origin] || "")}${o.requested_by ? ` (${esc(o.requested_by)})` : ""}</span></p>
      <p class="muted small opp-kicker">What we're trying to establish</p>
      <h2 class="opp-title">${esc(o.question)}</h2>
      ${done ? `<p class="opp-outcome"><strong>Outcome:</strong> ${esc(o.outcome)}</p>` : progressHtml(o)}
    </section>
    ${o.why ? `<section><h3>Why this matters</h3><p>${esc(o.why)}</p></section>` : ""}
    <section><h3>What we already know</h3>
      ${o.known ? `<p>${esc(o.known)}</p>` : `<p class="muted">Nothing recorded yet beyond the request.</p>`}
      ${
        st
          ? `<div class="statement st-${esc(st.status)}">
              <p><span class="muted">What ${esc(st.maker)} said:</span> ${esc(st.said)} <a href="${esc(st.url)}" target="_blank" rel="noopener">${esc(st.where)} ↗</a></p>
              ${st.by ? `<p class="small muted">${st.verified === false ? `<span class="chip chip-part">Not verified</span> ` : ""}${esc(st.by)}</p>` : ""}
              ${(st.updates || []).length ? `<p><span class="muted">Latest, ${esc(st.updates[st.updates.length - 1].date)}:</span> ${esc(st.updates[st.updates.length - 1].text)}</p>` : ""}
              <ul class="promise-list">${(st.promises || []).map((p) => `<li>${esc(p.label)} ${promiseChip(p)}${p.id === o.promise ? ` <span class="muted small">(this request)</span>` : ""}</li>`).join("")}</ul>
              <p class="small muted">Each change is checked on its own: a switching test doesn't confirm Toggle or dimming.</p>
            </div>`
          : ""
      }
      ${devs.length ? `<p class="small">Devices: ${devs.map(devLink).join(" → ")}${links.pair ? ` · <a href="${esc(links.pair)}">How this pair works so far</a>` : ""}</p>` : ""}
      ${promise && promise.evidence && promise.evidence.origin ? `<p class="small muted">Evidence type: ${esc(EVIDENCE_ORIGIN[promise.evidence.origin] || promise.evidence.origin)}</p>` : ""}
    </section>
    <section><h3>Who can help</h3>
      <ul>
        ${(o.needs && o.needs.devices ? o.needs.devices : o.devices || [])
          .map((k) => {
            const d = devs.find((x) => x.key === k);
            return `<li>Owners of ${d && d.manufacturer ? `${esc(d.manufacturer)} ${devLink(d)}` : `<code>${esc(k)}</code>`}</li>`;
          })
          .join("")}
        ${o.needs && o.needs.firmware ? `<li>On firmware <strong>${esc(o.needs.firmware)}</strong></li>` : ""}
        ${o.needs && o.needs.firmware_after ? `<li>On firmware newer than ${esc(o.needs.firmware_after.join(", "))}</li>` : ""}
        ${o.needs && o.needs.mode ? `<li>Using ${o.needs.mode === "group" ? "group" : o.needs.mode === "any" ? "direct or group" : "direct"} binding</li>` : ""}
        ${o.needs && o.needs.targets ? `<li>With ${esc(o.needs.targets)}</li>` : ""}
      </ul>
      <p class="small muted">On ZHA, ZHA Bindings Manager can check your own devices against this list on your system, without sending your device list anywhere.</p>
    </section>
    ${o.test ? `<section><h3>What to test</h3><p>${esc(o.test)}</p><p class="small muted">Only test what you're comfortable changing. If a test means changing a binding you rely on, note how it's set up first so you can put it back.</p></section>` : ""}
    ${done ? "" : `<section><h3>How to contribute</h3>${contributeHtml(o)}</section>`}
    <section><h3>Progress so far</h3>
      ${
        ev && (ev.reports || ev.homes)
          ? `<p>${ev.homes ? `${ev.homes} home${ev.homes === 1 ? "" : "s"} with a result` : "Results from homes not yet identified"}${ev.reports ? `, ${ev.reports} result${ev.reports === 1 ? "" : "s"} in all` : ""}.</p>
             ${ev.works ? `<p class="small">Worked ${ev.works.yes || 0}, didn't ${ev.works.no || 0}, partly ${ev.works.some || 0}, not sure ${ev.works.not_sure || 0}.</p>` : ""}
             ${ev.positive != null ? `<p class="small">Confirming ${ev.positive}, against ${ev.negative || 0}${(ev.firmware || []).length ? `, on firmware ${esc(ev.firmware.join(", "))}` : ""}.</p>` : ""}`
          : `<p class="muted">No qualifying results yet.</p>`
      }
      <p class="small muted">Counted from shared results only: views, replies and interest don't count, and one home's repeated tests count once.</p>
    </section>
    <section><h3>What happens next</h3><p>${esc(nextText(o, done))}</p></section>
    ${
      done
        ? ""
        : `<section><h3>Ask in a community</h3>
      <p class="small">Post this where people with these devices already talk. Keep the conversation there; this page collects the results.</p>
      <textarea class="share-text" id="share" rows="8" readonly>${esc(share)}</textarea>
      <p><button type="button" class="btn btn-small" id="copy-share">Copy</button>${links.issue ? ` <a class="btn btn-small" href="${esc(links.issue)}" target="_blank" rel="noopener">Discuss on GitHub</a>` : ""}${links.discussion ? ` <a class="btn btn-small" href="${esc(links.discussion)}" target="_blank" rel="noopener">Existing discussion</a>` : ""}</p>
    </section>`
    }
    <p class="small"><a href="help.html">All testing requests</a> · Something wrong here? <a href="${esc(REPO_URL)}/issues/new?template=site-problem.yml" target="_blank" rel="noopener">Report it</a></p>`;
  const btn = $("copy-share");
  if (btn)
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(share);
        btn.textContent = "Copied";
      } catch (e) {
        $("share").select();
      }
    });
}

async function init() {
  const id = new URLSearchParams(location.search).get("id");
  const doc = await fetchOpportunities();
  if (doc.failed) {
    $("opp-body").innerHTML = `<p class="muted">Couldn't load this request right now. Try reloading.</p>`;
    return;
  }
  const open = doc.opportunities.find((o) => o.id === id);
  const done = doc.completed.find((o) => o.id === id);
  if (!open && !done) {
    $("opp-body").innerHTML = `<p>This request isn't listed any more. It may have been answered under another request, or the evidence behind it changed.</p><p><a href="help.html">See all testing requests</a></p>`;
    return;
  }
  render(open || done, doc, !open);
}
init();
