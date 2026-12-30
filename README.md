# Krikbuzz Live — MERN + Gemini

A mobile-first live cricket match centre built with **MongoDB Atlas, Express, React, Node, Tailwind CSS, native WebSockets and Gemini**.

## Features
- JWT signup/login; server-enforced `fan` and `admin` roles. The account matching `ADMIN_EMAIL` is created as admin.
- Persisted, monotonically sequenced delivery feed; legal-ball over calculation; run rate and score.
- `/ws?matchId=demo&since=<seq>` sends missed balls in sequence before live events.
- Demo simulator (default 2.5 seconds between deliveries), independently switchable with `DEMO_SIMULATOR_ENABLED`.
- Real cricket mode using SportScore public API: live matches, today's fixtures, match details and available ball-by-ball commentary. Free access needs no API key; show the visible SportScore attribution link.
- Real match polling: match list about every 60 seconds and selected match details about every 30 seconds; no provider push feed is assumed.
- Real-match mode is read-only for predictions/chat so demo generated fan activity cannot be mixed with provider data.
- Over predictions, unique per user/innings/over, locked after the first ball, scored 10 / 3 / 0.
- Per-match fan chat, 5 messages / 10 seconds, with a basic local keyword filter (not AI moderation).
- Gemini ball commentary runs asynchronously after each completed demo over; commentary failure falls back to a safe factual line. Gemini requests have per-minute and per-day process-local budgets.
- Ask the match uses stored match facts and a strict facts only Gemini prompt with a refusal fallback.
- Responsive Tailwind UI, loading/error/empty states, keyboard-operable controls and accessible labels.
- Optional Redis URL is included as a scale-out extension points.

## Quick start
1. Create a MongoDB Atlas cluster and database user. Add your IP to Atlas Network Access.
2. Copy `.env.example` to `.env` in the project root and fill `MONGODB_URI`, `JWT_SECRET`, optional `GEMINI_API_KEY`, and `ADMIN_EMAIL`. SportScore requires no API key.
3. Install dependencies:
   ```bash
   npm install
   npm --prefix server install
   npm --prefix client install
   ```
4. Run:
   ```bash
   npm run dev
   ```
5. Open `http://localhost:5173`. API runs on `http://localhost:4000`.
6. Select **Real matches** in the header to load provider matches. Select **Demo** to return to the simulator.
7. To test SportScore from your own machine, run `npm --prefix server run check:provider`.

For deployment, deploy the server as a persistent Node service and the client as a static Vite site. Set `VITE_API_URL` to the API origin for a separate frontend host. Configure `CLIENT_ORIGIN` to the frontend URL. Use a platform that supports WebSocket upgrades. Keep the simulator enabled on exactly one server instance, or use a distributed scheduler/leader lock.

## API contract
- `GET /api/health`
- `POST /api/auth/signup` `{email,password,name}`
- `POST /api/auth/login` `{email,password}`
- `GET /api/provider/health` — checks whether SportScore can be reached.
- `GET /api/provider/live` — live matches plus today's fixtures.
- `GET /api/provider/match/:slug` — selected match details and any available ball-by-ball commentary.
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`
- `GET /ws?matchId=<id>&since=<seq>` — JSON `{type:"ball",seq,...}` messages
- `POST /api/matches/:id/predictions` `{innings,over,bucket}`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{text}`
- `POST /api/matches/:id/ask` `{question}`
- `POST /api/matches/:id/simulate` — admin only

## Admin setup
Register using the exact email configured in `ADMIN_EMAIL`. All other signups are fans. Never expose admin creation as a client-controlled role field.

## Important engineering notes / hardening before evaluation
- The demo generator is deliberately synthetic. Label it as a demo; do not represent it as a real fixture or official score.
- Set a strong random `JWT_SECRET`; never commit `.env`.
- The app's Redis setting is a deployment hook, not a complete multi-instance guarantee yet. For a true multi-instance hub, use Redis pub/sub for every ball/chat event and ensure one simulator leader. Keep the Redis fanout path and leader election in the same deployment unit.
- For production correctness, add a transactional outbox or durable event log around ball writes + fanout, use a single authoritative sequence allocator, and test reconnect races with concurrent inserts. Run the simulator as a separate worker.
- Ask-the-match intentionally exposes only a small, explicit set of stored facts. Expand supported questions by adding deterministic MongoDB aggregations and tests; do not let the LLM invent statistics.
- Gemini is optional at runtime: without a key, safe fallback commentary/moderation/refusal keeps the app running. Configure a key for full AI marks.
- Prediction scoring currently evaluates an over when its sixth legal delivery is saved. A production implementation should handle innings end/abandoned overs and define whether wides/no-balls extend the over.

## Walkthrough: explain these clearly
1. **Reconnect:** client stores `lastSeq`; reconnects with `since`; server subscribes to live events first, buffers while it queries Mongo for missed balls, sends replay sorted by `seq`, then flushes buffered newer events. This avoids the classic query then-subscribe gap.
2. **Grounded AI:** ask endpoint builds facts from persisted balls, passes only those facts to Gemini, explicitly forbids unsupported numbers, and has a refusal fallback. For stronger guarantees, use deterministic intent-to-query handlers for each supported question and only use Gemini to phrase the result.
3. **100k fans:** one Node process and one Mongo connection will bottleneck. Use stateless API replicas, Redis/NATS pub-sub, a horizontally scaled WS gateway, sticky connections only if needed, Redis-backed rate limits, a single simulator/worker, indexes, connection limits, backpressure, and load tests.
4. **AI latency:** ball persistence and socket delivery must never await Gemini. Commentary should be generated in a background worker and sent as a separate enrichment event.

## Suggested final checks
- Test health, signup/login, fan/admin permissions.
- Open two browsers and verify the same ball appears in both.
- Disconnect one browser for 10 seconds; reconnect and verify no sequence gap.
- Try two predictions for the same over; the second must return 409.
- Send 6 chat messages inside 10 seconds; the sixth should be rate limited.
- Test a blocked abusive message returns 422.
- Ask a supported question and an unsupported question.
- Verify mobile layout and browser console.


## Real cricket provider
SportScore is used as the free provider. Its cricket docs list `GET /api/v1/cricket/live/`, `GET /api/v1/fixtures/?sport=cricket&date=YYYY-MM-DD`, and `GET /api/v1/match/?sport=cricket&slug=<slug>`. The provider documents roughly 10,000 requests per day per IP, a 60-second refreshed live list, a 30-second refreshed match detail response, and ball-by-ball coverage for bigger matches only. Keep the visible `Powered by SportScore` link in Real Match mode. There is no push service, so the browser polls; if a match has no ball-by-ball payload, Krikbuzz displays the score but does not invent deliveries. Coverage and uptime are not guaranteed.

The server caches provider responses briefly and exposes `GET /api/provider/health` for a live connectivity check. If provider access fails, users can switch to Demo mode. The demo simulator remains enabled by default; set `DEMO_SIMULATOR_ENABLED=false` to disable it.

## Gemini request safeguards
Set `GEMINI_DAILY_LIMIT` (default 15) and `GEMINI_PER_MINUTE_LIMIT` (default 4). Commentary is requested only once at the end of a completed demo over, and is generated after the ball is saved and broadcast. Chat moderation is a local keyword baseline and does not call Gemini. The counters are process-local and reset on server restart; use a shared quota service for multi-instance production.

### SportScore provider troubleshooting

The SportScore widget match list may return score-summary rows without a provider match ID or slug. Krikbuzz keeps those rows visible using a local UI-only key and does not send that synthetic key to SportScore. Such rows can show the actual score summary, but match-detail/ball-by-ball lookup is only attempted when SportScore supplies a real `id` or `slug`. Run `npm --prefix server run check:provider` to inspect endpoint counts and sample field names.


## Real-feed reliability update (v5)

- SportScore match-list `url` values are now parsed for a provider match slug when the summary omits `id` and `slug`.
- Match detail retrieval uses the documented `/api/v1/match/` alias and requests the provider's actual match slug.
- Match details preserve cricket scorecard data and normalize available `cricket_commentary` deliveries.
- Real-match top-scorer answers are calculated from actual normalized deliveries or batting scorecard rows. If the provider supplies neither, the API explicitly reports that the statistic is unavailable instead of inventing it.
- Real-match centre layout now follows the demo's two-column pattern: commentary / leaderboard / predictions on the left, fan zone and Ask the Match on the right.
- SportScore attribution is visible in the real-match view.

Provider coverage note: SportScore documents ball-by-ball data for bigger matches, not every club/domestic match. The app only shows actual provider deliveries; summary-only matches will say that commentary is unavailable.
