import { GoogleGenerativeAI } from "@google/generative-ai";

let model=null;
if(process.env.GEMINI_API_KEY){
  const genAI=new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  model=genAI.getGenerativeModel({model:process.env.GEMINI_MODEL||"gemini-2.0-flash"});
}

const minuteWindow=[];
let dailyCount=0;
let dailyKey=new Date().toISOString().slice(0,10);
let blockedUntil=0;
let dailyBlocked=false;
const DAILY_LIMIT=Math.max(1, Number(process.env.GEMINI_DAILY_LIMIT)||15);
const MINUTE_LIMIT=Math.max(1, Number(process.env.GEMINI_PER_MINUTE_LIMIT)||4);

function reserveGeminiRequest(){
  if(!model) return false;
  const now=Date.now();
  const today=new Date().toISOString().slice(0,10);
  if(today!==dailyKey){dailyKey=today;dailyCount=0;dailyBlocked=false;}
  while(minuteWindow.length && now-minuteWindow[0]>=60_000) minuteWindow.shift();
  if(dailyBlocked || now<blockedUntil || dailyCount>=DAILY_LIMIT || minuteWindow.length>=MINUTE_LIMIT) return false;
  dailyCount++;
  minuteWindow.push(now);
  return true;
}

async function generate(prompt, fallback){
  if(!reserveGeminiRequest()) return fallback;
  try{
    const result=await model.generateContent(prompt);
    return result.response.text().trim().slice(0,500)||fallback;
  }catch(err){
    const message=String(err?.message||err);
    console.error("Gemini unavailable:",message);
    if(/quota.*day|requests per day|per day.*limit|daily.*quota/i.test(message)) dailyBlocked=true;
    else if(/429|503|overload|resource_exhausted|rate.?limit/i.test(message)) blockedUntil=Date.now()+60_000;
    return fallback;
  }
}
export function ballCommentary(ball){
  const facts={innings:ball.innings,over:ball.over,ball:ball.ball,batter:ball.batter,bowler:ball.bowler,
    runs:ball.runs,extras:ball.extras,totalRuns:ball.totalRuns,wicket:ball.wicket,wicketType:ball.wicketType};
  return generate(
    `Write one energetic cricket commentary line (max 18 words) using ONLY these facts. Do not add stats, names, outcomes or assumptions. If wicket=true mention wicket. Facts: ${JSON.stringify(facts)}`,
    ball.wicket?`${ball.batter} is gone! A wicket falls.`:`${ball.batter} collects ${ball.totalRuns} run(s).`
  );
}
export async function moderateChat(text){
  // Local baseline moderation avoids spending a Gemini request on every chat message.
  return /(idiot|stupid|moron|hate|kill|abuse|slur)/i.test(text);
}
export async function groundedAnswer(question,facts){
  if(!facts || !Object.keys(facts).length) return "I don't have enough recorded match data to answer that yet.";
  const fallback = `I can confirm ${facts.teams || "the selected match"}. The provider lists ${facts.homeScore || "no home score"} and ${facts.awayScore || "no away score"} (${facts.status || "status not supplied"}). I don't have enough verified detail in the feed to answer that specific question.`;
  return generate(
    `You are Krikbuzz, a concise cricket match assistant. Answer the fan in plain, natural language in 1-3 sentences. Use ONLY the JSON facts below. Prefer the exact score/status/team/player facts when relevant. Do not infer player names, top scorers, wickets, overs, outcomes, or statistics. If a fact is absent, clearly say the provider has not supplied it. Never mention internal JSON or model limitations.\nVerified match facts: ${JSON.stringify(facts)}\nFan question: ${question}`,
    fallback
  );
}
export async function inningsSummary(facts){
  return generate(`Create exactly 3 concise highlight bullets for this completed innings using only these facts: ${JSON.stringify(facts)}`,
    `• Innings total: ${facts.runs} runs.\n• Wickets: ${facts.wickets}.\n• Overs: ${facts.overs}.`);
}
