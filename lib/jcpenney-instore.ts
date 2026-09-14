import type {load} from 'cheerio';
import {offsetPromotionTime,PROMOTION_TTL_MS,type JCPenneyInStorePromotion} from './retailer-promotions';
import {jcpenneyInStoreEvidence} from './jcpenney-instore-evidence';

const sourceUrl='https://www.jcpenney.com/m/jcpenney-coupons',clean=(text:string)=>text.replace(/\s+/g,' ').trim();
type Options={now:number;layoutStart:number;layoutEnd:number;publicationTime:(value:unknown)=>number};

export function parseJCPenneyInStore($:ReturnType<typeof load>,components:any[],{now,layoutStart,layoutEnd,publicationTime}:Options){
  const rows=new Map<string,JCPenneyInStorePromotion>(),evidenceByKey=new Map<string,string>(),conflicts=new Set<string>();
  for(const [channel,label] of [['all','In Store'],['instore','Other']]){
    const collections=components.filter(c=>c?.componentType==='couponlist'&&c.content?.redeemingChannel===channel);
    const sections=$('[id^="comp_couponlist_"]').toArray().filter(node=>clean($(node).find('[automationid="at-coupon-channel-name"]').text())===label);
    if(collections.length!==1||sections.length!==1)continue;
    const collection=collections[0],items=collection.content.items,cards=$(sections[0]).find('li[data-automation-id^="list-item-"]');
    if(collection.active!==true||!Array.isArray(items)||!items.length||items.length>50||cards.length!==items.length)continue;
    let collectionStart:number,collectionEnd:number;
    try{collectionStart=publicationTime(collection.publishingStartDate);collectionEnd=publicationTime(collection.publishingEndDate);}catch{continue;}
    if(collectionEnd<=collectionStart||now<Math.max(layoutStart,collectionStart)||now>=Math.min(layoutEnd,collectionEnd))continue;
    for(let index=0;index<items.length;index++){
      const item=items[index],content=item?.content,card=cards.eq(index);
      const visible=card.add(card.parents()).add(card.find('*'));
      if(visible.toArray().some(node=>$(node).is('[hidden],[aria-hidden="true"],script,iframe,object')||/display\s*:\s*none|visibility\s*:\s*hidden/i.test($(node).attr('style')||'')))continue;
      const candidate=Array.isArray(content?.offers)&&content.offers.length===1?content.offers[0]:null;
      const candidateTitle=typeof candidate?.headLine==='string'?clean(`${candidate.conjunction||''} ${candidate.headLine} ${candidate.bodyCopy||''}`):null;
      // Register visible source versions before eligibility checks so invalid duplicates cannot silently win.
      const keys=[typeof item?.id==='string'?`id:${item.id}`:null,candidateTitle?`title:${candidateTitle}`:null].filter((key):key is string=>key!==null);
      const signature=JSON.stringify({content,active:item?.active,type:item?.contentType,start:item?.publishingStartDate,end:item?.publishingEndDate});
      for(const key of keys){const prior=evidenceByKey.get(key);if(prior!==undefined&&prior!==signature)conflicts.add(key);else evidenceByKey.set(key,signature);}
      if(item?.contentType!=='couponTile'||typeof item.id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(item.id)||item.index!==index||typeof item.active!=='boolean'||!content||content.redeemingChannel!==channel||content.tenderType!=='NORESTRICTION'||content.promoCode!=null||!Array.isArray(content.offers)||content.offers.length!==1)continue;
      const offer=content.offers[0];if(typeof offer?.headLine!=='string'||offer.bodyCopy!==undefined&&typeof offer.bodyCopy!=='string'||offer.conjunction!==undefined&&typeof offer.conjunction!=='string')continue;
      const title=clean(`${offer.conjunction||''} ${offer.headLine} ${offer.bodyCopy||''}`),rawTerms=content.disclaimer;
      if(typeof rawTerms!=='string'||!rawTerms.trim()||rawTerms.length>10000||/<\/?[a-z]/i.test(rawTerms))continue;
      if(content.disclaimerTemplate!==undefined&&(typeof content.disclaimerTemplate!=='string'||clean(content.disclaimerTemplate)!==clean(rawTerms)))continue;
      const terms=rawTerms.split(/\n\s*\n/).map(clean).filter(Boolean);
      const evidence=jcpenneyInStoreEvidence(title,terms);if(!evidence)continue;
      if(evidence.inStoreRedemption==='teacher-id'?channel!=='all'||offer.barCode!=null:channel!=='instore'||typeof offer.barCode!=='string'||!/^MC\d{22}$/.test(offer.barCode))continue;
      const names=card.find('[data-automation-id="at-coupon-name"]'),descriptions=card.find('[data-automation-id="at-coupon-description"]'),code=card.find('[data-automation-id="at-coupon-code"]'),barcode=card.find('button[data-automation-id="at-show-barcode-btn"]');
      if(card.attr('data-automation-id')!==`list-item-${index}`||names.length!==1||clean(names.text())!==clean(`${offer.conjunction||''} ${offer.headLine}`)||descriptions.length!==1||clean(descriptions.text())!==clean(offer.bodyCopy||'')||code.length!==1||clean(code.text())!=='NO CODE NECESSARY'||barcode.length!==(evidence.inStoreRedemption==='original-barcode'?1:0))continue;
      if(content.linkUrl!=='https://www.jcpenney.com/findastore'||card.find('a[data-automation-id="at-coupon-findStore"]').length!==1||card.find('a[data-automation-id="at-coupon-findStore"]').attr('href')!==content.linkUrl)continue;
      try{
        const start=offsetPromotionTime(content.offerStartDate),end=offsetPromotionTime(content.offerEndDate),publishedStart=publicationTime(item.publishingStartDate),publishedEnd=publicationTime(item.publishingEndDate);
        if(end.at<=start.at||publishedEnd<=publishedStart||start.date!==evidence.validFromDate||end.date!==evidence.validThroughDate||!item.active||now<Math.max(start.at,publishedStart)||now>=Math.min(end.at,publishedEnd))continue;
        rows.set(item.id,{...evidence,id:`jcpenney:instore:${item.id}`,sourceItemId:item.id,retailerId:'jcpenney',retailer:'JCPenney',title,code:null,channel:'in-store',terms,
          sourceUrl,detailsUrl:sourceUrl,shopUrl:content.linkUrl,observedAt:new Date(now).toISOString(),validUntil:Math.min(now+PROMOTION_TTL_MS,end.at,publishedEnd,collectionEnd,layoutEnd),
          datePrecision:'second',sourceTimezone:end.timezone,startsAt:content.offerStartDate,expiresAt:content.offerEndDate,checkoutVerified:false,cartCalculationAllowed:false});
      }catch{continue;}
    }
  }
  const titles=new Set<string>();
  return [...rows.values()].filter(row=>{if(conflicts.has(`id:${row.sourceItemId}`)||conflicts.has(`title:${row.title}`)||titles.has(row.title))return false;titles.add(row.title);return true;});
}
