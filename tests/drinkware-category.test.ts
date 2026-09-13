import test from 'node:test';
import assert from 'node:assert/strict';
import {primaryProductCategory} from '../lib/product-category';
import {classify, retailCategory} from '../lib/retailer-core';

const drinkwareCases = [
  'Olympia Tools Vacuum Insulated Glass',
  'Vacuum Insulated Travel Mug',
  'Vacuum-insulated Stainless Steel Water Bottle, 24 oz',
  'Vacuum, Insulated Glass',
  'Vacuum | Insulated Glass',
  'Vacuum Insulated Flask, 750 ml',
  'Insulated Thermos, 20 oz',
  'Thermos Stainless King Vacuum Insulated Beverage Bottle, 40 oz',
  'Hydro Flask Travel Tumbler with Handle, Lid and Straw - Insulated Stainless Steel in 40 Oz Black',
  'Takeya - 40-oz. Straw Tumbler with Handle - Ombre Adventure',
  'Takeya - Traveler 25-oz. Leakproof Flip-Lock Mug - Arctic',
  'adidas 750 ML (28 oz) Stadium Refillable Plastic Sport Water Bottle',
  'Ceramic Coffee Mug with Replacement Lid',
  'Vacuum Insulated Travel Mug with Straw and Cleaning Brush',
  'Oneida Coffee Mug Set, First Blooms Blue Mugs 2 Pieces',
];
for (const title of drinkwareCases) test('drinkware positive: '+title,()=>{
  assert.equal(primaryProductCategory(title),'home');
  assert.equal(classify(title),'home');
  assert.equal(retailCategory({source:'woot',url:'https://tools.woot.com/offers/fixture',title,category:'tools'}),'home');
});

const unchangedCases = [
  ['Robot Vacuum Cleaner with Pet Hair Brush','appliances'],
  ['Cordless Vacuum Cleaner with Bonus Coffee Mug','appliances'],
  ['Robot Vacuum, Bonus Vacuum Insulated Travel Mug','appliances'],
  ['Dyson V8 Vacuum | Coffee Mug Bonus','appliances'],
  ['Ninja BlendBOSS Tumbler Blender','appliances'],
  ['Vacuum Cleaner Replacement Filter','appliances'],
  ['Robot Vacuum, Replacement HEPA Filter','appliances'],
  ['Vacuum Insulated Mug Paperback Manual','books'],
  ['Thermos Water Bottle Repair Kindle Edition','books'],
  ['Toy Vacuum Insulated Water Bottle','toys'],
  ['Kids Vacuum Insulated Water Bottle','kids'],
  ['Vacuum Insulated Water Bottle for Kids','kids'],
  ['Coffee Mug Printed T-Shirt','clothing'],
  ['Water Bottle Holder for Bicycle','sports'],
  ['Vacuum Tube Guitar Amplifier','music'],
  ['Vacuum Brake Bleeder Automotive Kit','automotive'],
];
for (const [title,expected] of unchangedCases) test('drinkware preserves actual product: '+title,()=>assert.equal(classify(title),expected));

const abstainCases = [
  'Replacement Lid for Vacuum Insulated Travel Mug',
  'Vacuum Insulated Travel Mug, Replacement Lid',
  'Vacuum Insulated Bottle Cap',
  'Vacuum Insulated Water Bottle Cleaning Brush',
  'Vacuum Insulated Water Bottle Carrier Strap',
  'Vacuum Insulated Mug Sleeve',
  'Vacuum Insulated Mug Decals',
  'Coffee Mug Heat Press Machine',
  'Electric Coffee Mug Warmer',
  'Coffee Mug Heater',
  'Coffee Mug Milk Frother',
  'Water Bottle Pump',
  'Water Bottle Dispenser',
  'Vacuum Insulated Water Bottle Replacement Filter',
  'Self-Heating Travel Mug',
  'Mug Shot Camera',
  'Root Beer Mug Drink Mix by SodaStream',
  'Rock Tumbler',
  'Rotary Steel Tumbler Polishing Machine',
  'Vacuum Insulated Glass Window Panel',
  'Vacuum Insulated Glass Door',
  'Vacuum Insulated Laboratory Vial',
  'Thermos 16oz Stainless Steel Food Jar',
  'Thermos Lunch Box',
  'Thermos Mystery Product',
  'Insulated Mystery Product',
  'Generic Bottle',
  'Glass Sheet',
];
for (const title of abstainCases) test('drinkware abstains without a finished drinking vessel: '+title,()=>assert.equal(primaryProductCategory(title),null));

test('ambiguous vacuum glass alone is not enough for a new drinkware override',()=>{
  // The legacy vacuum rule still owns this ambiguous title; do not claim a fix.
  assert.notEqual(primaryProductCategory('Vacuum Glass'),'home');
});

test('drinkware does not override explicit game aggregator categories',()=>{
  for(const source of ['steam','cheapshark','gamerpower']) assert.equal(retailCategory({source,url:'https://example.invalid/',title:'Vacuum Insulated Travel Mug',category:'gaming'}),'gaming');
});
