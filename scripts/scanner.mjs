import {setTimeout as delay} from "node:timers/promises";
const base=process.env.SCAN_BASE_URL||"http://localhost:5173";
const token=process.env.SCANNER_TOKEN;
if(!token||token.length<24)throw new Error("SCANNER_TOKEN is required. Run with --env-file=.dev.vars locally.");
let stopping=false;process.on("SIGINT",()=>stopping=true);process.on("SIGTERM",()=>stopping=true);
const once=process.argv.includes("--once");
do {
  let next=Date.now()+15000;
  try{
    const response=await fetch(new URL("/api/scan",base),{method:"POST",headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(110000)});
    if(!response.ok)throw new Error(`Scanner endpoint returned ${response.status}`);
    const result=await response.json();next=result.nextCheck||next;
    console.log(JSON.stringify({at:new Date().toISOString(),sources:result.sources.map(s=>({name:s.name,state:s.state,deals:s.count,message:s.message})),nextCheck:new Date(next).toISOString()}));
  }catch(error){console.error(JSON.stringify({at:new Date().toISOString(),error:error.message}));if(once)process.exitCode=1;}
  if(!once&&!stopping)await delay(Math.max(1000,Math.min(30000,next-Date.now())));
}while(!once&&!stopping);
