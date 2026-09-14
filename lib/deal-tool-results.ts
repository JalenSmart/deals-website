import type {FeedState} from './feed-coordinator';

/** Pass exactly one feed.read() result. Matching rows remain usable during refresh. */
export function projectDealToolResults(state:FeedState,{enabled=true,now=Date.now()}:{enabled?:boolean;now?:number}={}) {
  const hasData=enabled&&state.data!==null;
  return {
    filters:state.query?{...state.query}:null,
    // Pending means a request/query transition is in progress, not zero matches.
    pending:!enabled||state.pending,
    loading:!enabled||state.loading,
    refreshing:enabled&&state.refreshing,
    loadingMore:enabled&&state.loadingMore,
    error:state.error,
    count:hasData?state.data!.totalMatching:null,
    deals:(hasData?state.results:[]).filter(row=>row.validUntil>now).slice(0,24).map(row=>({
      id:row.id,title:row.title,retailer:row.retailer,price:row.price,currency:row.currency,
      lastChecked:row.lastChecked,firstSeen:row.firstSeen,
      ...(row.priceUnit?{priceUnit:row.priceUnit}:{}),
      ...(row.membershipRequired?{membershipRequired:true}:{}),
      ...(row.priceContext?{priceContext:row.priceContext}:{}),
      ...(row.source==='gamerpower'&&row.giveawayType?{giveawayType:row.giveawayType,requiresEligibilityCheck:true}:{}),
    })),
  };
}
