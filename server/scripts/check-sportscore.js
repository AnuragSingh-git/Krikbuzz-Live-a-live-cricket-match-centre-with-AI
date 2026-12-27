import { checkSportScore, getLiveCricket, getCricketMatch } from "../src/providers/sportscore.js";

try {
  const health = await checkSportScore();
  console.log("SportScore live-list / fixtures check:", health);
  const live = await getLiveCricket();
  console.log("Endpoint diagnostics:", live.endpointResults || []);
  console.log(`Matches returned: ${live.matches.length}`);
  if (live.warning) console.log("Provider warning:", live.warning);
  for (const match of live.matches.slice(0, 10)) {
    console.log(`- ${match.name} | ${match.status} | ${match.homeScore} - ${match.awayScore} | provider=${match.providerKeyType || "summary-only"}:${match.providerKey || "none"}`);
  }
  if (!live.matches.length) {
    console.log("No rows were normalized. Endpoint sample keys (send these diagnostics if this repeats):");
    for (const endpoint of live.endpointResults || []) console.log(`- ${endpoint.path}:`, endpoint.sampleKeys || []);
  }
  const firstMatch = live.matches.find(match => match.providerKey && match.providerKeyType);
  if (firstMatch) {
    const detail = await getCricketMatch(`${firstMatch.providerKeyType}:${firstMatch.providerKey}`);
    console.log("Match-detail endpoint check:", {
      slug: firstMatch.slug,
      teams: `${detail.match.home} vs ${detail.match.away}`,
      ballByBallAvailable: detail.ballByBallAvailable,
      deliveriesReturned: detail.balls.length
    });
  } else {
    console.log("Match-detail endpoint not called: the returned summaries contain no upstream match ID/slug. Summary-only match selection and match Q&A remain available.");
  }
  if (!live.providerAvailable) process.exitCode = 1;
} catch (error) {
  console.error("SportScore check failed:", error.message);
  process.exitCode = 1;
}
