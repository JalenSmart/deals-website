import test from 'node:test';
import assert from 'node:assert/strict';
import {addonItem,addonMoney,addonTotals,unknownExtraCosts,type AddonPreset} from '../lib/addon-draft';
import {compareAddonEstimate} from '../lib/addon-estimates';
const draft={title:'Extra item',price:'5',quantity:'1',product:'123'};
const preset:AddonPreset={token:'a',item:{key:'a',title:'Extra item',itemId:'123',quantity:1,unitPriceCents:500,sellerId:'s',variantId:'v',listingOfferId:'l',priceVerified:true},productUrl:'https://www.walmart.com/ip/123',validUntil:Date.parse('2026-09-14T00:00:00Z')};
const result=()=>compareAddonEstimate({items:[{key:'a',title:'Original',quantity:1,unitPriceCents:2000}],offers:[{id:'threshold',title:'Synthetic coupon',kind:'amount',mechanism:'other',scope:{kind:'cart'},minimumSpendCents:2500,amountCents:1000,channel:'any',expiresAt:null,verified:false}],shopper:{channel:'shipping',beforeCharges:{shippingCents:null,taxCents:null,feesCents:null}},now:'2026-09-13T12:00:00Z'},addonItem(draft,'extra',null));

test('money preserves unknown, true zero, decimal cents and the planner maximum',()=>{
 for(const [value,expected] of [['',null],['0',0],['0.00',0],['0.1',10],['19.99',1999],['1000000.00',100000000]] as const)assert.equal(addonMoney(value),expected);
});
test('money rejects malformed, rounded, negative, nonfinite and excessive values',()=>{
 for(const value of [' ','-1','+1','1e2','NaN','Infinity','.50','1.005','00.50','1,000','$5','1000000.01','10000000','1\n'])assert.throws(()=>addonMoney(value),value);
});
test('draft validates names and quantities while unknown price stays usable',()=>{
 assert.equal(addonItem({...draft,price:''},'x',null).unitPriceCents,null);
 for(const quantity of ['0','100','-1','1.5','1e1',''])assert.throws(()=>addonItem({...draft,quantity},'x',null));
 for(const title of [' ','x'.repeat(501),'a\u0000b','line\nline'])assert.throws(()=>addonItem({...draft,title},'x',null));
 assert.equal(addonItem({...draft,title:'  Name  ',quantity:'99'},'x',null).title,'Name');
});
test('exact Walmart identity is optional and hostile product locations are rejected',()=>{
 assert.equal(addonItem({...draft,product:''},'x',null).itemId,undefined);
 assert.equal(addonItem({...draft,product:'https://www.walmart.com/ip/product-name/123'},'x',null).itemId,'123');
 for(const product of ['https://walmart.com.evil.test/ip/123','https://evil.test/ip/123','javascript:alert(1)','https://user@www.walmart.com/ip/123'])assert.throws(()=>addonItem({...draft,product},'x',null));
});
test('matching preset keeps seller and variant scope without elevating price evidence',()=>{
 const item=addonItem({...draft,price:'6.50',quantity:'2'},'x',preset);
 assert.equal(item.sellerId,'s');assert.equal(item.variantId,'v');assert.equal(item.listingOfferId,'l');assert.equal(item.priceVerified,false);assert.equal(item.unitPriceCents,650);
});
test('changed name or product drops preset seller, variant and listing bindings',()=>{
 for(const changed of [{...draft,title:'Different'},{...draft,product:'456'},{...draft,product:''}]){
  const item=addonItem(changed,'x',preset);assert.equal(item.sellerId,undefined);assert.equal(item.variantId,undefined);assert.equal(item.listingOfferId,undefined);
 }
});
test('unknown charges cannot silently become zero while a genuine zero is usable',()=>{
 const r=result(),zero={shipping:'0',tax:'0',fees:'0'};
 assert.equal(r.netMerchandiseBenefitCents,500);
 assert.deepEqual(addonTotals(r,unknownExtraCosts,unknownExtraCosts),{beforeTotal:null,afterTotal:null,benefit:null});
 assert.deepEqual(addonTotals(r,zero,zero),{beforeTotal:2000,afterTotal:1500,benefit:500});
 for(const field of ['shipping','tax','fees'])assert.equal(addonTotals(r,zero,{...zero,[field]:''}).benefit,null);
});
test('extra shipping reverses a merchandise saving and exact cents are retained',()=>{
 const r=result();assert.deepEqual(addonTotals(r,{shipping:'0',tax:'0.01',fees:'0'},{shipping:'8',tax:'0.02',fees:'0'}),{beforeTotal:2001,afterTotal:2302,benefit:-301});
});
test('invalid charges and unknown merchandise never yield a checkout saving',()=>{
 const r=result(),zero={shipping:'0',tax:'0',fees:'0'};
 assert.throws(()=>addonTotals(r,zero,{...zero,shipping:'-5'}));
 const unknown={...r,after:{...r.after,merchandiseAfterCents:null}};
 assert.equal(addonTotals(unknown,zero,zero).benefit,null);
});
