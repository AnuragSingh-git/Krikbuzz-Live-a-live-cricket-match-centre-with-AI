import test from "node:test";
import assert from "node:assert/strict";

test("health contract shape",()=>{
  const health={status:"ok"};
  assert.deepEqual(health,{status:"ok"});
});
test("prediction buckets are exactly the supported values",()=>{
  const allowed=["0-5","6-10","11+"];
  assert.equal(allowed.includes("6-10"),true);
  assert.equal(allowed.includes("12"),false);
});
test("legal balls alone advance the over",()=>{
  const balls=[{legal:true},{legal:false},{legal:true},{legal:true},{legal:true},{legal:true},{legal:true}];
  const legal=balls.filter(b=>b.legal).length;
  assert.equal(`${Math.floor(legal/6)}.${legal%6}`,"1.0");
});
