const test = require("node:test");
const assert = require("node:assert/strict");
const { parseForm, requestFromIssue } = require("./test-requests.cjs");

const body = `### Who is asking?

A manufacturer (I work for the company that makes the device)

### What kind of help?

Verify a firmware improvement

### Manufacturer

SONOFF

### Device keys

https://zigbee.solgaard.uk/d/sonoff/snzb-01m.html, ewelink/snzb-01p

### Question to answer

Does Toggle work on 1.2.0?

### Why it matters

_No response_

### What to test

Bind and press.

### How many homes would answer it?

3 homes`;

test("issue form is parsed, device keys cleaned, maker requests marked", () => {
  assert.equal(parseForm(body)["Why it matters"], "");
  const { errors, request } = requestFromIssue({ number: 7, body, html_url: "https://github.com/x/y/issues/7" });
  assert.deepEqual(errors, []);
  assert.deepEqual(request.devices, ["sonoff/snzb-01m", "ewelink/snzb-01p"]);
  assert.equal(request.origin, "manufacturer_request");
  assert.equal(request.requested_by, "SONOFF");
  assert.equal(request.objective.homes, 3);
});

test("a request without devices is refused", () => {
  const { errors } = requestFromIssue({ number: 8, body: "### Device keys\n\nthe orb\n\n### Question to answer\n\nQ?" });
  assert.equal(errors.length, 1);
});
