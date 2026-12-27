const BASE_URL = "https://sportscore.com";
const USER_AGENT = process.env.SPORTSCORE_USER_AGENT || "KrikbuzzLive/1.0 (cricket fan application)";
const cache = new Map();

async function getJson(path, ttlMs = 30_000) {
  const url = `${BASE_URL}${path}`;
  const cached = cache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`SportScore returned HTTP ${response.status}`);
    const value = await response.json();
    cache.set(url, { value, expiresAt: Date.now() + ttlMs });
    return value;
  } finally {
    clearTimeout(timeout);
  }
}

const pick = (...values) => values.find(v => v !== undefined && v !== null && v !== "");
const cleanText = (value, fallback = null) => {
  if (value === undefined || value === null) return fallback;
  const text = typeof value === "object"
    ? pick(value.name, value.full_name, value.short_name, value.title, value.display_name)
    : value;
  if (text === undefined || text === null) return fallback;
  const normalized = String(text).trim();
  return !normalized || /^(undefined|null)$/i.test(normalized) ? fallback : normalized;
};
const objectName = value => typeof value === "string" ? value : pick(value?.name, value?.short_name, value?.title, "Unknown");
const unwrapList = payload => {
  if (Array.isArray(payload)) return payload;
  for (const value of [
    payload?.matches, payload?.fixtures, payload?.results, payload?.events,
    payload?.data?.matches, payload?.data?.fixtures, payload?.data?.results,
    payload?.data?.events, payload?.data
  ]) {
    if (Array.isArray(value)) return value;
  }
  return [];
};

const slugify = value => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);

function providerReferenceFromUrl(value) {
  if (!value || typeof value !== "string") return null;
  try {
    const url = new URL(value, BASE_URL);
    const queryId = url.searchParams.get("id");
    const querySlug = url.searchParams.get("slug");
    if (queryId) return { key: queryId, type: "id" };
    if (querySlug) return { key: querySlug, type: "slug" };
    const parts = url.pathname.split("/").filter(Boolean);
    // SportScore match URLs generally end in the stable match slug/id.
    const candidate = parts.at(-1);
    if (candidate && !["cricket", "match", "matches", "live"].includes(candidate.toLowerCase())) {
      return { key: candidate, type: "slug" };
    }
  } catch { /* Ignore malformed provider URLs. */ }
  return null;
}

export function normalizeFixture(item) {
  const match = item?.match || item?.fixture || item || {};
  const cricket = match.cricket || item?.cricket || {};
  // SportScore's widget list commonly returns home/away as plain strings,
  // and some list summaries omit a match slug/id entirely.
  const homeObj = pick(match.home, match.home_team, match.teams?.home, match.team_home, {});
  const awayObj = pick(match.away, match.away_team, match.teams?.away, match.team_away, {});
  const homeName = objectName(homeObj);
  const awayName = objectName(awayObj);
  const homeCricket = cricket.home || {};
  const awayCricket = cricket.away || {};
  const homeScore = pick(match.home_score, match.home_score_text, match.home_innings?.score,
    match.score?.home, homeObj?.score,
    homeCricket.runs !== undefined ? `${homeCricket.runs}/${pick(homeCricket.wickets, 0)}` : null, "—");
  const awayScore = pick(match.away_score, match.away_score_text, match.away_innings?.score,
    match.score?.away, awayObj?.score,
    awayCricket.runs !== undefined ? `${awayCricket.runs}/${pick(awayCricket.wickets, 0)}` : null, "—");
  const providerId = pick(match.id, item?.id, match.match_id, item?.match_id, match.fixture_id, item?.fixture_id, match.event_id, item?.event_id, null);
  const providerSlug = pick(match.slug, match.match_slug, item?.slug, item?.match_slug, null);
  const urlReference = providerReferenceFromUrl(pick(match.url, item?.url, match.match_url, item?.match_url, null));
  const providerKey = providerId != null ? String(providerId) : providerSlug ? String(providerSlug) : urlReference?.key || null;
  const providerKeyType = providerId != null ? "id" : providerSlug ? "slug" : urlReference?.type || null;
  const time = pick(match.time, match.start_time, match.date, match.datetime, null);
  // Keep list-only matches visible even when the provider omits an identifier.
  // This synthetic key is for React selection only and is NEVER sent upstream.
  const localKey = `local-${slugify(`${homeName}-${awayName}-${time || match.status || "match"}`) || "match"}`;
  const slug = providerSlug ? String(providerSlug) : providerId != null ? `id-${slugify(providerId)}` : localKey;
  return {
    slug,
    providerKey,
    providerKeyType,
    id: providerId,
    name: `${homeName} vs ${awayName}`,
    home: homeName,
    away: awayName,
    homeScore: String(homeScore),
    awayScore: String(awayScore),
    status: String(pick(match.status_text, match.status, match.state, match.match_status, "Scheduled")),
    result: String(pick(match.result_text, match.winner, "")),
    competition: String(pick(match.competition?.name, match.competition, match.league?.name, match.tournament, "Cricket")),
    time,
    venue: pick(match.venue?.name, match.venue, null),
    homeLogo: pick(match.home_logo, homeObj?.logo, null),
    awayLogo: pick(match.away_logo, awayObj?.logo, null),
    providerUrl: pick(match.url, item?.url, null)
  };
}

function isLegal(ball) {
  if (typeof ball.legal === "boolean") return ball.legal;
  if (typeof ball.is_legal === "boolean") return ball.is_legal;
  const extras = ball.extras || {};
  return !(ball.wide || ball.no_ball || ball.noball || extras.wide || extras.no_ball || extras.noballs);
}

function parseOverAndBall(overValue, ballValue, index) {
  // Some feeds encode cricket notation as a decimal-looking string, e.g. "13.4".
  // It is notation (13 overs, ball 4), not a decimal over count.
  const notation = typeof overValue === "string" ? overValue.match(/^(\d+)\.(\d)$/) : null;
  if (notation) return { over: Number(notation[1]), ball: Number(ballValue ?? notation[2]) };
  if (typeof overValue === "number" && !Number.isInteger(overValue)) {
    const whole = Math.floor(overValue);
    const fraction = Math.round((overValue - whole) * 10);
    if (fraction >= 1 && fraction <= 6) return { over: whole, ball: Number(ballValue ?? fraction) };
  }
  return { over: Number(overValue ?? 0) || 0, ball: Number(ballValue ?? (index + 1)) || (index + 1) };
}

export function hasDeliveryContext(ball) {
  return Boolean(cleanText(ball?.commentary) || cleanText(ball?.batter) || cleanText(ball?.bowler) || ball?.wicket);
}

export function normalizeMatchDetail(payload, fallback = {}) {
  const match = payload?.match || payload?.data?.match || payload?.fixture || payload?.data || payload || {};
  const base = normalizeFixture({ ...fallback, match: { ...fallback, ...match } });
  const commentary = match.cricket_commentary || payload?.cricket_commentary || payload?.data?.cricket_commentary || {};
  const innings = Array.isArray(commentary.innings) ? commentary.innings : [];
  const balls = [];
  for (const inning of innings) {
    const overGroups = Array.isArray(inning.overs) ? inning.overs : [];
    for (const overGroup of overGroups) {
      const deliveries = Array.isArray(overGroup.balls) ? overGroup.balls : [];
      for (const delivery of deliveries) {
        const extrasValue = delivery.extras;
        const extras = typeof extrasValue === "number" ? extrasValue : Number(pick(extrasValue?.total, delivery.extra_runs, 0)) || 0;
        const runsValue = pick(delivery.batter_runs, delivery.off_bat, delivery.runs, 0);
        const runs = Number(typeof runsValue === "object" ? pick(runsValue?.batter, runsValue?.off_bat, runsValue?.total, 0) : runsValue) || 0;
        const totalValue = pick(delivery.total_runs, delivery.total, null);
        const totalRuns = totalValue == null ? runs + extras : (Number(totalValue) || 0);
        const wicketValue = pick(delivery.wicket, delivery.is_wicket, delivery.dismissal, false);
        const wicket = wicketValue === true || (typeof wicketValue === "object" && wicketValue !== null) || /^(1|true|yes|wicket)$/i.test(String(wicketValue));
        const notation = parseOverAndBall(pick(overGroup.over, overGroup.over_number, 0),
          pick(delivery.ball, delivery.ball_number, null), deliveries.indexOf(delivery));
        balls.push({
          seq: balls.length + 1,
          innings: Number(pick(inning.inning, inning.number, 1)),
          over: notation.over,
          ball: notation.ball,
          // Player fields vary across SportScore competitions. Keep missing names
          // null rather than rendering literal "undefined" or inventing a player.
          batter: cleanText(pick(delivery.batter, delivery.striker, delivery.batsman,
            delivery.batter_name, delivery.striker_name, delivery.batsman_name,
            delivery.batter?.name, delivery.striker?.name)),
          bowler: cleanText(pick(delivery.bowler, delivery.bowler_name, delivery.bowler?.name)),
          runs, extras, totalRuns, wicket,
          wicketType: pick(delivery.wicket_type, delivery.dismissal_type, null),
          legal: isLegal(delivery),
          commentary: cleanText(pick(delivery.commentary, delivery.description, delivery.text), ""),
          team: inning.team || null
        });
      }
    }
  }
  const scorecard = pick(match.cricket_scorecard, match.scorecard, match.cricket?.scorecard, match.cricket, payload?.cricket_scorecard, payload?.scorecard, null);
  const contextualBalls = balls.filter(hasDeliveryContext);
  return { match: base, balls, contextualBalls, innings, scorecard,
    ballByBallAvailable: contextualBalls.length > 0,
    rawDeliveryCount: balls.length,
    uncontextualizedDeliveryCount: balls.length - contextualBalls.length };
}

export async function getLiveCricket() {
  const errors = [];
  // SportScore's current developer portal documents /api/widget/matches/ as
  // the general live/recent matches endpoint. Keep the v1 endpoints as
  // fallbacks because the cricket-specific page still documents them.
  const paths = [
    "/api/widget/matches/?sport=cricket&limit=50",
    "/api/v1/cricket/live/",
    `/api/v1/fixtures/?sport=cricket&date=${new Date().toISOString().slice(0, 10)}`
  ];
  const endpointResults = await Promise.all(paths.map(async path => {
    try {
      const payload = await getJson(path, 30_000);
      return { path, payload, count: unwrapList(payload).length, error: null };
    } catch (error) {
      errors.push(`${path}: ${error.message}`);
      return { path, payload: null, count: 0, error: error.message };
    }
  }));
  const bySlug = new Map();
  for (const endpoint of endpointResults) {
    for (const item of unwrapList(endpoint.payload)) {
      const normalized = normalizeFixture(item);
      // Keep valid team rows even if this provider's summary omits id/slug.
      if (normalized.home !== "Unknown" || normalized.away !== "Unknown") {
        const dedupeKey = normalized.providerKey
          ? `${normalized.providerKeyType}:${normalized.providerKey}`
          : `${normalized.home}|${normalized.away}|${normalized.time || normalized.status}`;
        if (!bySlug.has(dedupeKey)) bySlug.set(dedupeKey, normalized);
      }
    }
  }
  const providerAvailable = endpointResults.some(result => result.payload !== null);
  const matches = [...bySlug.values()];
  return {
    provider: "SportScore",
    matches,
    checkedAt: new Date().toISOString(),
    providerAvailable,
    endpointResults: endpointResults.map(({ path, payload, count, error }) => {
      const first = unwrapList(payload)[0];
      return {
        path, count, error,
        sampleKeys: first && typeof first === "object" ? Object.keys(first).slice(0, 30) : []
      };
    }),
    warning: !providerAvailable
      ? "SportScore could not be reached. You can switch to Demo Match."
      : matches.length === 0
        ? "SportScore responded, but no match records were recognized. Check endpoint response shape or current coverage; Demo Match remains available."
        : errors.length ? "Some SportScore endpoints were unavailable; results may be partial." : null
  };
}

export async function getCricketMatch(reference) {
  const raw = String(reference || "").trim();
  const [kind, ...parts] = raw.split(":");
  const value = parts.join(":");
  if (!["id", "slug"].includes(kind) || !value || value.length > 180 || !/^[a-zA-Z0-9_-]+$/.test(value)) {
    throw new Error("Invalid provider match reference");
  }
  const query = kind === "id" ? `id=${encodeURIComponent(value)}` : `slug=${encodeURIComponent(value)}`;
  const payload = await getJson(`/api/v1/match/?sport=cricket&${query}`, 25_000);
  return normalizeMatchDetail(payload, { slug: kind === "slug" ? value : "", id: kind === "id" ? value : null });
}

export async function getCricketMatchByUiSlug(uiSlug) {
  const live = await getLiveCricket();
  const match = live.matches.find(item => item.slug === uiSlug);
  if (!match) throw new Error("This match is no longer in the provider match list. Refresh and select it again.");
  if (!match.providerKey || !match.providerKeyType) {
    return { match, balls: [], contextualBalls: [], innings: [], ballByBallAvailable: false, summaryOnly: true, rawDeliveryCount: 0, uncontextualizedDeliveryCount: 0 };
  }
  const detail = await getCricketMatch(`${match.providerKeyType}:${match.providerKey}`);
  return { ...detail, match: { ...match, ...detail.match }, summaryOnly: !detail.ballByBallAvailable };
}

export async function checkSportScore() {
  const result = await getLiveCricket();
  return { provider: result.provider, providerAvailable: result.providerAvailable, matchCount: result.matches.length, checkedAt: result.checkedAt, warning: result.warning };
}
