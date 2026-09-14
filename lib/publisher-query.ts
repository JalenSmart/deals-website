import type {PublisherFeed} from './dealnews';
export function publisherQuery(records:PublisherFeed[],params:URLSearchParams,now=Date.now()){
  for(const key of params.keys())if(!['store','q','page','codes'].includes(key)||params.getAll(key).length!==1)throw new TypeError('Invalid publisher filter');
  const store=params.get('store')||'all',q=(params.get('q')||'').trim(),pageText=params.get('page')||'1',codes=params.get('codes')||'all';
  if(!/^[a-z0-9-]{1,80}$/.test(store)||q.length>160||!/^[1-9]\d{0,3}$/.test(pageText)||!['all','yes'].includes(codes))throw new TypeError('Invalid publisher query');
  const searchText=(value:string)=>value.normalize('NFKC').toLowerCase();
  const terms=searchText(q).split(/\s+/).filter(Boolean);
  const active=records.filter(feed=>Number.isFinite(Date.parse(feed.observedAt))&&Date.parse(feed.observedAt)<=now+5000&&Date.parse(feed.observedAt)>now-1800000);
  const fresh=active.flatMap(feed=>feed.entries.filter(entry=>Number.isFinite(Date.parse(entry.validUntil))&&Date.parse(entry.validUntil)>now&&Date.parse(entry.validUntil)<=Date.parse(feed.observedAt)+1800000&&entry.retailerId===feed.retailerId));
  const unique=[...new Map(fresh.map(entry=>[entry.id,entry])).values()];
  const stores=active.map(feed=>({id:feed.retailerId,name:feed.retailer,count:unique.filter(entry=>entry.retailerId===feed.retailerId).length})).sort((a,b)=>a.name.localeCompare(b.name));
  const rows=unique.filter(entry=>{if((store!=='all'&&entry.retailerId!==store)||(codes==='yes'&&entry.couponCodes.length===0))return false;const haystack=searchText(`${entry.retailer} ${entry.title} ${entry.category||''} ${entry.descriptionText} ${entry.couponCodes.join(' ')}`);return terms.every(term=>haystack.includes(term));}).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)||a.id.localeCompare(b.id));
  const totalPages=Math.max(1,Math.ceil(rows.length/12)),page=Math.min(Number(pageText),totalPages);
  return {publisher:'DealNews' as const,rows:rows.slice((page-1)*12,page*12),total:rows.length,totalPages,page,nextPage:page<totalPages?page+1:null,stores,checkedAt:active.map(feed=>feed.observedAt).sort().at(-1)||null};
}
