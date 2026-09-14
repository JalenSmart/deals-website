import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';
const site=process.env.PRICE_DEALS_SITE||fileURLToPath(new URL('..',import.meta.url));const require=createRequire(site+'/package.json'),{load}=require('cheerio');
const {createDealNewsParser,extractDealNewsCouponCodes:codes}=await import('../lib/dealnews-feed.mjs');
const parse=createDealNewsParser(load),observedAt=Date.parse('2026-09-14T01:00:00Z');
for(const [file,expected,term]of [
 ['oldnavy-deals.xml','DEALS','Old Navy'],['oldnavy-super.xml','SUPER','clearance'],['oldnavy-first-purchase.xml','14DAYPASS','14 days'],
 ['adidas-no-space.xml','DN15','extra 15%'],['amazon-trailing-space.xml','8POEJG1O','savings of $10'],['sephora-points.xml','SEPTBONUS','500 bonus points'],
])test('real publisher fixture exposes its explicit reported code: '+file,()=>{
 const xml=fs.readFileSync(new URL('./fixtures/dealnews-codes/'+file,import.meta.url),'utf8'),report=parse(xml,{observedAt});assert.equal(report.entries.length,1);const row=report.entries[0];
 assert(row.couponCodes.includes(expected));assert(row.descriptionText.includes(term));assert.equal(row.couponInstructions,row.descriptionText);assert.equal(row.retailerVerified,false);
 const $=load(xml,{xmlMode:true});assert.equal(row.descriptionHtml,$('item > description').text());assert.equal(row.title,$('item > title').text());assert.equal(row.url,$('item > link').text());
 if(file==='sephora-points.xml'){assert.equal(row.reportedPriceCents,null);assert.match(row.descriptionText,/spend \$75/);}
 if(file==='oldnavy-first-purchase.xml')assert.match(row.descriptionText,/first time.*credit card/);
});

test('existing explicit quoted coupon and promo codes retain original source order and case',()=>{
 assert.deepEqual(codes('Coupon code "First25", then promotional code “NEXT10”. Coupon code "First25".'),['First25','NEXT10']);
});
test('quoted spacing, punctuation and direct application instructions preserve complete code tokens',()=>{
 assert.deepEqual(codes('Use code: "ABC15". Enter code \'SAVE_25\'. Coupon "LABORDAY10" applies. promo code"DN15". coupon code "8POEJG1O "'),['ABC15','SAVE_25','LABORDAY10','DN15','8POEJG1O']);
});
test('an uppercase token following an explicit use instruction is a reported code without discount inference',()=>{
 assert.deepEqual(codes('Beauty members can earn 500 bonus points using the code SEPTBONUS. Apply coupon code SAVE10 to eligible items.'),['SEPTBONUS','SAVE10']);
});
test('unrelated codes, quoted product names and personalized-code promises do not create coupons',()=>{
 for(const text of ['Style code IH1104-005','Digital Steam game code XCOM','Postal code 10001','Text the keyword to "888222" to get a code','No coupon code required','Use the code that arrives by email.','Apply code during checkout.','Sign in to get a unique coupon code.','Get shoes called "SAVE20".'])assert.deepEqual(codes(text),[],text);
});
test('malformed, partial and overlong code tokens are never truncated into apparently valid codes',()=>{
 for(const text of ['Use code "A"','Use code "SAVE/20"','Use code "SAVE 20"','Use code "'+ 'A'.repeat(41)+'"','Use code '+'A'.repeat(41),'Use code "SAVE20','Use code REQUIRED','Use code NONE'])assert.deepEqual(codes(text),[],text);
 assert.deepEqual(codes(null),[]);assert.deepEqual(codes('x'.repeat(100001)),[]);
});
test('expired reports stay rejected even when the broader parser recognizes their code',()=>{
 const xml=fs.readFileSync(new URL('./fixtures/dealnews-codes/oldnavy-deals.xml',import.meta.url),'utf8').replace(/<dealnews:expires>[^<]*<\/dealnews:expires>/,'<dealnews:expires>Mon, 01 Jan 2024 00:00:00 GMT</dealnews:expires>');
 const report=parse(xml,{observedAt});assert.equal(report.entries.length,0);assert(report.rejected.some(r=>r.reason==='expired'));
});
