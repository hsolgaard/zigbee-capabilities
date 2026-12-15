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
