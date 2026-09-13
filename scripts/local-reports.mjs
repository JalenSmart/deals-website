import {readFile} from 'node:fs/promises';

// Secrets are accepted from the environment only, never CLI arguments or printed URLs.
const token=process.env.LOCAL_REPORT_ADMIN_TOKEN,base=process.env.PRICE_DEALS_URL;
const [action,...args]=process.argv.slice(2);
async function main(){
  if(!base||!token||token.length<32)throw new Error('Set PRICE_DEALS_URL and LOCAL_REPORT_ADMIN_TOKEN in your environment.');
  const origin=new URL(base);
  if(origin.username||origin.password||origin.search||origin.hash||origin.pathname!=='/'||!(origin.protocol==='https:'||origin.protocol==='http:'&&['localhost','127.0.0.1'].includes(origin.hostname)))throw new Error('PRICE_DEALS_URL must be an HTTPS site origin, or localhost for isolated tests.');
  const url=new URL('/api/local-reports/admin',origin),headers={Authorization:'Bearer '+token,Accept:'application/json'};
  if(process.env.PD_SITE_BYPASS)headers['OAI-Sites-Authorization']='Bearer '+process.env.PD_SITE_BYPASS;
  let body;
  if(action==='list'){
    if(args.length>1)throw new Error('Usage: list [pending|approved|rejected|withdrawn]');
    url.searchParams.set('state',args[0]||'pending');url.searchParams.set('limit','50');
  }else if(action==='inspect'){
    if(args.length!==1)throw new Error('Usage: inspect REPORT_UUID');url.searchParams.set('id',args[0]);
  }else if(action==='apply'){
    if(args.length!==1)throw new Error('Usage: apply COMMAND_JSON_FILE');
    const raw=await readFile(args[0]);if(raw.length>12000)throw new Error('Command file exceeds 12,000 bytes.');
    const command=JSON.parse(raw.toString('utf8'));if(!['submit','review'].includes(command.action))throw new Error('Command must submit an observation or review it.');
    body=JSON.stringify(command);headers['Content-Type']='application/json';
  }else throw new Error('Usage: node scripts/local-reports.mjs list [state] | inspect UUID | apply FILE');
  for(let page=0;page<20;page++){
    const response=await fetch(url,{method:body?'POST':'GET',headers,...(body?{body}:{}),redirect:'error',signal:AbortSignal.timeout(15000)});
    let result;try{result=await response.json();}catch{throw new Error('Site returned a non-JSON response. Check owner-private site access.');}
    if(!response.ok)throw new Error('Request failed ('+response.status+'): '+(result.error||'Unknown error'));
    process.stdout.write(JSON.stringify(result,null,2)+'\n');
    if(action!=='list'||!result.next)return;
    if(page===19)throw new Error('Stopped after 1,000 observations. Continue with the last returned cursor using the API.');
    url.searchParams.set('beforeAt',String(result.next.at));url.searchParams.set('beforeId',result.next.id);
  }
}
main().catch(error=>{process.stderr.write(error.message+'\n');process.exitCode=1;});
