import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {load as html} from 'cheerio';
import {moduleLoader} from './plain-cart-harness.mjs';
import {compile,reactHarness,find,textOf} from './v25-ux-harness.mjs';
const domain=moduleLoader()('lib/retailer-promotions');
const parser=moduleLoader()('lib/officedepot-promotions');
const fixture=fs.readFileSync(new URL('./fixtures/officedepot-promotions.html',import.meta.url),'utf8');
const NOW=Date.parse('2026-09-14T04:00:52.790Z');
const parse=(value=fixture,now=NOW)=>parser.parseOfficeDepotPromotions(value,now);
function mutate(change){
  const $=html(fixture),script=$('main script'),text=script.text(),state=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));
  const cards=state.pageAttr.cqItems.root[':items'].responsivegrid[':items'].simplecardlist.simpleCardListData;
  change($,state,cards);script.text('window.ODCONTENTPUBLISHPAGE_INITIAL_STATE = '+JSON.stringify(state)+';');return $.html();
}
const visible=$=>$('.description-aem').filter((_,node)=>$(node).text().includes('Apply Coupon code in cart:'));

test('the rendered print coupon retains restrictions, manual instructions and source precision',()=>{
  const feed=parse();assert.equal(feed.entries.length,1);const row=feed.entries[0];
  assert.equal(row.code,'SUMMER20');assert.equal(row.title,'Save 20% on your Print Services Purchase');
  assert.match(row.terms[0],/Valid at officedepot.com\/print only/);assert.match(row.terms[0],/Not combinable with Rewards Member or Business Select Member pricing; or other offers and promotions/);assert.match(row.terms[0],/shredding\/storage/);assert.match(row.terms[0],/Limit 1 coupon per household\/business/);
  assert.equal(row.validFromDate,null);assert.equal(row.sourceTimezone,'America/New_York');assert.equal(row.expiresAt,'2026-09-27T03:59:00.000Z');assert.equal(row.validUntil,NOW+1800000);
  assert.equal(row.checkoutVerified,false);assert.equal(row.cartCalculationAllowed,false);assert.equal(row.price,undefined);assert.equal(row.redemption,undefined);assert(domain.currentPromotion(row,NOW));
});

test('balanced JSON extraction never executes trailing non-JSON page context or braces in strings',()=>{
  const value=mutate(($,state)=>{state.unrelated='brace } and escaped "quote" { with \\ slash';});
  const $=html(value);$('main script').append('window.ODCONTENTPUBLISHPAGE_STATIC_CONTEXT = {unquoted: globalThis.__OD_EXECUTED = true};');
  assert.equal(parse($.html()).entries[0].code,'SUMMER20');assert.equal(globalThis.__OD_EXECUTED,undefined);
  assert.throws(()=>parse(value.replace(/};<\/script>/,'}<\/script>')));
});

test('hidden future variants and CMS schedule values do not determine visible offers or validity',()=>{
  const changed=mutate(($,state,cards)=>{cards[0].elements.description=cards[1].elements.description.replaceAll('SUMMER20','HIDDEN20').replaceAll('9/26/26','9/26/29').replaceAll('9/26/2026','9/26/2029');cards[1].elements.startDate='2099-01-01 00:00';cards[1].elements.endDate='2001-01-01 00:00';cards.reverse();});
  assert.deepEqual(parse(changed).entries,parse().entries);
});

test('missing, duplicated, hidden and unmatched publication evidence rejects the complete refresh',()=>{
  const changes=[
    $=>visible($).remove(),$=>$('main script').remove(),$=>$('main script').after($('main script').clone()),
    $=>visible($).closest('.simplecard-style-div').after(visible($).closest('.simplecard-style-div').clone()),
    $=>visible($).attr('hidden',''),$=>visible($).append('<p>Only for new customers.</p>'),
    $=>visible($).after('<p>Minimum spend $100.</p>'),
    ($,state,cards)=>cards.push(cards[1]),($,state,cards)=>{cards[1].elements.description+=' Additional purchase required.';},
    ($,state,cards)=>{cards[1].elements.minimumSpend=100;},
    $=>$('link[rel="canonical"]').attr('href','https://elsewhere.example/'),$=>$('head').append('<title>Global Coupon | Office Depot</title>'),
    ($,state)=>{state.pageAttr.ssrModelFailed=true;},$=>$('main #OdContentPublishPage').after('<div id="OdContentPublishPage"></div>')
  ];
  for(const change of changes)assert.throws(()=>parse(mutate(change)));
  assert.throws(()=>parse('Verify you are human'));
});

test('known navigation labels stay separate while a new coupon redemption format rejects an incomplete refresh',()=>{
  const navigation=mutate($=>{for(const label of ['Supplies','Cleaning','Breakroom','Print &amp; Copy'])$('#OdContentPublishPage').append('<div class="simplecard-style-div"><div class="description-aem">'+label+'</div></div>');});
  assert.deepEqual(parse(navigation).entries,parse().entries);
  const changed=mutate(($,state,cards)=>{
    const extra=JSON.parse(JSON.stringify(cards[1]));extra.elements.description=extra.elements.description.replaceAll('SUMMER20','OTHER20').replace('Apply Coupon code in cart:','Use coupon code at checkout:');cards.push(extra);
    $('#OdContentPublishPage').append('<div class="simplecard-style-div"><div class="description-aem">'+extra.elements.description+'</div></div>');
  });assert.throws(()=>parse(changed));
});

test('contradictory codes, dates, unknown time zones and extra timing conditions fail even when DOM agrees',()=>{
  for(const [from,to] of [
    ['Coupon Code SUMMER20','Coupon Code OTHER20'],['Expires 9/26/26.','Expires 9/25/26.'],
    ['11:59 PM ET.','11:59 PM PT.'],['9/26/2026','2/30/2026'],
    ['No cash back.','No cash back. Offer starts tomorrow.'],['No cash back.','No cash back. Valid until 9/25.'],
    ['No cash back.','No cash back. Valid September 20 only.'],['No cash back.','No cash back. Mondays only.'],['No cash back.','No cash back. Valid 2026-09-20 only.']
  ]){
    const value=mutate(($,state,cards)=>{const card=visible($);card.html(card.html().replace(from,to));cards[1].elements.description=cards[1].elements.description.replace(from,to);});
    assert.throws(()=>parse(value),to);
  }
});

test('new non-timing eligibility text is preserved when the source and displayed complete terms agree',()=>{
  const value=mutate(($,state,cards)=>{const card=visible($);card.html(card.html().replace('No cash back.','No cash back. New customers only.'));cards[1].elements.description=cards[1].elements.description.replace('No cash back.','No cash back. New customers only.');});
  assert.match(parse(value).entries[0].terms[0],/New customers only/);
});

test('Eastern expiry handles winter, DST boundaries and exact end without widening Walgreens validation',()=>{
  assert.equal(new Date(domain.zonedPromotionEnd('2026-12-31','America/New_York')).toISOString(),'2027-01-01T04:59:00.000Z');
  assert.equal(new Date(domain.zonedPromotionEnd('2026-03-08','America/New_York')).toISOString(),'2026-03-09T03:59:00.000Z');
  assert.equal(new Date(domain.zonedPromotionEnd('2026-11-01','America/New_York')).toISOString(),'2026-11-02T04:59:00.000Z');
  assert.throws(()=>domain.zonedPromotionEnd('2026-02-30','America/New_York'));assert.throws(()=>domain.zonedPromotionEnd('2026-09-26','Etc/UTC'));
  const end=Date.parse(parse().entries[0].expiresAt);assert.equal(parse(fixture,end-1).entries[0].validUntil,end);assert.deepEqual(parse(fixture,end).entries,[]);
  const row=parse().entries[0];
  for(const patch of [{sourceTimezone:'America/Chicago'},{sourceUrl:'https://www.officedepot.com/'},{shopUrl:'https://www.officedepot.com/print'},{validFromDate:'2026-06-21'},{validUntil:NOW+1800001},{expiresAt:'2026-09-27T04:59:00.000Z'},{retailer:'Office Depot and OfficeMax'},{redemption:'retailer-clip'}])assert(!domain.currentPromotion({...row,...patch},NOW));
  assert(!domain.currentPromotion(row,NOW+1800000));
});

test('saved official search matches the store, code and print-only exclusions',()=>{
  const feed=parse();for(const params of ['store=officedepot','q=SUMMER20','q=print','q=shredding'])assert.equal(domain.retailerPromotionQuery([feed],new URLSearchParams(params),NOW).total,1);
  assert.equal(domain.retailerPromotionQuery([feed],new URLSearchParams('store=walmart'),NOW).total,0);
  assert.equal(domain.retailerPromotionQuery([feed],new URLSearchParams(),NOW+1800000).total,0);
});

test('collector uses one canonical request, honors upstream failure, and emits no product prices',async()=>{
  const calls=[];let failure;
  const module=moduleLoader({'./retailer-core':{request:async(...args)=>{calls.push(args);if(failure)throw failure;return new Response(fixture);}}})('lib/officedepot-promotions');
  const output=await module.collectOfficeDepotPromotions();assert.deepEqual(output.deals,[]);assert.equal(output.promotionFeed.retailerId,'officedepot');assert.deepEqual(calls,[[parser.OFFICEDEPOT_PROMOTIONS.url,{redirect:'manual'}]]);
  failure=Object.assign(new Error('Source returned HTTP 429'),{retryAfterMs:600000,status:429});await assert.rejects(module.collectOfficeDepotPromotions(),error=>error===failure);assert.equal(calls.length,2);
});

test('recognition diagnostics describe response shape without leaking page content or header values',()=>{
  const body='<html><head><title>private-title-value</title><link rel="canonical" href="https://example.test/?secret=private-url-value"></head><body>private-body-value</body></html>';
  assert.throws(()=>parser.parseOfficeDepotPromotions(body,NOW,{status:200,contentType:'text/html; token=private-header-value'}),error=>{
    assert.match(error.message,/status=200 media=text\/html/);assert.match(error.message,/titleMatch=false/);assert.match(error.message,/stateScripts=0/);assert.doesNotMatch(error.message,/private-|example\.test|token=/);return true;
  });
  assert.throws(()=>parser.parseOfficeDepotPromotions(body,NOW,{status:999,contentType:'private-custom-value'}),/status=unknown media=other/);
});

test('the coupon shelf renders Eastern Time and print restrictions with its existing copy and source controls',()=>{
  const h=reactHarness(),rows=parse().entries;
  const module=compile('app/coupon-library.tsx',{react:h.react,'lucide-react':new Proxy({},{get:(_,name)=>name}),'./use-coupon-feed':{useCouponFeed:()=>({data:{rows:[],retailers:[],total:0,totalPages:1},loading:false,error:''})},'./use-retailer-promotions':{useRetailerPromotions:()=>({data:{rows,stores:[{id:'officedepot',name:'Office Depot',count:1}]},loading:false,error:''})},'../lib/retailer-promotions':domain},{location:{href:'https://site.test/coupons?store=officedepot'}});
  h.render(()=>module.default({now:NOW}));const card=find(h.view,node=>node.props?.className==='wcp-library-card wcp-official-card'),text=textOf(card);
  assert.match(text,/Eastern Time/);assert.doesNotMatch(text,/Central Time|Clip at Staples/);assert.match(text,/Print Services Purchase/);assert.match(text,/Not combinable/);assert.match(text,/Code to useSUMMER20/);assert.match(text,/Start date not supplied/);h.unmount();
});
