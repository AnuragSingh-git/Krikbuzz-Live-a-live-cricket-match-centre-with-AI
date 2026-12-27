import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFixture, normalizeMatchDetail } from "../src/providers/sportscore.js";

test("normalizes a SportScore fixture", () => {
  const result = normalizeFixture({
    match: {
      slug: "india-vs-sri-lanka",
      home: "India",
      away: "Sri Lanka",
      home_score: "191/8",
      away_score: "161/7",
      status: "finished",
      competition: "T20 Series India vs. Sri Lanka"
    }
  });
  assert.equal(result.slug, "india-vs-sri-lanka");
  assert.equal(result.home, "India");
  assert.equal(result.away, "Sri Lanka");
  assert.equal(result.homeScore, "191/8");
});

test("normalizes commentary balls without inventing unavailable details", () => {
  const result = normalizeMatchDetail({
    match: {
      slug: "india-vs-sri-lanka",
      home: "India",
      away: "Sri Lanka",
      home_score: "191/8",
      away_score: "161/7",
      cricket_commentary: { innings: [{ inning: 1, team: "home", overs: [{ over: 2, balls: [{ ball: 1, runs: 1 }, { ball: 2, runs: 4, extras: 1, wide: true }] }] }] }
    }
  });
  assert.equal(result.balls.length, 2);
  assert.equal(result.balls[0].totalRuns, 1);
  assert.equal(result.balls[0].legal, true);
  assert.equal(result.balls[1].totalRuns, 5);
  assert.equal(result.balls[1].legal, false);
  assert.equal(result.ballByBallAvailable, true);
});


test("normalizes current widget-style match envelopes", () => {
  const result = normalizeFixture({
    id: "match-123",
    match: {
      slug: "india-vs-australia",
      home: "India",
      away: "Australia",
      home_score: "120/3",
      away_score: "—",
      status: "live"
    }
  });
  assert.equal(result.slug, "india-vs-australia");
  assert.equal(result.name, "India vs Australia");
  assert.equal(result.status, "live");
});

test("keeps widget summary rows even when no provider id or slug is included", () => {
  const result = normalizeFixture({
    home: "India",
    away: "Sri Lanka",
    home_score: "191/8",
    away_score: "161/7",
    status: "finished",
    competition: "T20 Series India vs Sri Lanka",
    time: "2026-12-24T13:30:00+00:00"
  });
  assert.equal(result.home, "India");
  assert.equal(result.away, "Sri Lanka");
  assert.equal(result.homeScore, "191/8");
  assert.equal(result.awayScore, "161/7");
  assert.match(result.slug, /^local-/);
  assert.equal(result.providerKey, null);
});

test("preserves provider id separately from the local UI key", () => {
  const result = normalizeFixture({ id: "match-123", home: "India", away: "Australia" });
  assert.equal(result.providerKey, "match-123");
  assert.equal(result.providerKeyType, "id");
  assert.match(result.slug, /^id-/);
});
