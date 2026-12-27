function asNumber(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const match = value.match(/^\\s*(\\d+)/);
    return match ? Number(match[1]) : 0;
  }
  return 0;
}

function collectBattingRows(value, rows = []) {
  if (!value || typeof value !== "object") return rows;
  if (Array.isArray(value)) {
    for (const item of value) collectBattingRows(item, rows);
    return rows;
  }
  const name = value.batter || value.batsman || value.player_name || value.player?.name ||
    (typeof value.player === "string" ? value.player : null) || value.name;
  const runsValue = value.runs ?? value.run ?? value.score;
  if (name && runsValue !== undefined && (value.balls !== undefined || value.balls_faced !== undefined ||
      value.dismissal !== undefined || value.strike_rate !== undefined || value.sr !== undefined ||
      value.fours !== undefined || value.sixes !== undefined || value.batter || value.batsman)) {
    rows.push({ name: String(name), runs: asNumber(runsValue) });
  }
  for (const [key, child] of Object.entries(value)) {
    if (["bowling", "bowlers", "fall_of_wickets"].includes(key.toLowerCase())) continue;
    collectBattingRows(child, rows);
  }
  return rows;
}

export function calculateTopScorer(detail) {
  const totals = new Map();
  for (const ball of detail?.balls || []) {
    const name = ball.batter;
    if (name && name !== "Batter") totals.set(name, (totals.get(name) || 0) + (Number(ball.runs) || 0));
  }
  for (const row of collectBattingRows(detail?.scorecard || detail?.innings || [])) {
    totals.set(row.name, Math.max(totals.get(row.name) || 0, row.runs));
  }
  const top = [...totals.entries()].sort((a, b) => b[1] - a[1])[0];
  return top ? { name: top[0], runs: top[1] } : null;
}
