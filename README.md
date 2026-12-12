# ZHA Device Capabilities

[Zigbee Capabilities website](https://zigbee.solgaard.uk/)

A community-contributed, openly-licensed dataset of confirmed Zigbee device
capabilities — which clusters, commands, and attributes a specific
device/firmware combination actually supports, gathered from real live
device scans rather than manufacturer documentation (which is often
incomplete, wrong, or nonexistent for these devices).

This repo is not tied to any one tool. It exists so that anyone working
with Zigbee devices — Home Assistant/ZHA users, zigbee2mqtt users, quirk
authors, other Lovelace cards, or anything else — can look up what a device
is actually capable of instead of re-discovering it themselves.

It's maintained alongside [zha-bindings-manager](https://github.com/hsolgaard/zha-bindings-manager),
the Lovelace card that originated it, but the data itself is independent
and free to use in any project.

## What's in a record

Each record describes one manufacturer/model (optionally split further by
firmware, since capability can change between firmware versions):

- **Identity** — manufacturer, model, and hardware-level identifiers
  (`sw_build_id`/`app_version`, `hw_version`, `date_code`) where available,
  since the same model name is sometimes sold across genuinely different
  hardware revisions.
- **Per-endpoint signature** — profile ID, device type, and the input/output
  cluster list for each endpoint.
- **Per-cluster command support** — which commands a cluster confirms it
  accepts (`commands_received`) and, where discoverable, generates
  (`commands_generated`).
- **Per-cluster attribute support** — which attributes a cluster confirms it
  exposes.
- **Provenance** — submission date, and the scanning tool/library versions
  used (e.g. zha_toolkit version, zigpy version if known), so a record can
  be judged against known fixes rather than treated as timeless truth.

Since schema 2 (ZHA Bindings Manager 1.14.0), every submission (scans,
binding tests, device answers, network reports) also carries:

- **`installation_id`** — 16 random hex characters, made once per Home
  Assistant install (per browser without the integration). Not derived from
  any address; it only links one home's submissions, so the site can count
  homes rather than submissions.
- **`environment`** — system (`zha`), Home Assistant and zigpy versions,
  radio type, the coordinator's make, model and firmware, and the card and
  integration versions.

Scans also add `identity.registry_firmware` (the firmware Home Assistant's
device registry holds, used when the scan couldn't read it), `device` (role,
power source, manufacturer code, quirk class name) and, when known,
`observed` (a binding summary with counts and the makes and models of bound
devices only, and whether the device uses the coordinator as its update
server). See `.github/scripts/context.cjs` for exactly what's kept.

## What's deliberately excluded

No IEEE or network address, no entity IDs, no area/room names, no network
topology, no names or addresses of bound devices, and nothing else that
identifies a specific installation or person. The installation ID links one
home's submissions together but says nothing about the home. This dataset describes what a device *model* can do — never
anything about a specific device owner's network. Submissions containing
anything beyond device-capability data will be rejected.

## Structure

```
data/{manufacturer}/{model}.json
schema/capability-record.schema.json   (coming soon)
```

One JSON file per manufacturer + model, lowercase, hyphenated, with unsafe
filename characters stripped. Example:

```
SONOFF ZBMINIR2        ->  data/sonoff/zbminir2.json
IKEA of Sweden Vallhorn ->  data/ikea-of-sweden/vallhorn.json
```

Each file holds two sections:

```json
{
  "observations": [ /* every individual scan submitted, kept as-is, never overwritten */ ],
  "capabilities": { /* computed summary, grouped by endpoint + firmware */ }
}
```

`observations` is the raw evidence log — every submission for this
manufacturer/model lands here, including repeat scans and different
firmware versions, so nothing is ever silently discarded or overwritten.
`capabilities` is a computed summary derived entirely from `observations`,
grouped by endpoint and firmware build, showing which commands each
endpoint confirms it supports. If two observations for the same
endpoint+firmware genuinely disagree on whether a command is present, it's
marked `conflicting` rather than one answer silently winning — that's a
signal worth a second look, not a bug. This is what makes the dataset both
a complete history and something you can query directly for "what does
this device support."

## Contributing

**Automatically:** if you're using a tool that supports it (e.g.
zha-bindings-manager's "Share this scan" feature), it will generate a
pre-filled GitHub issue with your scan data for you to review and submit.

**Compressed submissions.** A link can only pre-fill a few thousand
characters, so when the plain JSON is too long, the tools (ZHA Bindings
Manager, Zigbee Network Manager and the Zigbee Capabilities Scanner 1.19.0+)
send it as a ` ```zcd-deflate ` block instead: the same compact JSON,
raw-DEFLATE compressed and base64url encoded. The issue also carries a
plain-text summary above the block, the import workflow posts the unpacked
JSON on the issue, and [zigbee.solgaard.uk/check.html](https://zigbee.solgaard.uk/check.html)
unpacks a block in your browser. A plain ` ```json ` block still works.

**Manually:** open a new issue labeled `device-submission` with your
manufacturer, model, firmware version, and the cluster/command/attribute
data you've confirmed.

By submitting, you dedicate your submission to the public domain under CC0 1.0 (see [Licence](#licence)).

Submissions are reviewed before being merged into `data/` — there may be a
delay between submitting and the data actually appearing here. This is a
manual process for now; it may become more automated as submission volume
grows.

## Behaviour reports

Some things can't be read from a device, only tested. The first is whether a remote accepts and uses **group
bindings**: some remotes only bind to individual lights, some only to a group, and some store a group binding but
never send to it.

ZHA Bindings Manager's "Control lights with this remote" flow (1.1.0+) tests this and offers to share the result as a
`[Behaviour Report]` issue. The ingest workflow stores it in the device's file under `behaviour_reports` (separate
from scan `observations`), and the index rebuild summarises all reports into `data/behaviour.json`, keyed
`<manufacturer_slug>/<model_slug>`, with counts per result (`works`, `partial`, `stored_ignored`, `rejected`) overall
and per firmware. Reports contain the model, firmware, endpoint, clusters, number of lights and result only: no names,
areas or addresses. Each issue counts once; identical results from different people count separately.

Two submissions for a model that isn't in the database yet (a binding test and a scan a few minutes apart, say) each
create the model's file, so once the first is merged the second PR conflicts. After every merge into `main`,
`.github/workflows/refresh-conflicting-submissions.yml` finds open submission PRs that conflict and runs the ingest
again for their issue, which rebuilds the PR from the latest `main` and adds the submission to the merged file. To do
it by hand: **Actions → Ingest device submission → Run workflow**, with the issue number.

## Device answers

A scan shows what a device says it can do. It can't show how it behaves once it's on someone's network: whether it
stays connected, what a press really sends, whether it honours its power-on setting, how long its batteries last.
Device answers fill that gap: people who own a device answer a few questions about it.

- **The questions** are in `data/questions.json`, shared by every tool that asks them. Each has a stable id and preset
  answers, and applies to certain device types (remote, wall switch, switch module, light, plug, blind, sensor) and uses. The first
  question is always what the device is used for: a rocker wired to a light and the same rocker used as a remote get
  different questions, and their answers are kept apart.
- **Answering:** ZHA Bindings Manager asks them in a device's side panel (filling in the firmware itself), or anyone
  can use the [Device answers issue form](../../issues/new?template=device-answers.yml), whatever Zigbee system they
  use. The form is generated from `questions.json` by `.github/scripts/build-issue-form.cjs`.
- **Firmware:** every answer is stored with the device's firmware version, and summaries are always per firmware.
- **Free text** ("Other" answers and a tip, up to 280 characters) is cleaned of addresses, e-mail addresses and links,
  and listed in the submission PR for review. It's only published once the PR is merged.
- **Ratings** (1–5, "ignoring price, how good is it at what you use it for?") are shown as a spread, and averaged only
  once 3 people with the same firmware and use have rated.
- **Storage:** each submission is kept in the device's file under `device_answers`. The index rebuild summarises them
  into `data/answers.json`, keyed `<manufacturer_slug>/<model_slug>`, then by firmware and use, with counts per
  answer. `scan_linked` says whether a capability scan for the same firmware is in the database.
- No names, areas or addresses are collected. Like everything shared, answers are contributed under CC0 and published as open data (see [Licence](#licence)).

## Network reports

Some remotes stop controlling a light although the binding is still in their table, and removing and re-adding it
fixes it. One theory: the light's short (network) address changed, and a battery remote, which never hears the light
announce its new address, keeps sending to the old one. Network reports collect the evidence to prove or disprove
that across many networks.

- ZHA Bindings Manager (1.10.0+) records every device's short-address changes and the presses where a remote's
  directly bound light didn't follow. When addresses change, the card offers to share an anonymised report, which
  the user reviews and submits as a `[Network Report]` issue.
- A report lists each device's manufacturer, model, firmware, power source and role, how many times its address
  changed (and how many hours into the recording), which remote/light pairs missed presses, and whether the light's
  address had changed since the last press that worked. Devices are numbered (d1, d2…): no IEEE or network
  addresses, names, areas or times of day. The coordinator's make, model and firmware are included.
- Each report is kept as `data/network-reports/issue-<n>.json`. The index rebuild summarises them in
  `data/network-reports.json`: address changes per coordinator and firmware, per device model and firmware, and
  missed presses per remote model, including how many came after the light's address changed.

## Known issues

`data/known-issues.json` lists problems people observed, per manufacturer, model and firmware, built by the index
rebuild (`.github/scripts/known-issues.cjs`) from what's already in the database:

- **binding tests** that were accepted but ignored, refused or only partly worked;
- **device answers** that describe a problem (drops off, presses missed, lost its bindings…);
- **scans**: a mains device whose signature lists the firmware update server cluster (0x0019) as an input, so it can
  capture other devices' update requests;
- **firmware**: a standard cluster a newer firmware no longer lists;
- **network reports**: remotes whose presses a bound light didn't follow.

Each entry says how many reports it rests on, links to the submissions, and, where the firmware versions involved can
be put in order (1.0.6, 0x00001006 or plain numbers, one kind at a time), the firmware that **fixed** or **broke** it.
A binding test that fails although the device declares it can send those commands is marked as contradicting the
device's own signature; one it doesn't declare is marked as probably not supported by design. The only hand-written
input is `data/known-issue-links.json`, which adds links to existing reports elsewhere. The website shows the list on
`issues.html` and on each device's card.

## Zigbee2MQTT model map

`data/z2m-models.json` says which Zigbee2MQTT product code each device belongs to, generated weekly from Zigbee2MQTT's
own device definitions ([zigbee-herdsman-converters](https://github.com/Koenkk/zigbee-herdsman-converters), MIT
licence) by `.github/workflows/z2m-model-map.yml`. Nothing in it is edited by hand. Devices report a Zigbee model
string (what ZHA shows, for example `CH2AX/SWITCH/1`), while zigbee2mqtt.io names device photos by product code
(`41E2PBSWMZ/356PB2MBTZ`); only about a third of the two match. `models` maps model strings to product codes, and
`fingerprints` maps `"<manufacturer>|<model>"` for Tuya-style devices whose model string is shared by many products.

## Using this data

Every record is a plain static JSON file, fetchable directly (e.g. via
`raw.githubusercontent.com`) with no authentication and no API rate limits.
Point any tool at the file for the device you care about.

## Licence

**From 7 December 2026, the data is published under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/) (CC BY 4.0)** ([LICENSE](LICENSE)). Use it in any project, commercial or otherwise, as long as you credit the source, for example:

> Data: Zigbee Capabilities (zigbee.solgaard.uk), CC BY 4.0

**Data published before 7 December 2026 stays dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)** ([LICENSE-CC0](LICENSE-CC0)). A CC0 dedication can't be withdrawn, so anything you took from the repository before that date remains free to use without credit.

**Contributions.** When you share a scan, a binding test, device answers or a network report, you dedicate your submission to the public domain under CC0 1.0. That lets the project publish the combined data under CC BY 4.0, and share it with other open projects on the terms they need. What you share stays open either way.

Want to use the data in another project and need different terms? Open an issue or e-mail lab@solgaard.uk.
