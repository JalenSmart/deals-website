// Runtime verification against a running app. Synthetic feed responses stay in
// this browser context; Notification is stubbed and no records are written.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';

const base=process.env.SCAN_BASE_URL||'http://localhost:5173';
const output='audit/penny-runtime';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const until=async(fn,message,timeout=15000)=>{const end=Date.now()+timeout;while(Date.now()<end){if(await fn())return;await sleep(100);}throw new Error(message);};
const errors=[];
const track=page=>page.on('pageerror',error=>errors.push(error.message));
const screenshot=async(page,name)=>{await page.locator('#penny-deals').scrollIntoViewIfNeeded();await page.locator('#penny-deals').screenshot({path:`${output}/${name}.png`});};
try{
  const live=await browser.newContext({viewport:{width:1440,height:1100},colorScheme:'light'});
  await live.addInitScript(()=>localStorage.setItem('pd:theme','light'));
  const page=await live.newPage();track(page);
  const response=await page.goto(base,{waitUntil:'domcontentloaded'});
  assert.equal(response.status(),200,'The app must render successfully');
  await page.locator('#penny-title').waitFor();
  await until(()=>page.locator('.penny-loading').count().then(count=>count===0),'Live penny feed never settled');
  const api=await live.request.get(`${base}/api/penny`);
  assert.equal(api.status(),200);const actual=await api.json();
  assert.equal(actual.entries.length,0,'Live empty-state check requires an empty real feed');
  assert.match(await page.locator('.penny-empty').innerText(),/No current 1¢/);
  await screenshot(page,'live-empty-desktop');
  await live.close();

  const context=await browser.newContext({viewport:{width:1440,height:1100},colorScheme:'light'});
  await context.addInitScript(()=>{
    localStorage.setItem('pd:theme','light');
    window.__pennyNotifications=[];
    class TestNotification{
      static permission='granted';static requestPermission(){return Promise.resolve('granted');}
      constructor(title,options){this.title=title;this.options=options;window.__pennyNotifications.push({title,...options});}
      close(){this.onclose?.();}
    }
    window.Notification=TestNotification;
  });
  const iso=offset=>new Date(Date.now()+offset).toISOString();
  const entry=(id,overrides={})=>({id:`test:${id}`,kind:'advertised',retailerId:'homedepot',retailerName:'The Home Depot',title:`TEST FIXTURE — ${id}`,priceCents:1,currency:'USD',observedAt:iso(-1000),discoveredAt:iso(-1000),expiresAt:iso(600000),availability:'unknown',condition:'new',priceTerms:[],url:'https://www.homedepot.com/',source:'homedepot',productId:id,...overrides});
  let rows=[entry('baseline')],mode='success',slowMs=0,active=0,maxActive=0;
  const requests=[];
  await context.route(url=>url.pathname==='/api/penny',async route=>{
    const request=route.request(),url=new URL(request.url());
    requests.push({at:Date.now(),zip:url.searchParams.get('zip'),etag:request.headers()['if-none-match'],mode});
    active++;maxActive=Math.max(maxActive,active);
    const delay=slowMs;slowMs=0;
    if(delay)await sleep(delay);
    const currentMode=mode;
    try{
      if(currentMode==='retry')await route.fulfill({status:429,headers:{'Retry-After':'4'},body:''});
      else if(currentMode==='unchanged')await route.fulfill({status:304,headers:{ETag:'"test-penny"'},body:''});
      else await route.fulfill({status:200,contentType:'application/json',headers:{ETag:'"test-penny"'},body:JSON.stringify({entries:rows.map(row=>url.searchParams.has('zip')?{...row,zip:url.searchParams.get('zip')}:row),sources:[{id:'homedepot',name:'The Home Depot',state:'live',count:rows.length,checkedAt:iso(0),message:'Synthetic browser test source only.'}],asOf:iso(0),nextPollMs:2000,hasMore:false,localStatus:'available',sourceZip:url.searchParams.get('zip')})});
    }finally{active--;}
  });
  const first=await context.newPage();track(first);
  await first.goto(`${base}/?pennyStore=homedepot#penny-deals`,{waitUntil:'domcontentloaded'});
  await first.locator('[data-penny-id="test:baseline"]').waitFor();
  const notifications=async()=>{let total=0;for(const page of context.pages())total+=await page.evaluate(()=>window.__pennyNotifications.length);return total;};
  assert.equal(await notifications(),0,'Initial entries must not notify');
  await first.getByRole('button',{name:'Enable penny alerts',exact:true}).click();
  assert.equal(await first.locator('.penny-alert-button').getAttribute('aria-pressed'),'true');
  assert.equal(await notifications(),0,'Enabling alerts must treat existing entries as the baseline');
  // Request duration exceeds the poll interval; focus/online events cannot overlap it.
  slowMs=2400;const start=requests.length;
  await until(()=>requests.length>start,'Second poll did not run');
  for(let i=0;i<3;i++)await first.evaluate(()=>{window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));});
  await sleep(2500);assert.equal(maxActive,1,'Polling requests must never overlap');
  assert.ok(requests[1].at-requests[0].at>=1900,'Feed must respect its 2s cadence');
  assert.equal(requests[1].etag,'"test-penny"');
  mode='unchanged';const before304=requests.length;
  await until(()=>requests.length>before304,'ETag poll missing');await sleep(150);
  assert.equal(await first.locator('[data-penny-id="test:baseline"]').count(),1,'304 must preserve cached entries');
  mode='retry';await until(()=>requests.some(request=>request.mode==='retry'),'429 check missing');
  await until(()=>first.locator('.penny-error').count().then(Boolean),'429 status missing');
  const retry=requests.at(-1);mode='success';
  await first.evaluate(()=>{window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));});
  await sleep(2600);assert.equal(requests.at(-1),retry,'Resume events must honor Retry-After');
  await until(()=>requests.at(-1)!==retry,'Retry did not resume');
  assert.ok(requests.at(-1).at-retry.at>=3900);
  await context.setOffline(true);
  await until(()=>first.locator('.penny-monitor').innerText().then(text=>text==='Offline'),'Offline state was not announced');
  const offlineCount=requests.length;
  await sleep(2200);assert.equal(requests.length,offlineCount,'Offline polling must not issue requests');
  assert.equal(await first.locator('[data-penny-id="test:baseline"]').count(),1,'Offline state must retain unexpired observations');
  await context.setOffline(false);
  await until(()=>requests.length>offlineCount,'Reconnect did not resume polling');
  // Two tabs share the browser lock and seen history. One fresh arrival alerts once.
  const second=await context.newPage();track(second);
  await second.goto(`${base}/?pennyStore=homedepot#penny-deals`,{waitUntil:'domcontentloaded'});
  await second.locator('[data-penny-id="test:baseline"]').waitFor();
  assert.equal(await notifications(),0,'Opening another tab must not alert for its baseline');
  rows=[...rows,entry('fresh'),entry('stale',{observedAt:iso(-700000),discoveredAt:iso(-700000)}),entry('expired',{expiresAt:iso(-1)})];
  await until(async()=>await notifications()===1,'Fresh arrival did not produce exactly one cross-tab notification');
  await sleep(2500);
  assert.equal(await notifications(),1,'Repeated responses must not duplicate notifications');
  for(const page of [first,second]){
    assert.equal(await page.locator('[data-penny-id="test:expired"]').count(),0);
    assert.equal(await page.locator('[data-penny-id="test:stale"]').count(),1,'Stale observation can display without notifying');
  }
  await first.getByRole('button',{name:'Local reports',exact:true}).click();
  assert.equal(await first.locator('.penny-card').count(),0);
  await first.getByRole('button',{name:'All evidence',exact:true}).click();
  assert.equal(await first.locator('.penny-card').count(),3);
  assert.equal(await first.locator('html').getAttribute('data-theme'),'light');
  await screenshot(first,'synthetic-desktop-light');
  await first.getByRole('button',{name:'Switch to dark mode'}).click();
  await screenshot(first,'synthetic-desktop-dark');
  await first.getByRole('button',{name:'Switch to light mode'}).click();
  await first.setViewportSize({width:375,height:900});
  assert.ok(await first.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'375px page overflows horizontally');
  await screenshot(first,'synthetic-mobile-light');
  await first.locator('.penny-location input').fill('abc');
  await first.getByRole('button',{name:'Apply penny ZIP filter'}).click();
  assert.equal(await first.locator('.penny-location input').getAttribute('aria-invalid'),'true');
  await first.locator('.penny-location input').fill('28546');
  await first.getByRole('button',{name:'Apply penny ZIP filter'}).click();
  await until(()=>requests.some(request=>request.zip==='28546'),'ZIP scope missing from request');
  await until(()=>first.locator('.penny-card').count().then(count=>count===3),'Scoped feed failed to render');
  assert.match(await first.locator('.penny-alert-scope').innerText(),/28546/);
  assert.equal(await notifications(),1,'Changing ZIP must establish a new baseline');
  await first.locator('.penny-store-tabs').getByRole('button',{name:/Walmart/}).click();
  assert.match(await first.locator('.penny-store-header h3').innerText(),/Walmart/);
  const extra=await first.locator('.penny-store-picker option').nth(1).evaluate(option=>({id:option.value,name:option.textContent}));
  await first.locator('.penny-store-picker select').selectOption(extra.id);
  assert.ok((await first.locator('.penny-store-header h3').innerText()).includes(extra.name));
  await first.evaluate(()=>{history.pushState(null,'','?pennyStore=homedepot#penny-deals');dispatchEvent(new PopStateEvent('popstate'));});
  assert.match(await first.locator('.penny-store-header h3').innerText(),/Home Depot/);
  rows=rows.map(row=>row.id==='test:fresh'?{...row,expiresAt:iso(1800)}:row);
  await until(()=>first.locator('[data-penny-id="test:fresh"]').count().then(count=>count===0),'Expired entry did not disappear');
  assert.equal(await notifications(),1);
  await context.close();
  assert.deepEqual(errors,[],'Browser must have no uncaught runtime errors');
  console.log(JSON.stringify({result:'passed',liveEntries:actual.entries.length,notifications:1,checks:['live empty state','2s cadence','no overlap','ETag 304','Retry-After','offline/reconnect','baseline','cross-tab dedupe','stale suppression','expiry','evidence filters','375px layout','light/dark themes','ZIP validation and scope','deep link navigation'],screenshots:output},null,2));
}finally{await browser.close();}
