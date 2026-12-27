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
  const homeScore = pick(match.home_score, match.score?.home, homeObj?.score,
    homeCricket.runs !== undefined ? `${homeCricket.runs}/${pick(homeCricket.wickets, 0)}` : null, "—");
  const awayScore = pick(match.away_score, match.score?.away, awayObj?.score,
    awayCricket.runs !== undefined ? `${awayCricket.runs}/${pick(awayCricket.wickets, 0)}` : null, "—");
  const providerId = pick(match.id, item?.id, match.match_id, item?.match_id, match.fixture_id, item?.fixture_id, match.event_id, item?.event_id, null);
  const providerSlug = pick(match.slug, match.match_slug, item?.slug, item?.match_slug, null);
  const providerKey = providerId != null ? String(providerId) : providerSlug ? String(providerSlug) : null;
  const providerKeyType = providerId != null ? "id" : providerSlug ? "slug" : null;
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
    status: String(pick(match.status, match.state, match.match_status, "Scheduled")),
    competition: String(pick(match.competition?.name, match.competition, match.league?.name, match.tournament, "Cricket")),
    time,
    venue: pick(match.venue?.name, match.venue, null)
  };
}

function isLegal(ball) {
  if (typeof ball.legal === "boolean") return ball.legal;
  if (typeof ball.is_legal === "boolean") return ball.is_legal;
  const extras = ball.extras || {};
  return !(ball.wide || ball.no_ball || ball.noball || extras.wide || extras.no_ball || extras.noballs);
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
        const runs = Number(pick(delivery.batter_runs, delivery.off_bat, delivery.runs, 0)) || 0;
        const totalRuns = Number(pick(delivery.total_runs, delivery.total, runs + extras)) || 0;
        const wicket = Boolean(pick(delivery.wicket, delivery.is_wicket, delivery.dismissal, false));
        balls.push({
          seq: balls.length + 1,
          innings: Number(pick(inning.inning, inning.number, 1)),
          over: Number(pick(overGroup.over, overGroup.over_number, 0)),
          ball: Number(pick(delivery.ball, delivery.ball_number, deliveries.indexOf(delivery) + 1)),
          batter: String(pick(delivery.batter, delivery.striker, delivery.batsman, "Batter")),
          bowler: String(pick(delivery.bowler, delivery.bowler_name, "Bowler")),
          runs, extras, totalRuns, wicket,
          wicketType: pick(delivery.wicket_type, delivery.dismissal_type, null),
          legal: isLegal(delivery),
          commentary: String(pick(delivery.commentary, delivery.description, "")),
          team: inning.team || null
        });
      }
    }
  }
  return { match: base, balls, innings, ballByBallAvailable: balls.length > 0 };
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
  const payload = await getJson(`/api/widget/match/?sport=cricket&${query}`, 25_000);
  return normalizeMatchDetail(payload, { slug: kind === "slug" ? value : "", id: kind === "id" ? value : null });
}

export async function checkSportScore() {
  const result = await getLiveCricket();
  return { provider: result.provider, providerAvailable: result.providerAvailable, matchCount: result.matches.length, checkedAt: result.checkedAt, warning: result.warning };
}
