import test from 'node:test';
import assert from 'node:assert/strict';
import {classify,retailCategory} from '../lib/retailer-core';
import type {Deal} from '../lib/catalog';

const classifyAs=(cases:readonly (readonly [string,Deal['category']])[])=>{
 for(const [title,category] of cases)assert.equal(classify(title),category,title);
};

test('actual reported Woot titles use product class instead of broad storefront fallback',()=>{
 const cases=[['TURBRO 14k BTU Portable Air Conditioner','appliances'],['California Umbrella Outdoor Chair Pad Set of 2','garden'],['EVAJOY 10ft x 30in Above Ground Swimming Pool','garden']] as const;
 classifyAs(cases);
 for(const [title,category] of cases)assert.equal(retailCategory({source:'woot',url:'https://tools.woot.com/offers/fixture',title,category:'tools'}),category);
});
test('air-conditioner manuals and games reach existing media/game rules before appliances',()=>{
 classifyAs([
  ['Air Conditioner Repair Paperback Manual','books'],
  ['Air Conditioner Repair Hardcover Manual','books'],
  ['Air Conditioner Repair Audiobook','books'],
  ['Air Conditioner Simulator Video Game','gaming'],
  ['Air-Conditioner Simulator Xbox','gaming'],
  ['Air Conditioner Repair Software','software'],
  ['Toy Air Conditioner','toys'],
 ]);
});
test('real air conditioners remain appliances across narrow wording variations',()=>{
 classifyAs([['Portable Air-Conditioner 14000 BTU','appliances'],['Window Air Conditioners','appliances'],['Portable AIR CONDITIONER with Remote','appliances'],['8000 BTU Window Air Conditioner with Bluetooth','appliances']]);
});
test('clear beauty terms remain beauty even when an air-conditioner phrase appears',()=>{
 classifyAs([['Shampoo and Conditioner Set','beauty'],['Hair Conditioner for Dry Hair','beauty'],['Leave-in Conditioner','beauty'],['Serum for Dry Hair in Air Conditioner Rooms','beauty'],['Shampoo for Air Conditioner Dryness','beauty'],['Deep Conditioning Hair Mask and Shampoo','beauty']]);
});
test('outdoor cushions and backyard pools match specific object phrases',()=>{
 classifyAs([['Outdoor Waterproof Chair Cushions 2 Pack','garden'],['Patio Dining Chair Pads','garden'],['Seat Cushions for Outdoor Chairs','garden'],['Above-Ground Pool 12ft','garden'],['Inflatable Pool 10ft','garden'],['Swimming Pools for Backyard','garden']]);
});
test('generic AC, pad, outdoor, pool and brand names do not become new category evidence',()=>{
 classifyAs([['AC/DC Back in Black Vinyl Record','books'],['AC Power Adapter USB Charger','electronics'],['Pool Table Billiards Set','other'],['Pool Cue Rack','other'],['Pool Party Xbox Video Game','gaming'],['Outdoor Gaming Mouse Pad','computers'],['Outdoor Waterproof Bluetooth Speaker','electronics'],['Office Chair Seat Pad','office'],['California Umbrella Ratchet Wrench Set','tools'],['EVAJOY Tool Storage Cabinet','home'],['TURBRO Mystery Product','other']]);
 assert.equal(classify('Pool Table Billiards Set','sports'),'sports');
});
test('existing toys, kids, books, games and arts retain priority over outdoor object phrases',()=>{
 classifyAs([['LEGO Swimming Pool Set','toys'],['Kids Inflatable Pool','kids'],['Swimming Pool Paperback Novel','books'],['Swimming Pool Video Game Xbox','gaming'],['Outdoor Chair Pad Sewing Craft Kit','arts']]);
});
test('existing direct categories, unknown fallback and aggregator categories remain intact',()=>{
 classifyAs([['Pokemon TCG Booster Bundle','collectibles'],['Running Shoes','shoes'],['Lipstick Set','beauty'],['Garden Hose','garden'],['Power Drill','tools'],['Office Desk','office'],['Air Purifier','appliances'],['Dining Table','home'],['Gaming Monitor','computers'],['Smartphone','phones'],['Portable Blender','appliances'],['Mystery Object','other']]);
 assert.equal(classify('Mystery Object','tools'),'tools');
 assert.equal(retailCategory({source:'steam',url:'https://store.steampowered.com/app/1/',title:'Air Conditioner Simulator',category:'gaming'}),'gaming');
});
