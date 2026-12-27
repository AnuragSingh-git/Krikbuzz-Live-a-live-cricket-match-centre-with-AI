import "dotenv/config";
import express from "express";
import http from "http";
import cors from "cors";
import helmet from "helmet";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { WebSocketServer } from "ws";
import { rateLimit } from "express-rate-limit";
import Redis from "ioredis";
import { User, Ball, Prediction, Chat } from "./models.js";
import { auth, adminOnly, signToken } from "./auth.js";
import { eventFor, createNextBall, matchSnapshot, scorePredictions, inningsFacts } from "./match.js";
import { moderateChat, groundedAnswer } from "./ai.js";
import { getLiveCricket, getCricketMatch, getCricketMatchByUiSlug, checkSportScore } from "./providers/sportscore.js";
import { calculateTopScorer } from "./providers/stats.js";

const app = express(), server = http.createServer(app);
app.use(helmet()); app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") || true })); app.use(express.json({ limit: "30kb" }));
app.get("/api/health", (_, res) => res.json({ status: "ok" }));
app.get("/api/provider/health", async (_req, res) => {
  try { res.json(await checkSportScore()); }
  catch (error) { res.status(502).json({ provider: "SportScore", providerAvailable: false, error: error.message }); }
});
app.get("/api/provider/live", async (_req, res) => {
  try { res.set("Cache-Control", "public, max-age=30"); res.json(await getLiveCricket()); }
  catch (error) { res.status(502).json({ provider: "SportScore", providerAvailable: false, matches: [], warning: error.message }); }
});
app.get("/api/provider/match/:slug", async (req, res) => {
  try { res.set("Cache-Control", "public, max-age=20"); res.json(await getCricketMatch(req.params.slug)); }
  catch (error) { res.status(502).json({ provider: "SportScore", error: error.message }); }
});
app.get("/api/provider/match-by-key/:slug", async (req, res) => {
  try { res.set("Cache-Control", "public, max-age=15"); res.json(await getCricketMatchByUiSlug(req.params.slug)); }
  catch (error) { res.status(502).json({ provider: "SportScore", error: error.message }); }
});
const providerAskLimiter = rateLimit({ windowMs: 60_000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { error: "Match Q&A limit reached. Please wait a minute and try again." } });
app.post("/api/provider/ask", providerAskLimiter, async (req, res) => {
  try {
    const question = String(req.body?.question || "").trim().slice(0, 500);
    const matchSlug = String(req.body?.matchSlug || "").trim();
    if (!question || !matchSlug) return res.status(400).json({ error: "Match and question are required" });
    const detail = await getCricketMatchByUiSlug(matchSlug);
    const m = detail.match || {};
    const topScorer = calculateTopScorer(detail);
    const facts = {
      teams: `${m.home || "Unknown"} vs ${m.away || "Unknown"}`,
      competition: m.competition || "Not provided", status: m.status || "Not provided",
      homeScore: m.homeScore || "Not provided", awayScore: m.awayScore || "Not provided",
      venue: m.venue || "Not provided", result: m.result || "Not provided",
      ballByBallAvailable: Boolean(detail.ballByBallAvailable),
      deliveriesRecorded: (detail.contextualBalls || (detail.balls || []).filter(b => b.commentary || b.batter || b.bowler || b.wicket)).length,
      topScorer: topScorer || "Not available in provider feed",
      latestContextualDelivery: (detail.contextualBalls || (detail.balls || []).filter(b => b.commentary || b.batter || b.bowler || b.wicket)).slice(-1)[0] || null,
      scorecardAvailable: Boolean(detail.scorecard)
    };
    const q = question.toLowerCase();
    let answer = null;
    if (/which teams|who is playing|teams playing|who play/.test(q)) answer = `${facts.teams} are playing${facts.competition !== "Not provided" ? ` in ${facts.competition}` : ""}.`;
    else if (/score|runs|how many/.test(q) && (/home/.test(q) || (m.home && q.includes(String(m.home).toLowerCase())))) answer = `${m.home}: ${facts.homeScore}.`;
    else if (/score|runs|how many/.test(q) && (/away/.test(q) || (m.away && q.includes(String(m.away).toLowerCase())))) answer = `${m.away}: ${facts.awayScore}.`;
    else if (/current score|score now|scoreline|what is the score|what's the score/.test(q)) answer = `${m.home}: ${facts.homeScore} · ${m.away}: ${facts.awayScore}.`;
    else if (/venue|where.*match|where.*playing/.test(q)) answer = facts.venue !== "Not provided" ? `The listed venue is ${facts.venue}.` : "The provider has not supplied a venue for this match.";
    else if (/competition|tournament|series/.test(q)) answer = `Competition: ${facts.competition}.`;
    else if (/status|result|who won|winner/.test(q)) answer = facts.result !== "Not provided" ? facts.result : `Match status: ${facts.status}. The provider lists ${facts.home}: ${facts.homeScore} and ${facts.away}: ${facts.awayScore}.`;
    else if (/top scorer|most runs|highest scorer|scored the most|leading batter/.test(q)) answer = facts.topScorer === "Not available in provider feed" ? "I can confirm the teams and match score, but SportScore has not provided a usable batting scorecard or batter-attributed deliveries. I won't guess the top scorer. Please check again when the scorecard is available." : `${facts.topScorer.name} is the top scorer with ${facts.topScorer.runs} runs in the available match data.`;
    else if (/how many wickets|wickets fallen|wickets down/.test(q)) answer = `The provider's displayed score is ${facts.homeScore} for ${m.home} and ${facts.awayScore} for ${m.away}. Wicket totals are only reliable if included in those score figures.`;
    else if (/last ball|last delivery|recent delivery|latest ball/.test(q)) {
      const b = facts.latestContextualDelivery;
      answer = b ? `The latest delivery with usable context is ${b.over}.${b.ball}: ${b.commentary || `${b.batter || "Batter not named"} scored ${b.totalRuns} run(s)`}${b.bowler ? ` against ${b.bowler}` : ""}.` : "SportScore has not supplied a recent delivery with player or commentary context for this match.";
    }
    if (!answer) answer = await groundedAnswer(question, facts);
    res.json({ answer, facts, source: "SportScore" });
  } catch (error) { res.status(502).json({ error: error.message || "Could not answer from provider match data" }); }
});
app.post("/api/auth/signup", async (req, res) => {
  try {
    const { email, password, name } = req.body || {}; if (!email || !password || !name || password.length < 8) return res.status(400).json({ error: "Name, email and password (8+ chars) are required" });
    const exists = await User.findOne({ email }); if (exists) return res.status(409).json({ error: "Email already registered" });
    const role = email.toLowerCase() === (process.env.ADMIN_EMAIL || "").toLowerCase() ? "admin" : "fan";
    const user = await User.create({ email, name, passwordHash: await bcrypt.hash(password, 12), role });
    res.status(201).json({ token: signToken(user), user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (e) { res.status(500).json({ error: "Signup failed" }); }
});
app.post("/api/auth/login", async (req, res) => {
  const user = await User.findOne({ email: req.body?.email }); if (!user || !await bcrypt.compare(req.body?.password || "", user.passwordHash)) return res.status(401).json({ error: "Invalid credentials" });
  res.json({ token: signToken(user), user: { id: user._id, name: user.name, email: user.email, role: user.role } });
});
app.get("/api/matches", async (_, res) => res.json([{ ...(await matchSnapshot("demo")), name: "India vs Australia · Demo Match" }]));
app.get("/api/matches/:id/balls", async (req, res) => {
  const since = Math.max(0, Number(req.query.since) || 0);
  const balls = await Ball.find({ matchId: req.params.id, seq: { $gt: since } }).sort({ seq: 1 }).limit(1000).lean();
  res.json({ balls });
});
app.post("/api/matches/:id/predictions", auth, async (req, res) => {
  const { innings, over, bucket } = req.body || {};
  if (!Number.isInteger(innings) || !Number.isInteger(over) || !["0-5", "6-10", "11+"].includes(bucket)) return res.status(400).json({ error: "Invalid prediction" });
  const started = await Ball.exists({ matchId: req.params.id, innings, over });
  if (started) return res.status(409).json({ error: "This over has already started; predictions are locked" });
  try { const prediction = await Prediction.create({ matchId: req.params.id, userId: req.user.sub, innings, over, bucket }); res.status(201).json({ prediction }); }
  catch (e) { if (e.code === 11000) return res.status(409).json({ error: "One prediction per over" }); res.status(500).json({ error: "Could not save prediction" }); }
});
app.get("/api/matches/:id/leaderboard", async (req, res) => {
  const rows = await Prediction.aggregate([{ $match: { matchId: req.params.id } }, { $group: { _id: "$userId", points: { $sum: "$points" }, predictions: { $sum: 1 } } }, { $sort: { points: -1 } }, { $limit: 50 }, { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "user" } }, { $unwind: "$user" }, { $project: { name: "$user.name", points: 1, predictions: 1 } }]);
  res.json({ leaderboard: rows });
});
const chatLimiter = rateLimit({ windowMs: 10000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { error: "Chat limit: 5 messages per 10 seconds" } });
app.post("/api/matches/:id/chat", auth, chatLimiter, async (req, res) => {
  const text = String(req.body?.text || "").trim(); if (!text || text.length > 300) return res.status(400).json({ error: "Message must be 1–300 characters" });
  if (await moderateChat(text)) return res.status(422).json({ error: "Message blocked by the chat safety filter" });
  const user = await User.findById(req.user.sub); const message = await Chat.create({ matchId: req.params.id, userId: user._id, name: user.name, text });
  const payload = { type: "chat", message: { id: message._id, name: message.name, text: message.text, createdAt: message.createdAt } };
  broadcastChat(req.params.id, payload); res.status(201).json(payload.message);
});
app.get("/api/matches/:id/chat", async (req, res) => res.json({ messages: await Chat.find({ matchId: req.params.id }).sort({ createdAt: -1 }).limit(40).lean() }));
app.post("/api/matches/:id/ask", async (req, res) => {
  const question = String(req.body?.question || "").trim(); if (!question) return res.status(400).json({ error: "Question required" });
  const balls = await Ball.find({ matchId: req.params.id }).sort({ seq: 1 }).lean();
  const batterRuns = {}; for (const b of balls) batterRuns[b.batter] = (batterRuns[b.batter] || 0) + b.runs;
  const top = Object.entries(batterRuns).sort((a, b) => b[1] - a[1])[0];
  const snapshot = await matchSnapshot(req.params.id);
  const facts = {
    score: `${snapshot.runs}/${snapshot.wickets}`, overs: snapshot.overs, runRate: snapshot.runRate,
    topScorer: top ? { name: top[0], runs: top[1] } : null, ballsRecorded: balls.length,
    wickets: balls.filter(b => b.wicket).length
  };
  const answer = await groundedAnswer(question, facts); res.json({ answer });
});
app.post("/api/matches/:id/simulate", auth, adminOnly, async (req, res) => { const ball = await createNextBall(req.params.id); res.status(201).json({ ball }); });

const wss = new WebSocketServer({ noServer: true });
const clients = new Map();
function addClient(matchId, ws) { if (!clients.has(matchId)) clients.set(matchId, new Set()); clients.get(matchId).add(ws); ws.on("close", () => clients.get(matchId)?.delete(ws)); }
function broadcastChat(matchId, payload) { for (const ws of clients.get(matchId) || []) if (ws.readyState === 1) ws.send(JSON.stringify(payload)); }
function broadcastBall(matchId, ball) { for (const ws of clients.get(matchId) || []) if (ws.readyState === 1) ws.send(JSON.stringify({ type: "ball", ...ball })); }
server.on("upgrade", async (req, socket, head) => {
  const url = new URL(req.url, "http://localhost"); if (url.pathname !== "/ws") { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, async ws => {
    const matchId = url.searchParams.get("matchId") || "demo", since = Math.max(0, Number(url.searchParams.get("since")) || 0);
    try {
      // Register first, then replay. Buffer live events while replay is sent to prevent a gap.
      let replaying = true; const buffer = [];
      const unsubscribe = eventFor(matchId).on(ball => { if (ball.type === "innings_summary") { if (ws.readyState === 1) ws.send(JSON.stringify(ball)); return; } if (replaying) buffer.push(ball); else if (ws.readyState === 1) ws.send(JSON.stringify({ type: "ball", ...ball })); });
      addClient(matchId, ws);
      const missed = await Ball.find({ matchId, seq: { $gt: since } }).sort({ seq: 1 }).lean();
      for (const b of missed) if (ws.readyState === 1) ws.send(JSON.stringify({ type: "ball", ...b }));
      replaying = false;
      for (const b of buffer.sort((a, b) => a.seq - b.seq)) if (b.seq > (missed.at(-1)?.seq || since) && ws.readyState === 1) ws.send(JSON.stringify({ type: "ball", ...b }));
      ws.on("message", () => { }); ws.on("close", unsubscribe);
    } catch { ws.close(1011, "Replay failed"); }
  });
});
const redisUrl = process.env.REDIS_URL;
let redisPub = null, redisSub = null;
if (redisUrl) {
  redisPub = new Redis(redisUrl); redisSub = new Redis(redisUrl);
  redisSub.subscribe("krikbuzz:balls", "krikbuzz:chat");
  redisSub.on("message", (channel, message) => { try { const p = JSON.parse(message); if (channel.endsWith("balls")) broadcastBall(p.matchId, p); else broadcastChat(p.matchId, p); } catch { } });
}
const originalPublish = (await import("./match.js")).publishBall;
const localPublish = ball => { if (redisPub) redisPub.publish("krikbuzz:balls", JSON.stringify(ball)); else broadcastBall(ball.matchId, ball); };
const { publishBall } = await import("./match.js");
// Event emitter fanout is used for replay race buffering; direct broadcast to local sockets is handled by event listener.
import("./match.js").then(({ eventFor }) => { eventFor("demo").on(b => { if (b.type === "innings_summary") broadcastChat("demo", b); }); });
// Hook all match events through emitter for cross-instance pub/sub and local socket fanout.
const { eventFor: ev } = await import("./match.js");
const originalCreate = createNextBall;
const interval = Number(process.env.SIMULATOR_INTERVAL_MS) || 2500;
await mongoose.connect(process.env.MONGODB_URI);
console.log("MongoDB connected");
if (process.env.DEMO_SIMULATOR_ENABLED !== "false") {
  setInterval(() => originalCreate("demo").catch(e => console.error("Simulator:", e.message)), interval);
  console.log(`Demo simulator enabled (${interval}ms interval)`);
} else {
  console.log("Demo simulator disabled by DEMO_SIMULATOR_ENABLED=false");
}
server.listen(process.env.PORT || 4000, () => console.log(`Krikbuzz API on ${process.env.PORT || 4000}`));
