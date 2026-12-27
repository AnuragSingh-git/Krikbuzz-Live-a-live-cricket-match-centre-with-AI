import { Ball, Counter, Prediction, User } from "./models.js";
import { ballCommentary, inningsSummary } from "./ai.js";

export const liveMatches=new Map();
export const matchEvents=new Map();
export function eventFor(id){ if(!matchEvents.has(id)) matchEvents.set(id, new (awaitlessEmitter)()); return matchEvents.get(id); }
// Tiny emitter keeps this module dependency-free.
class awaitlessEmitter { constructor(){this.listeners=new Set();} on(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn);} emit(value){for(const fn of this.listeners)fn(value);} }
export function publishBall(ball){ eventFor(ball.matchId).emit(ball); }

const batters=["A. Sharma","V. Kohli","S. Iyer","R. Jadeja","H. Pandya","S. Gill"];
const bowlers=["J. Bumrah","M. Siraj","K. Yadav","R. Ashwin"];
const extras=["","", "", "wide","no-ball"];
export async function createNextBall(matchId="demo"){
  const counter=await Counter.findOneAndUpdate({_id:matchId},{$inc:{seq:1}},{upsert:true,new:true});
  const previous=await Ball.findOne({matchId}).sort({seq:-1}).lean();
  let innings=previous?.innings||1, over=previous?.over??0, ball=previous?.ball??0;
  if(previous && previous.legal){ if(ball===6){over+=1;ball=0;} }
  const extraType=extras[Math.floor(Math.random()*extras.length)];
  const legal=!["wide","no-ball"].includes(extraType);
  const runs=[0,0,1,1,2,3,4,6][Math.floor(Math.random()*8)];
  const wicket=Math.random()<0.055;
  const item={matchId,seq:counter.seq,innings,over,ball:ball+1,batter:batters[Math.floor(Math.random()*batters.length)],
    bowler:bowlers[Math.floor(Math.random()*bowlers.length)],runs,extras:extraType?1:0,
    extraType:extraType||undefined,totalRuns:runs+(extraType?1:0),wicket,wicketType:wicket?"caught":undefined,legal};
  // Persist and publish the delivery immediately. Gemini must never hold up the live score.
  item.commentary=item.wicket?`${item.batter} is gone! A wicket falls.`:`${item.batter} collects ${item.totalRuns} run(s).`;
  const saved=await Ball.create(item);
  publishBall(saved.toObject());

  // One commentary request per completed over, in the background (not one request per ball).
  // A later enrichment event updates the already-delivered ball in connected clients.
  if(legal && item.ball===6) {
    void ballCommentary(item).then(async commentary => {
      await Ball.updateOne({matchId,seq:item.seq},{$set:{commentary}});
      eventFor(matchId).emit({type:"commentary",matchId,seq:item.seq,commentary});
    }).catch(err=>console.error("Commentary enrichment failed:",err.message));
    await scorePredictions(matchId,innings,over);
  }
  if(legal && over>=19 && item.ball===6) {
    const facts=await inningsFacts(matchId,innings);
    const summary=await inningsSummary(facts);
    eventFor(matchId).emit({type:"innings_summary",innings,summary});
  }
  return saved;
}
export async function scorePredictions(matchId,innings,over){
  const balls=await Ball.find({matchId,innings,over}).lean();
  const total=balls.reduce((s,b)=>s+b.totalRuns,0);
  const actual=total<=5?"0-5":total<=10?"6-10":"11+";
  const order=["0-5","6-10","11+"];
  const preds=await Prediction.find({matchId,innings,over,scored:false});
  for(const p of preds){const distance=Math.abs(order.indexOf(p.bucket)-order.indexOf(actual));p.points=distance===0?10:distance===1?3:0;p.scored=true;await p.save();}
}
export async function inningsFacts(matchId,innings){
  const balls=await Ball.find({matchId,innings}).lean();
  const runs=balls.reduce((s,b)=>s+b.totalRuns,0),wickets=balls.filter(b=>b.wicket).length;
  const legal=balls.filter(b=>b.legal).length;
  return {runs,wickets,overs:`${Math.floor(legal/6)}.${legal%6}`,balls:balls.length};
}
export async function matchSnapshot(matchId){
  const balls=await Ball.find({matchId}).sort({seq:1}).lean();
  const innings=balls.filter(b=>b.innings===1);
  const legal=innings.filter(b=>b.legal).length;
  const runs=innings.reduce((s,b)=>s+b.totalRuns,0);
  return {id:matchId,status:"LIVE",teamA:"India",teamB:"Australia",innings:1,runs,wickets:innings.filter(b=>b.wicket).length,
    overs:`${Math.floor(legal/6)}.${legal%6}`,runRate:legal?Number((runs/(legal/6)).toFixed(2)):0,lastSeq:balls.at(-1)?.seq||0};
}
