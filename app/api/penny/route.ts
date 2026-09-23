import {env} from 'cloudflare:workers';
import {readDeals, readSourceSummaries, storageName} from '../../../lib/storage';
import {createPennyRepository} from '../../../lib/penny-repository';
import {createPennyApi} from '../../../lib/penny-api';

export const dynamic = 'force-dynamic';
function repository() {
  if (!env.DB) throw new Error('Penny storage unavailable');
  return createPennyRepository(env.DB);
}
export const GET = createPennyApi({
  deals: (now, zip) => storageName() === 'D1' ? repository().deals(now, zip) : readDeals(),
  reports: (now, zip) => repository().reports(now, zip),
  sources: readSourceSummaries,
});
