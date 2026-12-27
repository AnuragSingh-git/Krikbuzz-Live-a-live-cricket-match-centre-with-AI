import { GoogleGenerativeAI } from "@google/generative-ai";

// Free-tier protection shared by commentary, innings summaries and Ask the Match.
// Keep below the common 20 requests/day free-tier ceiling and below 5 requests/minute.
const DAILY_AI_LIMIT = Math.max(1, Number(process.env.GEMINI_DAILY_LIMIT) || 15);
const PER_MINUTE_LIMIT = Math.max(1, Number(process.env.GEMINI_PER_MINUTE_LIMIT) || 4);
let model = null;
let budgetDay = new Date().toISOString().slice(0, 10);
let dailyCalls = 0;
let recentCalls = [];
let blockedUntil = 0;
let dailyBlocked = false;

if (process.env.GEMINI_API_KEY) {
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  model = genAI.getGenerativeModel({ model: process.env.GEMINI_MODEL || "gemini-2.0-flash" });
}

function acquireSlot() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== budgetDay) {
    budgetDay = today;
    dailyCalls = 0;
    dailyBlocked = false;
  }
  const now = Date.now();
  recentCalls = recentCalls.filter(time => now - time < 60_000);
  if (!model || dailyBlocked || now < blockedUntil) return false;
  if (dailyCalls >= DAILY_AI_LIMIT || recentCalls.length >= PER_MINUTE_LIMIT) return false;
  dailyCalls += 1;
  recentCalls.push(now);
  return true;
}

async function generate(prompt, fallback) {
  if (!acquireSlot()) return fallback;
  try {
    const result = await model.generateContent(prompt);
    return result.response.text().trim().slice(0, 500) || fallback;
  } catch (err) {
    const message = String(err?.message || err);
    console.error("Gemini unavailable; using fallback:", message.slice(0, 240));
    if (/429|quota|resource exhausted/i.test(message)) {
      // A daily quota error should stop all further requests until the next UTC day.
      if (/per.?day|daily|requests.?per.?day/i.test(message)) dailyBlocked = true;
      else blockedUntil = Date.now() + 60_000;
    } else if (/503|overload|unavailable/i.test(message)) {
      blockedUntil = Date.now() + 60_000;
    }
    return fallback;
  }
}

export function ballCommentary(ball) {
  const facts = { innings: ball.innings, over: ball.over, ball: ball.ball, batter: ball.batter,
    bowler: ball.bowler, runs: ball.runs, extras: ball.extras, totalRuns: ball.totalRuns,
    wicket: ball.wicket, wicketType: ball.wicketType };
  return generate(
    `Write one energetic cricket commentary line (max 18 words) using ONLY these facts. Do not add stats, names, outcomes or assumptions. If wicket=true mention wicket. Facts: ${JSON.stringify(facts)}`,
    ball.wicket ? `${ball.batter} is gone! A wicket falls.` : `${ball.batter} collects ${ball.totalRuns} run(s).`
  );
}

// Chat moderation is deliberately local so every chat message does not consume Gemini quota.
export async function moderateChat(text) {
  return /(idiot|stupid|moron|hate|kill|abuse|slur)/i.test(text);
}

export async function groundedAnswer(question, facts) {
  if (!facts || !Object.keys(facts).length) return "I don't have enough recorded match data to answer that yet.";
  return generate(
    `Answer the fan's question in one or two sentences using ONLY the JSON facts below. If the facts do not contain the answer, say: "I don't have that information in the recorded match data." Never calculate or invent unsupported stats.\nFacts: ${JSON.stringify(facts)}\nQuestion: ${question}`,
    "I don't have that information in the recorded match data."
  );
}

export async function inningsSummary(facts) {
  return generate(`Create exactly 3 concise highlight bullets for this completed innings using only these facts: ${JSON.stringify(facts)}`,
    `• Innings total: ${facts.runs} runs.\n• Wickets: ${facts.wickets}.\n• Overs: ${facts.overs}.`);
}
