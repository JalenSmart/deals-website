import {env} from 'cloudflare:workers';
import {createPennyLeadRepository} from '../../../lib/penny-lead-repository';
import {createPennyLeadApi} from '../../../lib/penny-lead-service';

export const dynamic = 'force-dynamic';
export const GET = createPennyLeadApi(now => {
  if (!env.DB) throw new Error('Penny lead storage unavailable');
  return createPennyLeadRepository(env.DB).read(now);
});
