import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const site=process.env.PRICE_DEALS_SITE||fileURLToPath(new URL('..',import.meta.url));
const require=createRequire(path.join(site,'package.json')),ts=require('typescript');
const load=(relative,overrides={})=>{const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL(relative,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,URL,Set,Date,Intl,Error,require:name=>overrides[name]||require(name)});return exports;};
const boundary=load('../lib/publisher-markup.ts');
const ui=load('../app/publisher-offer.tsx',{'../lib/publisher-markup':boundary});
const {publisherMarkup,publisherUrl}=boundary,{createElement}=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{load:cheerio}=require('cheerio');
const source={publisher:'DealNews',title:'Exact <unmodified> title & offer',url:'https://www.dealnews.com/widget.html?iref=rss&x=1',descriptionHtml:'<p>Use <strong>HELLO20</strong> &amp; save.</p><a href="https://www.dealnews.com/lw/click.html?2,123,456">Original referral</a>',publishedAt:'2026-09-13T21:00:00Z',observedAt:'2026-09-13T23:00:00Z',expiresAt:'2026-09-14T01:00:00Z'};
const render=offer=>renderToStaticMarkup(createElement(ui.default,{offer}));
test('full original title, readable description and original referral links survive React rendering',()=>{
 const output=cheerio(render(source));assert.equal(output('h3').first().text(),source.title);
 assert.equal(output('.publisher-offer-content').text(),'Use HELLO20 & save.Original referral');
 assert.equal(output('.publisher-offer-content a').attr('href'),'https://www.dealnews.com/lw/click.html?2,123,456');
 assert.equal(output('.publisher-offer-heading a').attr('href'),source.url);
 assert.equal(output('.publisher-offer-content a').attr('rel'),'sponsored noopener noreferrer');
});
test('publisher metadata distinguishes feed observation from retailer confirmation',()=>{
 const output=render(source);assert.match(output,/Reported by DealNews/);assert.match(output,/Published by DealNews/);assert.match(output,/Feed checked/);
 assert.match(output,/not been independently confirmed with the retailer/);assert.match(output,/Reported expiry/);assert.match(output,/UTC/);
});
test('scripts, active embeds, controls, foreign namespaces and event handlers are rejected',()=>{
 for(const markup of ['<script>alert(1)</script>','<iframe src="https://www.dealnews.com"></iframe>','<form>Foo</form>','<svg><a>Foo</a></svg>','<math>Foo</math>','<video>Foo</video>','<p onclick="x()">Foo</p>','<img src="https://d.dlnws.com/a.jpg" onerror="x()">','<p is="custom-element">Foo</p>','<a href="https://www.dealnews.com" srcdoc="x">Foo</a>'])assert.equal(publisherMarkup(markup),null,markup);
});
test('unsafe and ambiguous URLs cannot reach rendered href or src',()=>{
 for(const url of ['javascript:alert(1)','data:text/html,x','http://www.dealnews.com/','https://user@www.dealnews.com/','https://www.dealnews.com:444/','https://www.dealnews.com.evil.test/','https://evil.test/','//www.dealnews.com/','https://www.dealnews.com/ x','https://www.dealnews.com\\@evil.test/']){
  assert.equal(publisherUrl(url),null,url);assert.equal(publisherMarkup(`<a href="${url}">Link</a>`),null,url);
 }
 assert.equal(publisherMarkup('<a href="jav&#x61;script:alert(1)">Link</a>'),null);
 assert.equal(publisherMarkup('<img src="https://d.dlnws.com/a.jpg" srcset="https://evil.test/b.jpg 2x">'),null);
});
test('source styling and classes cannot inject overlays or affect surrounding layout',()=>{
 const output=render({...source,descriptionHtml:'<div class="modal-close" style="position:fixed;inset:0;z-index:999999">Original text</div><img src="https://d.dlnws.com/a.jpg" style="float:left; background:url(https://evil.test)" alt="Original photo">'});
 assert.ok(!output.includes('position:fixed'));assert.ok(!output.includes('modal-close'));assert.ok(!output.includes('evil.test'));
 assert.match(output,/Original text/);assert.match(output,/alt="Original photo"/);assert.match(output,/src="https:\/\/d.dlnws.com\/a.jpg"/);
});
test('missing or rejected content offers an attributed original link and never injects raw markup',()=>{
 const output=render({...source,descriptionHtml:'<script>ATTACK()</script>'});assert.ok(!output.includes('ATTACK'));
 assert.match(output,/Read the complete description on DealNews/);assert.equal(cheerio(output)('.publisher-offer-fallback a').attr('href'),source.url);
});
test('unsafe outer source URLs remain unlinked and unknown publishers are hidden',()=>{
 assert.equal(cheerio(render({...source,url:'javascript:alert(1)'}))('.publisher-offer-heading a').length,0);
 assert.equal(render({...source,publisher:'Other'}),'');assert.equal(render(undefined),'');
});
test('markup bounds prevent unbounded work',()=>{
 assert.equal(publisherMarkup('x'.repeat(100001)),null);assert.equal(publisherMarkup('<div>'.repeat(30)+'Text'+'</div>'.repeat(30)),null);
 assert.equal(publisherMarkup('<br>'.repeat(2001)),null);assert.equal(publisherMarkup('<!DOCTYPE html><p>Text</p>'),null);
});
test('missing timestamps are stated and compact cards contain attribution only',()=>{
 const output=render({...source,expiresAt:null,publishedAt:'invalid'});assert.match(output,/Not supplied/);
 assert.equal(cheerio(renderToStaticMarkup(createElement(ui.PublisherAttribution,{publisher:'DealNews'}))).text(),'Reported by DealNews');
 assert.equal(renderToStaticMarkup(createElement(ui.PublisherAttribution,{publisher:'Other'})),'');
});
