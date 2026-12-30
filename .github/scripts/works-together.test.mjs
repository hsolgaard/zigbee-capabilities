// The works-together grid counts unique pairs of models, like the list (UAT 28).
import test from "node:test";
import assert from "node:assert/strict";
import { gridCounts, waysText, groupPairs } from "../../docs/uat/works-together-data.js";

const P = (s, t, mode, yes, homes) => ({ mode, source: { key: s, model: s }, target: { key: t, model: t }, works: { yes, no: 0, some: 0, not_sure: 0 }, accepted: 1, refused: 0, reports: yes, homes });
const typeOf = () => "x";

test("a pair bound directly and through a group counts once, with both ways", () => {
  const pairs = [P("a/s", "b/t", "direct", 3, 1), P("a/s", "b/t", "group", 1, 1), P("a/s", "c/u", "group", 2, 2)];
  const c = gridCounts(pairs, typeOf)["x|x"];
  assert.equal(c.pairs, 2);
  assert.equal(c.works, 2);
  assert.equal(c.proven, 1);
  assert.equal(c.direct, 1);
  assert.equal(c.group, 2);
  const [g] = groupPairs(pairs.slice(0, 2));
  assert.equal(waysText(g), "Works directly and through a group");
});

test("a working pair in 1 home says how many separate bindings worked there; 2 homes is still Proven (UAT 32)", async () => {
  const { kindText } = await import("../../docs/uat/issues-data.js");
  const T = { good: "Works" };
  assert.equal(kindText("good", 1, T), "Works in 1 home");
  assert.equal(kindText("good", 1, T, 1), "Works in 1 home");
  assert.equal(kindText("good", 1, T, 13), "Works in 1 home, 13 bindings");
  assert.equal(kindText("good", 2, T, 13), "Proven");
});

test("a pair fixed by a firmware update shows as working from that firmware (2026.12.30)", async () => {
  const m = await import("../../docs/uat/works-together-data.js");
  const p = {
    source: { model: "SNZB-01P" }, target: { model: "ZBMINIR2" },
    accepted: 4, refused: 0, works: { yes: 2, some: 0, no: 2, not_sure: 0 },
    by_firmware: { "2.2.0|1.1.1": { source: "2.2.0", target: "1.1.1", works: { yes: 0, some: 0, no: 2, not_sure: 0 } }, "2.2.2|1.1.1": { source: "2.2.2", target: "1.1.1", works: { yes: 2, some: 0, no: 0, not_sure: 0 } } },
  };
  assert.equal(m.pairKind(p), "good");
  assert.equal(m.firmwareNote(p), "From SNZB-01P firmware 2.2.2; didn't work on 2.2.0.");
  const same = { ...p, by_firmware: { "2.2.2|1.1.1": { source: "2.2.2", target: "1.1.1", works: { yes: 2, some: 0, no: 2, not_sure: 0 } } } };
  assert.equal(m.pairKind(same), "warn");
  assert.equal(m.firmwareNote(same), "");
});
