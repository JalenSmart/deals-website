import type {Deal} from '../lib/catalog';
import {giveawayLabel} from '../lib/giveaway-labels';
export default function OfferQualifiers({deal}:{deal:Deal}){
  const kind=giveawayLabel(deal);
  if(!kind&&!deal.membershipRequired&&!deal.priceContext)return null;
  return <div className="offer-qualifiers">{kind&&<span>{kind}</span>}{deal.membershipRequired&&<span>Membership price</span>}{deal.priceContext==='warehouse-advertised'?<span>Warehouse offer</span>:deal.priceContext==='source-location'?<span>Source-area price</span>:deal.priceContext==='online-advertised'?<span>Online offer</span>:null}</div>;
}
