import test from "node:test";
import assert from "node:assert/strict";
import { calculateTopScorer } from "../src/providers/stats.js";

test("calculates top scorer from actual ball-by-ball batter runs", () => {
  const top = calculateTopScorer({ balls: [
    { batter: "A Player", runs: 4 }, { batter: "B Player", runs: 6 },
    { batter: "A Player", runs: 3 }
  ] });
  assert.deepEqual(top, { name: "A Player", runs: 7 });
});

test("reads top scorer from a batting scorecard when commentary is absent", () => {
  const top = calculateTopScorer({ balls: [], scorecard: { innings: [{
    batting: [
      { batter: "A Player", runs: 42, balls: 30, fours: 4 },
      { batter: "B Player", runs: 67, balls: 45, fours: 6 }
    ]
  }] } });
  assert.deepEqual(top, { name: "B Player", runs: 67 });
});

test("returns null when provider supplies no batting facts", () => {
  assert.equal(calculateTopScorer({ balls: [], scorecard: null }), null);
});
