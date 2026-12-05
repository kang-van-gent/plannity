'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { cacheKey, createMiddleware } = require('../src/middlewares/public-blog-cache');
const { createWakeBus } = require('../src/services/media/wake-bus');

function ctx(url = '/api/blog-posts?pagination%5Bpage%5D=1', headers = {}) {
  return { method:'GET', path:'/api/blog-posts', originalUrl:url, request:{headers}, response:{headers:{}}, status:200, body:null };
}
test('cache admits only anonymous, bounded, allowed public blog queries', () => {
  assert.ok(cacheKey(ctx()));
  assert.notEqual(cacheKey(ctx('/api/blog-posts?pagination%5Bpage%5D=1')), cacheKey(ctx('/api/blog-posts?pagination%5Bpage%5D=2')));
  assert.equal(cacheKey(ctx('/api/blog-posts?status=draft')), null);
  assert.equal(cacheKey(ctx('/api/blog-posts', {authorization:'Bearer private'})), null);
  assert.equal(cacheKey(ctx('/api/blog-posts', {cookie:'session=private'})), null);
  assert.equal(cacheKey(ctx('/api/blog-posts', {'cache-control':'no-cache'})), null);
  assert.equal(cacheKey({...ctx(),path:'/api/credit-wallets'}), null);
});
test('cache miss saves public data and hit avoids the origin', async () => {
  const stored = new Map(); const client = {isReady:true, get: async k=>stored.get(k), setEx: async (k,t,v)=>{ assert.equal(t,30);stored.set(k,v); }};
  const middleware=createMiddleware(client); const a=ctx(); let calls=0;
  await middleware(a,async()=>{calls++; a.body={data:[{title:'published'}]};});
  const b=ctx(); await middleware(b,async()=>{calls++;});
  assert.equal(calls,1); assert.deepEqual(b.body,{data:[{title:'published'}]});
});
test('cache never stores cookie-bearing or no-store response and fails open', async () => {
  let writes=0; const client={isReady:true,get:async()=>{throw Error('down')},setEx:async()=>{writes++}};
  for (const headers of [{'set-cookie':['s=secret']},{'cache-control':'private, no-store'}]) {
    const a=ctx(); a.response.headers=headers; await createMiddleware(client)(a,async()=>{a.body={ok:true}}); assert.deepEqual(a.body,{ok:true});
  }
  assert.equal(writes,0);
  let ran=false; await createMiddleware({isReady:false})(ctx(),async()=>{ran=true}); assert.ok(ran);
});
test('wake bus emits non-sensitive hints and consumer wakes', async () => {
  let consume, published; const ch=new EventEmitter();
  Object.assign(ch,{assertExchange:async()=>{},assertQueue:async()=>({queue:'private'}),bindQueue:async()=>{},consume:async (_q,fn)=>{consume=fn},publish:(...args)=>{published=args}});
  const conn=new EventEmitter(); conn.createChannel=async()=>ch; conn.close=async()=>{};
  const bus=createWakeBus({url:'amqp://private',connect:async()=>conn}); let wake=0;
  bus.startConsumer(()=>wake++); await bus.ensure(); bus.notify(); consume({content:Buffer.from('wake')});
  assert.equal(wake,1); assert.equal(published[0],'plannity.media.wake'); assert.equal(published[2].toString(),'wake');
  await bus.close();
});
test('wake bus broker outage does not throw or stop fallback', async () => {
  const bus=createWakeBus({url:'amqp://private',connect:async()=>{throw Error('broker down')}});
  assert.equal(await bus.ensure(),null); assert.doesNotThrow(()=>bus.notify()); await bus.close();
});

test('a stalled Redis request is bounded and falls through', async () => {
  let ran=false; const client={isReady:true,get:()=>new Promise(()=>{}),setEx:async()=>{}};
  await createMiddleware(client,30,20)(ctx(),async()=>{ran=true}); assert.ok(ran);
});
test('consumer can subscribe after producer connected', async () => {
  let consumed=false; const ch=new EventEmitter();
  Object.assign(ch,{assertExchange:async()=>{},assertQueue:async()=>({queue:'private'}),bindQueue:async()=>{},consume:async()=>{consumed=true},publish:()=>{}});
  const conn=new EventEmitter(); conn.createChannel=async()=>ch; conn.close=async()=>{};
  const bus=createWakeBus({url:'amqp://private',connect:async()=>conn}); await bus.ensure(); bus.startConsumer(()=>{}); await bus.ensure();
  assert.equal(consumed,true); await bus.close();
});
