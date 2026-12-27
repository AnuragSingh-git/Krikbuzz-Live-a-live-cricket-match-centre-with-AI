import { GoogleGenerativeAI } from "@google/generative-ai";

let model=null;
if(process.env.GEMINI_API_KEY){
  const genAI=new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  model=genAI.getGenerativeModel({model:process.env.GEMINI_MODEL||"gemini-2.0-flash"});
}
async function generate(prompt, fallback){
  if(!model) return fallback;
  try{
    const result=await model.generateContent(prompt);
    return result.response.text().trim().slice(0,500)||fallback;
  }catch(err){ console.error("Gemini unavailable:",err.message); return fallback; }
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
  const fallback=/(idiot|stupid|moron|hate|kill|abuse|slur)/i.test(text);
  if(!model) return fallback;
  const answer=await generate(`Classify this fan chat message for abusive, hateful, threatening or targeted harassment. Reply with exactly BLOCK or ALLOW. Message: ${JSON.stringify(text)}`,fallback?"BLOCK":"ALLOW");
  return answer.toUpperCase().includes("BLOCK");
}
export async function groundedAnswer(question,facts){
  if(!facts || !Object.keys(facts).length) return "I don't have enough recorded match data to answer that yet.";
  return generate(
    `Answer the fan's question in one or two sentences using ONLY the JSON facts below. If the facts do not contain the answer, say: "I don't have that information in the recorded match data." Never calculate or invent unsupported stats.\nFacts: ${JSON.stringify(facts)}\nQuestion: ${question}`,
    "I don't have that information in the recorded match data."
  );
}
export async function inningsSummary(facts){
  return generate(`Create exactly 3 concise highlight bullets for this completed innings using only these facts: ${JSON.stringify(facts)}`,
    `• Innings total: ${facts.runs} runs.\n• Wickets: ${facts.wickets}.\n• Overs: ${facts.overs}.`);
}
