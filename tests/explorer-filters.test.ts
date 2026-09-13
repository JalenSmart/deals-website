import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultExplorerFilters,readExplorerFilters,writeExplorerFilters,filterShareUrl,maximumPrice} from '../lib/explorer-filters';
import {productLinkKey} from '../lib/product-search';

test('All filter choices roundtrip through a link, including zero price, source ZIP and no coupons',()=>{
  const filters={query:'C++ & vacuum',category:'home' as const,retailer:'walmart',condition:'used' as const,sort:'price-desc' as const,maxPrice:'0',minDiscount:23,includeCoupons:false,sourceZip:'01001',priceContext:'source-location' as const};
  const url=filterShareUrl('https://example.test',filters);
  assert.deepEqual(readExplorerFilters(new URL(url).search),filters);
});
test('Browser URL updates preserve deal selection, unrelated parameters, hash and history origin',()=>{
  const input=new URL('https://example.test/?deal=amazon-B012345678&via=friend#results');
  const result=writeExplorerFilters(input,{...defaultExplorerFilters,query:'[x]',retailer:'amazon'});
  assert.equal(result.searchParams.get('deal'),'amazon-B012345678');assert.equal(result.searchParams.get('via'),'friend');assert.equal(result.hash,'#results');assert.equal(input.searchParams.has('q'),false);
});
test('Shared filter URL starts clean and never carries the open deal, identity or unrelated parameters',()=>{
  const link=new URL(filterShareUrl('https://example.test/?deal=private&token=secret#old',{...defaultExplorerFilters,retailer:'target'}));
  assert.equal(link.pathname,'/');assert.equal(link.search,'?retailer=target');assert.equal(link.hash,'');
});
test('Reset removes every filter parameter and preserves a separately selected deal',()=>{
  const url=new URL('https://example.test/?q=hi&category=gaming&retailer=steam&condition=new&sort=price&maxPrice=5&minDiscount=10&includeCoupons=false&deal=example');
  const reset=writeExplorerFilters(url,defaultExplorerFilters);assert.equal(reset.search,'?deal=example');
});
test('Malformed, repeated and excessive filter values fall back independently without breaking the feed',()=>{
  const bad=['q=%00','q='+('x'.repeat(161)),'category=nope','retailer=UPPER','condition=broken','sort=random','maxPrice=-1','maxPrice=Infinity','maxPrice=1000000','maxPrice=1e3','minDiscount=101','minDiscount=-1','includeCoupons=0'];
  for(const query of bad)assert.deepEqual(readExplorerFilters(query),defaultExplorerFilters,query);
  assert.deepEqual(readExplorerFilters('retailer=amazon&retailer=walmart&sort=price&sort=newest&maxPrice=0&maxPrice=1'),defaultExplorerFilters);
  assert.equal(readExplorerFilters('retailer=cs-6&sort=price&maxPrice=bad').retailer,'cs-6');assert.equal(readExplorerFilters('retailer=cs-6&sort=price&maxPrice=bad').sort,'price');
});
test('Valid non-default enum choices and decimal limits restore accurately',()=>{
  for(const sort of ['best','newest','discount','savings','price','price-desc','ending-soon'])assert.equal(readExplorerFilters('sort='+sort).sort,sort);
  for(const condition of ['all','new','used','open-box','refurbished','unknown'])assert.equal(readExplorerFilters('condition='+condition).condition,condition);
  assert.equal(readExplorerFilters('maxPrice=12.50&minDiscount=12.5').maxPrice,'12.5');assert.equal(readExplorerFilters('maxPrice=12.50&minDiscount=12.5').minDiscount,12.5);
  assert.equal(maximumPrice('0'),0);assert.equal(maximumPrice(''),null);assert.equal(maximumPrice('-1'),null);
  for(const value of ['0.0000001','999999.999','1e-7']){assert.equal(maximumPrice(value),null);assert.equal(readExplorerFilters('maxPrice='+value).maxPrice,'');}
  assert.equal(readExplorerFilters('minDiscount=0.0000001').minDiscount,0);
});
test('Long pasted product URLs become bounded product keys without retaining tracking or seller data',()=>{
  const url='https://www.amazon.com/product-title/dp/B0ABC12345?tag='+('x'.repeat(1000))+'&seller=someone';
  assert.equal(productLinkKey(url),'amazon:b0abc12345');
  assert.equal(productLinkKey('https://www.walmart.com/ip/title/12345?selectedSellerId=other'),'walmart:12345');
  assert.equal(productLinkKey('https://www.homedepot.com/p/Some-Tool/123456789'),'homedepot:123456789');
  assert.equal(productLinkKey('https://www.lowes.com/pd/Some-Tool/123456789'),'lowes:123456789');
});
test('Pasted links reject explicit default ports, escapes, non-product paths and oversized inputs',()=>{
  for(const url of ['https://www.amazon.com:443/dp/B0ABC12345','https://www.amazon.com/dp/%42%30ABC12345','https://www.amazon.com/dp/B0ABC12345?x=%ZZ','https://www.amazon.com\\@evil.test/dp/B0ABC12345','https://www.amazon.com/s?k=B0ABC12345','https://www.amazon.com/dp/B0ABC12345?x='+('x'.repeat(4096))])assert.equal(productLinkKey(url),null,url.slice(0,100));
});
