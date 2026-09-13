import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {steamImageFields,gamerPowerImageFields} from '../lib/source-photo-fields.ts';
const base='https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/123/';
test('Steam prefers source large capsule, retaining exact header/small URLs and query',()=>{
 assert.deepEqual(steamImageFields({large_capsule_image:base+'capsule_616x353.jpg?t=1',header_image:base+'header.jpg',small_capsule_image:base+'capsule_184x69.jpg'}),{image:base+'capsule_616x353.jpg?t=1',imageFallbacks:[base+'header.jpg',base+'capsule_184x69.jpg']});
});
test('a valid repeated same-product row can supply a missing photo',()=>{
 assert.equal(steamImageFields([{id:123},{id:123,header_image:base+'header.jpg'}]).image,base+'header.jpg');
});
test('no photo field never causes guessed app filename or URL',()=>assert.deepEqual(steamImageFields({id:123,name:'Synthetic game'}),{image:'',imageFallbacks:[]}));
test('GamerPower uses actual full source image and actual thumbnail',()=>{
 const full='https://www.gamerpower.com/offers/1b/exact.jpg',thumb='https://www.gamerpower.com/offers/1/exact.jpg';assert.deepEqual(gamerPowerImageFields({image:full,thumbnail:thumb}),{image:full,imageFallbacks:[thumb]});
});
test('malformed full image retains valid thumbnail without altering its path',()=>{
 const thumb='https://www.gamerpower.com/offers/1/exact.jpg';assert.deepEqual(gamerPowerImageFields({image:'data:image/png,x',thumbnail:thumb}),{image:thumb,imageFallbacks:[]});
});
test('lookalikes, credentials, non-image paths, fragments and insecure URLs are rejected',()=>{
 for(const url of ['https://shared.akamai.steamstatic.com.example.test/store_item_assets/steam/apps/123/a.jpg','http://shared.akamai.steamstatic.com/store_item_assets/steam/apps/123/a.jpg','https://u:p@shared.akamai.steamstatic.com/store_item_assets/steam/apps/123/a.jpg',base+'a.jpg#x',base+'account'])assert.equal(steamImageFields({header_image:url}).image,'');
 assert.equal(gamerPowerImageFields({image:'https://www.gamerpower.com.example.test/offers/1b/x.jpg'}).image,'');
});
test('deduplicated results and repeated-row work are bounded',()=>{
 const rows=Array.from({length:100},(_,i)=>({large_capsule_image:base+i+'.jpg'}));assert.equal(steamImageFields(rows).imageFallbacks.length,4);assert.deepEqual(steamImageFields([{header_image:base+'a.jpg'},{header_image:base+'a.jpg'}]).imageFallbacks,[]);
});
test('real archived field projection has directly usable images for 98/98 giveaways',()=>{
 const rows=JSON.parse(fs.readFileSync(new URL('./fixtures/source-photo-fields.json',import.meta.url),'utf8')).gamerpower;assert.equal(rows.length,98);assert.equal(rows.filter(row=>gamerPowerImageFields(row).image).length,98);
});
test('real archived Steam rows preserve 29 larger images plus one provided thumbnail',()=>{
 const rows=JSON.parse(fs.readFileSync(new URL('./fixtures/source-photo-fields.json',import.meta.url),'utf8')).steam;assert.equal(rows.length,30);assert.equal(rows.filter(row=>steamImageFields(row).image).length,30);const onlySmall=rows.filter(p=>!p.large_capsule_image&&!p.header_image);assert.equal(onlySmall.length,1);assert.equal(steamImageFields(onlySmall[0]).image,onlySmall[0].small_capsule_image);
});
