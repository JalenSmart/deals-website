import { parseScanLane } from "../../../lib/scan-lanes";
import { scan } from "../../../lib/scanner";
import { config, claim, release, storageName } from "../../../lib/storage";
import { authorize } from "../../../lib/security";
import {env, waitUntil} from 'cloudflare:workers';
import {cleanupFeedObjects} from '../../../lib/feed-object-cleanup';
import {createPennyLeadRepository} from '../../../lib/penny-lead-repository';
import {createPennyLeadService, pennyLeadScanSummary} from '../../../lib/penny-lead-service';
export async function POST(request:Request) {
  if(!await authorize(request,config().SCANNER_TOKEN))return Response.json({error:"Unauthorized"},{status:401});
  const lane=parseScanLane(new URL(request.url).searchParams);
  if(lane===null)return Response.json({error:"Invalid scan lane"},{status:400});
  if(lane==='all'||lane==='heavy')waitUntil(cleanupFeedObjects().catch(()=>{}));
  try {
    const leadScan = lane !== 'fast' && env.DB && storageName() === 'D1'
      ? createPennyLeadService({repository: createPennyLeadRepository(env.DB), claim, release})().then(pennyLeadScanSummary)
      : Promise.resolve({sources: [], nextCheck: Infinity});
    const [primary, leads] = await Promise.allSettled([scan(lane), leadScan]);
    if (primary.status === 'rejected') throw primary.reason;
    const summary = leads.status === 'fulfilled' ? leads.value : {sources: [{id: 'penny-leads', name: 'Penny lead sources', state: 'error', count: 0,
      checkedAt: new Date().toISOString(), message: 'Penny lead storage is temporarily unavailable'}], nextCheck: Date.now() + 30000};
    return Response.json({sources: [...primary.value.sources, ...summary.sources], nextCheck: Math.min(primary.value.nextCheck, summary.nextCheck)});
  } catch { return Response.json({error:"Scanner storage is unavailable"},{status:503}); }
}
