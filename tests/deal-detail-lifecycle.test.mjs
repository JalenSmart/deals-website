import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,reactHarness,fakeClock,deferred,response} from './v25-ux-harness.mjs';
const A='amazon:A',B='walmart:B';
const history={status:'ready',points:[{priceCents:1000}]};
const body=(id=A)=>({deal:{id,title:id,price:10},history});
function harness(initial=A){
  let id=initial;const requests=[],react=reactHarness(),clock=fakeClock(),document={hidden:false};
  const module=compile('app/use-deal-detail.ts',{'react':react.react},{...clock.globals,document,fetch:(url,options)=>{const request={url,options,...deferred()};requests.push(request);return request.promise;}});
  const render=()=>react.render(()=>module.useDealDetail(id));render();
  return{requests,clock,document,react,render,get view(){return react.view;},setId(next){id=next;return render();},settle:()=>react.settle(),tick:ms=>clock.advance(ms,()=>react.settle()),reply:async(index,status=200,value=body(),etag='')=>{requests[index].resolve(response(status,value,etag));await react.settle();},retry(){react.view.retry();return render();},unmount:()=>react.unmount()};
}
test('A hung fetch has a 12-second deadline and explicit retry can recover',async()=>{
  const h=harness();assert.equal(h.view.loading,true);await h.tick(11999);assert.equal(h.view.loading,true);await h.tick(1);
  assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.view.loading,false);assert.match(h.view.error,/too long/);assert.equal(h.view.deal,null);
  h.retry();assert.equal(h.requests.length,2);assert.equal(h.view.loading,true);await h.reply(1);assert.equal(h.view.deal.id,A);assert.equal(h.view.error,'');h.unmount();
});
test('The body shares the fetch deadline; late JSON cannot publish a timed-out result',async()=>{
  const h=harness(),json=deferred();await h.tick(8000);h.requests[0].resolve({...response(),json:()=>json.promise});await h.settle();await h.tick(3999);assert.equal(h.view.loading,true);await h.tick(1);
  assert.match(h.view.error,/too long/);assert.equal(h.view.loading,false);json.resolve(body());await h.settle();assert.equal(h.view.deal,null);assert.match(h.view.error,/too long/);h.unmount();
});
test('A temporary initial HTTP failure is distinct from confirmed 404 absence',async()=>{
  const failure=harness();await failure.reply(0,503);assert.equal(failure.view.deal,null);assert.match(failure.view.error,/could not be checked/);assert.equal(failure.view.loading,false);failure.unmount();
  const missing=harness();await missing.reply(0,404);assert.equal(missing.view.deal,null);assert.equal(missing.view.error,'');assert.equal(missing.view.loading,false);missing.unmount();
});
test('An unsuccessful poll preserves the matching offer and history, then valid 304 clears its error',async()=>{
  const h=harness();await h.reply(0,200,body(),'"version-A"');await h.tick(15000);assert.equal(h.requests[1].options.headers['If-None-Match'],'"version-A"');await h.reply(1,503);
  assert.equal(h.view.deal.id,A);assert.equal(h.view.history,history);assert.match(h.view.error,/could not be checked/);
  await h.tick(15000);await h.reply(2,304);assert.equal(h.view.deal.id,A);assert.equal(h.view.history,history);assert.equal(h.view.error,'');h.unmount();
});
test('A hung refresh retains the last matching body and polling recovers after timeout',async()=>{
  const h=harness();await h.reply(0,200,body());await h.tick(15000);await h.tick(12000);assert.equal(h.view.deal.id,A);assert.match(h.view.error,/too long/);await h.tick(3000);assert.equal(h.requests.length,3);await h.reply(2,200,{deal:{id:A,price:8},history});assert.equal(h.view.deal.price,8);assert.equal(h.view.error,'');h.unmount();
});
test('A later 404 clears prior data, history, and ETag',async()=>{
  const h=harness();await h.reply(0,200,body(),'"version-A"');await h.tick(15000);await h.reply(1,404);assert.equal(h.view.deal,null);assert.equal(h.view.history,null);assert.equal(h.view.error,'');await h.tick(15000);assert.equal(h.requests[2].options.headers['If-None-Match'],undefined);h.unmount();
});
test('Unsolicited 304 and mismatched full-body identity are check failures',async()=>{
  const noCache=harness();await noCache.reply(0,304);assert.equal(noCache.view.deal,null);assert.match(noCache.view.error,/could not be checked/);noCache.unmount();
  const mismatch=harness();await mismatch.reply(0,200,body(B),'"wrong"');assert.equal(mismatch.view.deal,null);assert.match(mismatch.view.error,/could not be checked/);await mismatch.tick(15000);assert.equal(mismatch.requests[1].options.headers['If-None-Match'],undefined);mismatch.unmount();
});
test('Replacing the selected ID aborts its fetch and a late response cannot overwrite the new ID',async()=>{
  const h=harness();h.setId(B);assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.view.id,B);await h.reply(1,200,body(B));await h.reply(0,200,body(A));assert.equal(h.view.deal.id,B);assert.equal(h.view.error,'');h.unmount();
});
test('Replacing an ID while JSON is pending rejects the late old body',async()=>{
  const h=harness(),json=deferred();h.requests[0].resolve({...response(),json:()=>json.promise});await h.settle();h.setId(B);await h.reply(1,200,body(B));json.resolve(body(A));await h.settle();assert.equal(h.view.deal.id,B);assert.equal(h.view.history,history);h.unmount();
});
test('Closing a pending detail clears its state and ignores late work',async()=>{
  const h=harness();h.setId(null);assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.view.id,null);assert.equal(h.view.loading,false);await h.reply(0);assert.equal(h.view.deal,null);assert.equal(h.view.error,'');await h.tick(30000);assert.equal(h.requests.length,1);h.unmount();
});
test('Unmount aborts both body and fetch work and suppresses every later state mutation',async()=>{
  for(const pendingBody of[false,true]){const h=harness(),json=deferred();if(pendingBody){h.requests[0].resolve({...response(),json:()=>json.promise});await h.settle();}h.unmount();assert.equal(h.requests[0].options.signal.aborted,true);if(pendingBody)json.resolve(body());else h.requests[0].resolve(response(200,body()));await h.settle();assert.equal(h.react.writesAfterUnmount,0);assert.equal(h.clock.timers.size,0);}
});
test('Manual retry clears the cached body and validator; an earlier pending refresh cannot win',async()=>{
  const h=harness();await h.reply(0,200,body(),'"version-A"');await h.tick(15000);h.retry();assert.equal(h.requests[1].options.signal.aborted,true);assert.equal(h.view.deal,null);assert.equal(h.view.history,null);assert.equal(h.view.loading,true);assert.equal(h.requests[2].options.headers['If-None-Match'],undefined);
  await h.reply(2,200,{deal:{id:A,price:7}});await h.reply(1,200,{deal:{id:A,price:99}});assert.equal(h.view.deal.price,7);h.unmount();
});
test('Hidden polling makes no request, visible polling resumes, and a pending body is not duplicated',async()=>{
  const h=harness();await h.reply(0);h.document.hidden=true;await h.tick(45000);assert.equal(h.requests.length,1);h.document.hidden=false;await h.tick(15000);assert.equal(h.requests.length,2);await h.tick(11999);assert.equal(h.requests.length,2);h.unmount();
});
test('Malformed JSON is a temporary failure and a retry remains usable',async()=>{
  const h=harness();h.requests[0].resolve({...response(),json:()=>Promise.reject(new SyntaxError('bad JSON'))});await h.settle();assert.equal(h.view.deal,null);assert.match(h.view.error,/could not be checked/);h.retry();await h.reply(1);assert.equal(h.view.deal.id,A);h.unmount();
});
