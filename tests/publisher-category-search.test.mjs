import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {load,site} from './plain-cart-harness.mjs';
const require=createRequire(path.join(site,'package.json'));
const cheerio=require('cheerio');
const {createDealNewsParser}=await import(pathToFileURL(path.join(site,'lib/dealnews-feed.mjs')));
const parse=createDealNewsParser(cheerio.load);
const {publisherQuery}=load('lib/publisher-query.ts');
const here=path.dirname(fileURLToPath(import.meta.url));
const now=Date.parse('2026-09-14T01:00:00Z');
const entries=['oldnavy-deals.xml','oldnavy-super.xml','oldnavy-first-purchase.xml'].flatMap(name=>parse(fs.readFileSync(path.join(here,'fixtures/dealnews-categories',name),'utf8'),{observedAt:now}).entries);
const feed={retailerId:'oldnavy',retailer:'Old Navy',observedAt:new Date(now).toISOString(),feedUrl:'https://www.dealnews.com/s362/Old-Navy/?rss=1',entries,rejected:0};
const search=(q,extras={},at=now,record=feed)=>publisherQuery([record],new URLSearchParams({q,...extras}),at);

test('real archived Old Navy coupon reports can be found by their supplied clothing category',()=>{
 assert.equal(entries.length,3);
 assert.ok(entries.every(entry=>entry.category==='Clothing & Accessories'));
 assert.ok(entries.every(entry=>!/clothing/i.test(`${entry.title} ${entry.descriptionText}`)));
 assert.equal(search('clothing',{store:'oldnavy',codes:'yes'}).total,3);
 assert.deepEqual(search('clothing',{store:'oldnavy',codes:'yes'}).rows.map(row=>row.couponCodes[0]).sort(),['14DAYPASS','DEALS','SUPER']);
});

test('category words combine with original code and eligibility text without broadening store filters',()=>{
 const result=search('clothing DEALS credit card',{store:'oldnavy',codes:'yes'});
 assert.equal(result.total,1);
 const original=entries.find(entry=>entry.couponCodes.includes('DEALS'));
 assert.deepEqual(result.rows[0],original);
 assert.match(result.rows[0].descriptionText,/Old Navy Store Credit Card/);
 assert.match(result.rows[0].descriptionText,/\$50/);
 assert.equal(result.rows[0].reportedPriceCents,null);
 assert.equal(search('clothing DEALS',{store:'walmart'}).total,0);
 assert.equal(search('clothing DEALS milk').total,0);
});

test('category matching keeps Unicode normalization and every-term behavior',()=>{
 assert.equal(search('  ＣＬＯＴＨＩＮＧ\t\nＤＥＡＬＳ  ').total,1);
 assert.equal(search('accessories SUPER').total,1);
 assert.equal(search('clothing refrigerator').total,0);
});

test('category matching does not revive stale or expired reports',()=>{
 assert.equal(search('clothing',{},now+1800000).total,0);
 assert.equal(search('clothing',{},now,{...feed,entries:entries.map(row=>({...row,validUntil:new Date(now).toISOString()}))}).total,0);
});

test('legacy reports without a category remain searchable without indexing the word undefined',()=>{
 const record={...feed,entries:entries.map(({category,...entry})=>entry)};
 assert.equal(search('DEALS',{},now,record).total,1);
 assert.equal(search('undefined',{},now,record).total,0);
});
