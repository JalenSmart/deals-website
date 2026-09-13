import test from 'node:test';
import assert from 'node:assert/strict';
import {imageCandidates} from '../lib/images.ts';
const list=(image,imageFallbacks=[])=>imageCandidates({image,imageFallbacks});
const amazon='https://m.media-amazon.com/images/I/ASSET._AC_SX300_.jpg';
test('Amazon upgrade preserves exact asset and retains original',()=>assert.deepEqual(list(amazon),['https://m.media-amazon.com/images/I/ASSET.jpg',amazon]));
test('every fallback receives the same upgrade after its primary alternatives',()=>{
 const ikea='https://www.ikea.com/us/en/images/products/asset__123_s5.jpg?f=xxs';assert.deepEqual(list(amazon,[ikea]),['https://m.media-amazon.com/images/I/ASSET.jpg',amazon,'https://www.ikea.com/us/en/images/products/asset__123_s5.jpg',ikea]);
});
test('Old Navy removes only dimensions and preserves source quality',()=>{
 const url='https://oldnavy.gap.com/webcontent/0063/605/870/cn63605870.jpg?q=h&w=480';assert.deepEqual(list(url),['https://oldnavy.gap.com/webcontent/0063/605/870/cn63605870.jpg?q=h',url]);
});
test('Walmart keeps background/variant while removing exact sizing parameters',()=>{
 const url='https://i5.walmartimages.com/seo/exact-asset.jpeg?odnHeight=200&odnWidth=200&odnBg=FFFFFF&variant=blue';assert.deepEqual(list(url),['https://i5.walmartimages.com/seo/exact-asset.jpeg?odnBg=FFFFFF&variant=blue',url]);
});
test('REI existing larger candidate keeps other parameters and original',()=>{
 const url='https://www.rei.com/media/product/123456?size=240&color=black';assert.deepEqual(list(url),['https://www.rei.com/media/product/123456?size=2000&color=black',url]);
});
test('unrecognized CDNs and signed source parameters are not rewritten generically',()=>{
 const url='https://example.test/exact-item.jpg?w=200&signature=SYNTHETIC';assert.deepEqual(list(url),[url]);
});
test('Nike transformation commas and colorway path stay intact',()=>{
 const url='https://static.nike.com/a/images/c_limit,w_318,f_auto/t_product_v1/exact-colorway/shoe.png';assert.deepEqual(list(url),[url]);
});
test('Best Buy exact provided image remains untouched',()=>{
 const url='https://pisces.bbystatic.com/image2/BestBuy_US/images/products/asset.jpg;maxHeight=2000;maxWidth=2000';assert.deepEqual(list(url),[url]);
});
test('lookalike merchant hosts are never rewritten',()=>{
 for(const url of ['https://m.media-amazon.com.example.test/images/I/ASSET._SX200_.jpg','https://notgap.com/webcontent/a.jpg?w=200','https://i5.walmartimages.com.example.test/a.jpg?odnWidth=20'])assert.deepEqual(list(url),[url]);
});
test('protocol-relative HTTPS source images normalize',()=>assert.deepEqual(list('//images.example.test/asset.jpg'),['https://images.example.test/asset.jpg']));
test('invalid primary never prevents a usable exact fallback',()=>assert.deepEqual(list('data:image/png;base64,placeholder',['https://images.example.test/asset.jpg']),['https://images.example.test/asset.jpg']));
test('data/script/file/plain HTTP, credentials, controls and oversized URLs are rejected',()=>{
 for(const url of ['data:image/png;base64,x','javascript:alert(1)','file:///tmp/image.png','http://images.example.test/item.jpg','https://a:b@images.example.test/item.jpg','https://images.example.test:8000/item.jpg','https://images.example.test/\nitem.jpg','https://images.example.test/'+ 'a'.repeat(4096)])assert.deepEqual(list(url),[]);
});
test('deduplication preserves candidate order and does not mutate source data',()=>{
 const input={image:amazon,imageFallbacks:[amazon,'https://m.media-amazon.com/images/I/ASSET.jpg']},before=JSON.stringify(input);assert.deepEqual(imageCandidates(input),['https://m.media-amazon.com/images/I/ASSET.jpg',amazon]);assert.equal(JSON.stringify(input),before);
});
test('candidate work and fallback count are bounded',()=>{
 const urls=Array.from({length:100},(_,i)=>`https://images.example.test/${i}.jpg`);assert.deepEqual(list('',urls),urls.slice(0,4));
});
test('unrecognized Amazon paths do not undergo product-asset rewrite',()=>{
 const url='https://m.media-amazon.com/something/ASSET._SX200_.jpg';assert.deepEqual(list(url),[url]);
});
