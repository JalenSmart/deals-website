import {test} from "node:test";
import assert from "node:assert/strict";
import {imageCandidates} from "../lib/images";
import {advertisedRange,dateBoundary} from "../lib/retail-validity.js";
import {parseGeocode,buildQuery,parseStores} from "../lib/location.js";
import {parseWoot} from "../lib/woot";
test("retailer images retain larger renditions and their original fallback",()=>{
  const sources=[['https://www.ikea.com/us/en/images/products/chair.jpg?f=xxs','https://www.ikea.com/us/en/images/products/chair.jpg'],['https://www.rei.com/media/product/184879','https://www.rei.com/media/product/184879?size=2000'],['https://oldnavy.gap.com/webcontent/image.jpg?q=h&w=480','https://oldnavy.gap.com/webcontent/image.jpg?q=h'],['https://m.media-amazon.com/images/I/item._AC_SR240,220_.jpg','https://m.media-amazon.com/images/I/item.jpg']];
  for(const [original,larger]of sources){const options=imageCandidates({image:original});assert.equal(options[0],larger);assert.ok(options.includes(original));}
  assert.deepEqual(imageCandidates({image:'https://example.com/image.jpg?size=100'}),['https://example.com/image.jpg?size=100']);
});
test('Woot selects the largest supplied product photo instead of a smaller matching aspect ratio',()=>{
  const photos=[{Url:'https://example.test/thumbnail.jpg',Width:768,Height:576},{Url:'https://example.test/full.jpg',Width:1500,Height:1351},{Url:'https://example.test/no-size.jpg'}];
  const batch=parseWoot({data:{searchOffers:{Offers:[{Id:'photo',Title:'Example item',Slug:'example-item',Site:{Hostname:'www.woot.com'},Photos:photos,Items:[{SalePrice:10,ListPrice:30}]}]}}});
  assert.equal(batch.deals[0].image,photos[1].Url);assert.deepEqual(batch.deals[0].imageFallbacks,[photos[0].Url,photos[2].Url]);assert.equal(photos[0].Width,768);
});
test("source calendar dates are parsed without inventing retailer timezones",()=>{
  assert.equal(advertisedRange('Price valid Sep 8, 2026 - Oct 12, 2026','ikea')?.endsOn,'2026-10-12');
  assert.equal(advertisedRange('Valid 8/24/26 – 9/20/26','costco')?.startsOn,'2026-08-24');
  assert.throws(()=>dateBoundary('2026-09-21',undefined));
  assert.equal(new Date(dateBoundary('2026-09-21','America/New_York')).toISOString(),'2026-09-21T04:00:00.000Z');
});
test("city lookup retains ZIP choices and nearby places never assert local stock",()=>{
  const data=parseGeocode({'country abbreviation':'US',places:[{'post code':'10001','place name':'New York',latitude:'40.75',longitude:'-73.99'},{'post code':'10002','place name':'New York',latitude:'40.72',longitude:'-73.98'}]});assert.equal(data.requiresSelection,true);assert.equal(data.locations.length,2);
  assert.throws(()=>buildQuery({lat:91,lon:0}));assert.throws(()=>buildQuery({lat:40,lon:-73,category:'all];out;'}));
  const parsed=parseStores({elements:[{type:'node',id:1,lat:40.75,lon:-73.99,tags:{name:'Ulta Beauty',shop:'cosmetics'}},{type:'node',id:2,lat:40.75,lon:-73.99,tags:{name:'Closed shop',shop:'closed'}}]},{lat:40.75,lon:-73.99,radiusMeters:1000});
  assert.equal(parsed.stores.length,1);assert.equal(parsed.stores[0].knownRetailerId,'ulta');assert.equal(parsed.stores[0].localPrice,null);assert.equal(parsed.stores[0].stock,'unverified');
});
test("Woot rejects ambiguous variant prices and withdraws observed sold-out offers",()=>{
  const common={Title:'Gaming headphones',Site:{Hostname:'electronics.woot.com'},Slug:'headphones',Photos:[]};
  const batch=parseWoot({data:{searchOffers:{Offers:[{...common,Id:'sold',SoldOut:true,Items:[{SalePrice:10,ListPrice:30}]},{...common,Id:'range',Items:[{SalePrice:10,ListPrice:30},{SalePrice:15,ListPrice:30}]},{...common,Id:'valid',Items:[{SalePrice:10,ListPrice:30,Attributes:[{Key:'Condition',Value:'New'}]}]}]}}});
  assert.equal(batch.deals.length,1);assert.deepEqual(batch.withdraw,['woot-sold','woot-range']);assert.equal(batch.deals[0].availability,'unknown');
});
