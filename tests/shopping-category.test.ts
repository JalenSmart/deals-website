import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {classify,retailCategory} from '../lib/retailer-core';
import type {Category} from '../lib/catalog';

const evidence=JSON.parse(fs.readFileSync(new URL('./fixtures/shopping-category-evidence.json',import.meta.url),'utf8'));
for(const c of evidence.cases)test(`observed product category: ${c.id}`,()=>assert.equal(retailCategory(c.input),c.expected,c.reason));
for(const c of evidence.holdouts)test(`category ambiguity: ${c.title}`,()=>assert.equal(classify(c.title),c.expected,c.reason));
for(const c of evidence.adversarial)test(`product wording collision: ${c.title}`,()=>assert.equal(classify(c.title),c.expected,c.reason));
test('Woot storefront fallback uses observed supported hosts without overriding product evidence',()=>{
  for(const [host,expected] of [['sports.woot.com','sports'],['computers.woot.com','computers']] as const){
    assert.equal(retailCategory({source:'woot',url:`https://${host}/offers/example`,title:'Unspecified item',category:'other'}),expected);
    assert.equal(retailCategory({source:'woot',url:`https://${host}/offers/example`,title:'Men’s Leather Shoes',category:expected as Category}),'shoes');
  }
});
