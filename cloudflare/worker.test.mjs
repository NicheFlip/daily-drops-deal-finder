// Offline tests for the publisher Worker: posted deals, Telegram dedupe, captions, optional Facebook sync.
// Run: node --test cloudflare/worker.test.mjs   (needs Node 22.13+ for node:sqlite)
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const src=readFileSync(new URL('./daily-drops-publisher-worker.js',import.meta.url),'utf8')
 +'\nexport const __t={buildTelegramCaption,recordPosted,listPosted,syncFacebook,postLinks,postCoupon,postTitle,amazonLink,amazonAffiliateUrl,walmartAffiliateUrl,affiliateUrl,WALMART_IMPACT,asinFromUrl,dealIdentity,dealHashtags,postedPage,cleanPosted,findExistingPosted,walmartIdFromUrl,identityUrl,titlePriceKey,dispatchGithubWorkflow,dispatchAmazonScan,dispatchCommunityScan,shouldDispatchCommunityScan};';
const file=join(mkdtempSync(join(tmpdir(),'ddw-')),'worker.mjs');writeFileSync(file,src);
const mod=await import(file);const worker=mod.default,T=mod.__t;

function d1(){const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE deals (asin TEXT PRIMARY KEY,title TEXT,price REAL,affiliate_url TEXT,image_url TEXT,source TEXT,status TEXT,verified_at TEXT,updated_at TEXT)");
 const stmt=(sql,args=[])=>({bind:(...a)=>stmt(sql,a),run:async()=>{const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}}},first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({results:db.prepare(sql).all(...args)})});
 return {prepare:sql=>stmt(sql),raw:db};}
function fakeFetch(log,{tgOk=true,photoOk=true}={}){return async(url,opt={})=>{url=String(url);log.push({url,body:opt.body?JSON.parse(opt.body):null});
 if(url.startsWith('https://api.telegram.org/')){const method=url.split('/').pop();const ok=tgOk&&(method!=='sendPhoto'||photoOk);return new Response(JSON.stringify(ok?{ok:true,result:{message_id:log.length}}:{ok:false,description:'Bad Request: wrong photo'}),{status:ok?200:400})}
 if(url.includes('nicheflip.github.io'))return new Response(JSON.stringify({deals:[{asin:'B0SCAN0001',title:'Scanner Air Fryer',price:39.99,imageUrl:'https://m.media-amazon.com/images/I/x.jpg',soldByAmazon:true}]}),{status:200});
 if(url.startsWith('https://amzn.to/'))return new Response('',{status:301,headers:{location:'https://www.amazon.com/dp/B0SHORT001?tag=dealstoday0b3-20'}});
 return new Response('{}',{status:404})}}
const env=(extra={})=>({DB:d1(),PUBLISH_SECRET:'s3cret',...extra});
const TG={TELEGRAM_BOT_TOKEN:'123:ABC',TELEGRAM_CHAT_ID:'@dailydrops'};

test('telegram caption: discount + code, clip coupon, minimal fields, long-title fallback',()=>{
 const deal={asin:'B0ABCDEF12',title:'Ninja Air Fryer 4qt, Black',price:19.99,referencePrice:44.99,discountPercent:55,couponCode:'SAVE20'};
 const c=T.buildTelegramCaption(deal);
 assert.ok(c.includes('🔥 <b>55% OFF — PRICE DROP</b>'));
 assert.ok(c.includes('<b>$19.99</b> <s>$44.99</s>'));
 assert.ok(c.includes('Ninja Air Fryer 4qt, Black'));
 assert.ok(c.includes('✂️ Code: <code>SAVE20</code>'));
 assert.ok(c.includes('👉 <a href="https://www.amazon.com/dp/B0ABCDEF12?tag=dealstoday0b3-20">Shop Deal on Amazon</a>'));
 assert.ok(c.includes('As an Amazon Associate, I earn from qualifying purchases.'));
 assert.ok(!c.includes('#AmazonDeals')&&!c.includes('DailyDropsWithHeather')&&!c.includes('Use code SAVE20'));

 const fromCaption=T.buildTelegramCaption({asin:'B0ABCDEF12',title:'Cozy throw blanket',price:19.99,caption:'🔥 $19.99 (was $44.99 list price, 56% off)\n#DailyDropsWithHeather #AmazonFinds'});
 assert.ok(fromCaption.includes('🔥 <b>56% OFF — PRICE DROP</b>'));
 assert.ok(fromCaption.includes('<b>$19.99</b> <s>$44.99</s>'));
 assert.ok(!fromCaption.includes('DailyDropsWithHeather')&&!fromCaption.includes('#AmazonFinds'));
 const pctOnly=T.buildTelegramCaption({asin:'B0ABCDEF12',title:'Cozy throw blanket',price:12,caption:'40% off today'});
 assert.ok(pctOnly.includes('🔥 <b>40% OFF</b>'));
 assert.ok(!pctOnly.includes('PRICE DROP'));

 const clip=T.buildTelegramCaption({store:'Walmart',url:'https://www.walmart.com/ip/x/123456',title:'Kids Bike',price:99,note:'Clip the 20% coupon on the page'});
 assert.ok(clip.includes('🚨 <b>LOW PRICE</b>'));
 assert.ok(clip.includes('<b>$99.00</b>'));
 assert.ok(clip.includes('✂️ Clip coupon on page'));
 assert.ok(clip.includes('Shop Deal on Walmart'));
 assert.ok(clip.includes('earn a commission')&&!clip.includes('Amazon Associate')&&!clip.includes('#WalmartDeals'));

 const min=T.buildTelegramCaption({asin:'B0ABCDEF12'});
 assert.ok(min.includes('🔥 <b>DEAL ALERT</b>'));
 assert.ok(min.includes('Shop Deal on Amazon')&&min.includes('tag=dealstoday0b3-20'));
 assert.ok(min.includes('As an Amazon Associate, I earn from qualifying purchases.'));
 assert.ok(min.length<=1024);

 const escaped=T.buildTelegramCaption({asin:'B0ABCDEF12',title:'Lamp <b> & "quotes"',price:5});
 assert.ok(escaped.includes('🚨 <b>LOW PRICE</b>'));
 assert.ok(escaped.includes('Lamp &lt;b&gt; &amp; &quot;quotes&quot;'));
 assert.ok(!escaped.includes('Lamp <b>'));

 const long=T.buildTelegramCaption({asin:'B0ABCDEF12',title:'Very long product description '.repeat(80),price:9.99,couponCode:'SAVE20',referencePrice:29.99});
 assert.ok(long.length<=1024);
 assert.ok(long.includes('tag=dealstoday0b3-20'));
 assert.ok(long.includes('<code>SAVE20</code>'));
 assert.ok(long.includes('As an Amazon Associate, I earn from qualifying purchases.'));
 assert.ok(long.includes('…'));
 assert.ok(!long.includes('Very long product description '.repeat(80)));
});
test('affiliate links always carry the tag',()=>{
 assert.equal(T.amazonLink('B0ABCDEF12','https://www.amazon.com/dp/B0ABCDEF12?tag=someoneelse-20'),'https://www.amazon.com/dp/B0ABCDEF12?tag=dealstoday0b3-20');
 assert.equal(T.amazonLink('B0ABCDEF12','javascript:alert(1)'),'https://www.amazon.com/dp/B0ABCDEF12?tag=dealstoday0b3-20');
 assert.equal(T.amazonLink('B0ABCDEF12','https://link.amazon/abc'),'https://link.amazon/abc');
});
test('amazonAffiliateUrl tags searches and replaces other tags; Walmart wraps only when IDs are set',()=>{
 const toys=T.amazonAffiliateUrl('https://www.amazon.com/s?k=toys');
 assert.match(toys,/tag=dealstoday0b3-20/);
 const replaced=T.amazonAffiliateUrl('https://www.amazon.com/s?k=toys&tag=someoneelse-20');
 assert.match(replaced,/tag=dealstoday0b3-20/);
 assert.doesNotMatch(replaced,/someoneelse-20/);
 assert.equal((T.amazonAffiliateUrl('https://www.amazon.com/s?k=x&tag=dealstoday0b3-20').match(/[?&]tag=/g)||[]).length,1);
 assert.match(T.amazonAffiliateUrl('https://www.amazon.com/deals'),/tag=dealstoday0b3-20/);
 assert.equal(T.amazonAffiliateUrl('https://link.amazon/abc'),'https://link.amazon/abc');
 assert.equal(T.amazonAffiliateUrl('','B0ABCDEF12'),'https://www.amazon.com/dp/B0ABCDEF12?tag=dealstoday0b3-20');
 const search=T.dealIdentity('https://www.amazon.com/s?k=kitchen');
 assert.equal(search.store,'Amazon');assert.match(search.url,/tag=dealstoday0b3-20/);
 const plain='https://www.walmart.com/search?q=clearance';
 assert.equal(T.walmartAffiliateUrl(plain),plain);
 const already='https://goto.walmart.com/c/1/2/3?u='+encodeURIComponent('https://www.walmart.com/ip/55555');
 assert.equal(T.walmartAffiliateUrl(already),already);
 const prev={...T.WALMART_IMPACT};
 T.WALMART_IMPACT.accountId='111';T.WALMART_IMPACT.adId='222';T.WALMART_IMPACT.campaignId='333';
 try{
  const wrapped=T.walmartAffiliateUrl(plain);
  assert.equal(wrapped,'https://goto.walmart.com/c/111/222/333?u='+encodeURIComponent(plain));
  assert.equal(T.walmartAffiliateUrl(already),already);
  assert.equal(T.affiliateUrl('https://www.target.com/p/x'),'https://www.target.com/p/x');
 }finally{Object.assign(T.WALMART_IMPACT,prev)}
});

test('identity: one id per product across stores, links pass through',()=>{
 assert.deepEqual(T.dealIdentity('https://www.amazon.com/Some/dp/B0ABCDEF12/ref=x?th=1'),{id:'B0ABCDEF12',asin:'B0ABCDEF12',store:'Amazon',url:'https://www.amazon.com/dp/B0ABCDEF12?tag=dealstoday0b3-20'});
 const w1=T.dealIdentity('https://www.walmart.com/ip/Kids-Bike/1234567?athcpid=1'),w2=T.dealIdentity('https://goto.walmart.com/c/1/2/3?u='+encodeURIComponent('https://www.walmart.com/ip/Kids-Bike/1234567'));
 assert.equal(w1.id,'wm:1234567');assert.equal(w2.id,'wm:1234567');assert.equal(w2.store,'Walmart');assert.ok(w2.url.startsWith('https://goto.walmart.com/'));
 const t=T.dealIdentity('https://www.target.com/p/lamp/-/A-123?ref=fb');assert.equal(t.store,'Target');assert.equal(t.url,'https://www.target.com/p/lamp/-/A-123?ref=fb');
 assert.equal(T.dealIdentity('http://evil.example/x'),null);assert.equal(T.dealIdentity('https://127.0.0.1/x'),null);
});
test('hashtags: relevant, max 5, deterministic, never the old page tag',()=>{
 const a=T.dealHashtags({asin:'B0ABCDEF12',title:'Ninja Air Fryer 4qt',price:50,referencePrice:120,couponCode:'SAVE10'});
 assert.deepEqual(a,['#AmazonDeals','#KitchenDeals','#CouponCode','#Clearance','#DealFinds']);
 assert.deepEqual(T.dealHashtags({asin:'B0ABCDEF12',title:'Ninja Air Fryer 4qt',price:50,referencePrice:120,couponCode:'SAVE10'}),a);
 const w=T.dealHashtags({url:'https://www.walmart.com/ip/1234567',title:'LEGO Star Wars set',price:20,previousPrice:30});assert.deepEqual(w.slice(0,3),['#WalmartDeals','#ToyDeals','#PriceDrop']);
 for(const x of [a,w,T.dealHashtags({}),T.dealHashtags({title:'Warehouse mixer',conditionLabel:'Warehouse',asin:'B0ABCDEF12'})]){assert.ok(x.length<=5);assert.equal(new Set(x).size,x.length);assert.ok(!x.includes('#DailyDropsWithHeather'))}
});
test('posted deal: saved for the shop, sent to Telegram once',async()=>{
 const log=[];globalThis.fetch=fakeFetch(log);const e=env(TG);
 const deal={asin:'B0SCAN0001',title:'Air Fryer',price:39.99,imageUrl:'https://m.media-amazon.com/images/I/x.jpg',prime:true,caption:'🔥 $39.99 Air Fryer\n👉 https://www.amazon.com/dp/B0SCAN0001?tag=dealstoday0b3-20'};
 const a=await T.recordPosted(e,deal);assert.equal(a.telegram.status,'sent');
 const b=await T.recordPosted(e,deal);assert.equal(b.telegram.status,'already_sent');
 assert.equal(log.filter(x=>x.url.includes('api.telegram.org')).length,1);
 const sent=log.find(x=>x.url.endsWith('/sendPhoto'));assert.equal(sent.body.chat_id,'@dailydrops');assert.equal(sent.body.parse_mode,'HTML');
 const rows=await T.listPosted(e);assert.equal(rows.length,1);assert.equal(rows[0].prime,true);assert.equal(rows[0].id,'B0SCAN0001');assert.equal(rows[0].url,'https://www.amazon.com/dp/B0SCAN0001?tag=dealstoday0b3-20');
 assert.ok(!JSON.stringify(rows).includes('123:ABC'));
});
test('photo rejected -> falls back to a text message; no secrets -> shop only',async()=>{
 const log=[];globalThis.fetch=fakeFetch(log,{photoOk:false});
 const r=await T.recordPosted(env(TG),{asin:'B0USED0001',title:'Mixer',price:20,imageUrl:'https://m.media-amazon.com/i.jpg',conditionLabel:'Warehouse'});
 assert.equal(r.telegram.status,'sent');assert.ok(log.some(x=>x.url.endsWith('/sendMessage')));
 const log2=[];globalThis.fetch=fakeFetch(log2);const e=env();
 const s=await T.recordPosted(e,{asin:'B0NOTG0001',title:'Lamp',price:9});assert.equal(s.telegram.status,'not_configured');
 assert.equal(log2.filter(x=>x.url.includes('telegram')).length,0);assert.equal((await T.listPosted(e)).length,1);
});
test('HTTP API: public list with CORS, writes need sign-in',async()=>{
 globalThis.fetch=fakeFetch([]);const e=env();const ctx={waitUntil(){}};
 const denied=await worker.fetch(new Request('https://w.example/api/posted',{method:'POST',headers:{origin:'https://w.example','content-type':'application/json'},body:'{"asin":"B0ABCDEF12","title":"x"}'}),e,ctx);assert.equal(denied.status,403);
 const login=await worker.fetch(new Request('https://w.example/api/login',{method:'POST',headers:{origin:'https://w.example','content-type':'application/json'},body:JSON.stringify({secret:'s3cret'})}),e,ctx);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const ok=await worker.fetch(new Request('https://w.example/api/posted',{method:'POST',headers:{origin:'https://w.example',cookie,'content-type':'application/json'},body:JSON.stringify({asin:'B0ABCDEF12',title:'Desk Lamp',price:12.5})}),e,ctx);
 assert.equal(ok.status,200);assert.equal((await ok.json()).telegram.status,'not_configured');
 const list=await worker.fetch(new Request('https://w.example/api/posted'),e,ctx);assert.equal(list.headers.get('access-control-allow-origin'),'https://nicheflip.github.io');
 assert.equal((await list.json()).deals[0].asin,'B0ABCDEF12');
 const del=await worker.fetch(new Request('https://w.example/api/posted',{method:'DELETE',headers:{origin:'https://w.example',cookie,'content-type':'application/json'},body:'{"id":"B0ABCDEF12"}'}),e,ctx);assert.equal(del.status,200);
 const other=await worker.fetch(new Request('https://w.example/api/posted',{method:'POST',headers:{origin:'https://w.example',cookie,'content-type':'application/json'},body:JSON.stringify({link:'https://www.target.com/p/lamp/-/A-123',title:'Target lamp',price:15,couponCode:' save 5 '})}),e,ctx);
 assert.equal(other.status,200);const tl=(await T.listPosted(e))[0];assert.equal(tl.store,'Target');assert.equal(tl.url,'https://www.target.com/p/lamp/-/A-123');assert.equal(tl.couponCode,'SAVE5');
 await worker.fetch(new Request('https://w.example/api/posted',{method:'DELETE',headers:{origin:'https://w.example',cookie,'content-type':'application/json'},body:JSON.stringify({id:tl.id})}),e,ctx);
 assert.equal((await T.listPosted(e)).length,0);
 const page=await worker.fetch(new Request('https://w.example/posted'),e,ctx);assert.equal(page.status,200);
});
test('Facebook sync: off without secrets; first run fills shop silently; later posts go to Telegram once',async()=>{
 const log=[];globalThis.fetch=fakeFetch(log);
 assert.equal((await T.syncFacebook(env(TG))).status,'not_configured');
 const e=env({...TG,FB_PAGE_ID:'1',FB_PAGE_TOKEN:'tok'});const now=new Date().toISOString();
 await T.recordPosted(e,{asin:'B0SCAN0001',title:'Air Fryer',price:39.99},{sendTelegram:false});   // already added from the dashboard
 const first=await T.syncFacebook(e,{fetchPosts:async()=>[{id:'p1',created_time:now,message:'Deal! https://www.amazon.com/dp/B0SCAN0001?tag=dealstoday0b3-20'},{id:'p0',created_time:now,message:'🔥 $12.99 Cozy throw blanket\nUse code COZY15\nhttps://www.target.com/p/throw/-/A-999',full_picture:'https://scontent.xx.fbcdn.net/p.jpg'}]});
 assert.equal(first.added,1);assert.equal(first.sent,0);
 const tgt=(await T.listPosted(e)).find(r=>r.store==='Target');assert.equal(tgt.couponCode,'COZY15');assert.equal(tgt.price,12.99);assert.equal(tgt.title,'Cozy throw blanket');assert.equal(tgt.imageUrl,'https://scontent.xx.fbcdn.net/p.jpg');
 const second=await T.syncFacebook(e,{fetchPosts:async()=>[{id:'p1',created_time:now,message:'same'},{id:'p2',created_time:now,message:'🔥 $5.49 Cute mug set for coffee lovers\nhttps://amzn.to/xyz'}]});
 assert.equal(second.added,1);assert.equal(second.sent,1);
 const again=await T.syncFacebook(e,{fetchPosts:async()=>[{id:'p2',created_time:now,message:'x https://amzn.to/xyz'}]});assert.equal(again.added,0);
 const rows=await T.listPosted(e);const mug=rows.find(r=>r.asin==='B0SHORT001');assert.equal(mug.price,5.49);assert.equal(mug.url,'https://amzn.to/xyz');assert.equal(mug.source,'facebook');
 assert.deepEqual(T.postLinks('see https://www.amazon.com/dp/B0ABCDEF12. and https://facebook.com/x https://example.com'),['https://www.amazon.com/dp/B0ABCDEF12','https://example.com']);
 assert.equal(T.postCoupon('Use promo code: SPRING25 at checkout'),'SPRING25');assert.equal(T.postCoupon('no code here'),'');
});

test('posted page: compact add-a-deal form auto-clears after a successful save',()=>{
 const page=T.postedPage;
 assert.ok(page.includes('function clearForm()'));
 assert.ok(page.includes("for(const id of ['link','title','price','coupon','imageUrl','note','caption','wasPrice'])el(id).value=''"));
 assert.ok(page.includes("el('condition').value=''"));
 assert.ok(page.includes("el('prime').checked=false"));
 assert.ok(page.includes('Clear form'));
 assert.ok(page.includes('More options (optional)'));
 assert.ok(page.includes('Ready for your next deal — form cleared!'));
 assert.ok(page.includes('Paste Amazon or Walmart link'));
 const save=page.slice(page.indexOf("el('save').onclick"),page.indexOf("el('items').onclick"));
 const failAt=save.indexOf("if(!r.ok)");
 const clearAt=save.indexOf('clearForm()');
 assert.ok(failAt>0&&clearAt>failAt);
 assert.ok(save.slice(failAt,clearAt).includes('return'));
 assert.ok(save.includes('wasPrice:Number(el(\'wasPrice\').value)||null'));
 assert.ok(save.indexOf('Add the product link')<clearAt);
});

test('cleanPosted keeps a was-price for the Telegram template',()=>{
 const d=T.cleanPosted({link:'https://www.amazon.com/dp/B0ABCDEF12',title:'Ninja Air Fryer',price:19.99,wasPrice:44.99,couponCode:'SAVE20'});
 assert.equal(d.wasPrice,44.99);
 assert.equal(d.price,19.99);
 assert.equal(d.couponCode,'SAVE20');
 const c=T.buildTelegramCaption(d);
 assert.ok(c.includes('<s>$44.99</s>'));
 assert.ok(c.includes('56% OFF — PRICE DROP'));
 const plain=T.cleanPosted({link:'https://www.amazon.com/dp/B0ABCDEF12',title:'Mug',price:5});
 assert.equal(plain.wasPrice,null);
});

test('same product is not posted twice by ASIN, Walmart ID, URL, or title+price', async () => {
  const log=[];globalThis.fetch=fakeFetch(log);const e=env(TG);

  const first=await T.recordPosted(e,{asin:'B0DEDUP001',title:'Ninja Air Fryer 4 Quart Black',price:19.99});
  assert.equal(first.telegram.status,'sent');
  assert.equal(first.alreadyPosted,false);

  const sameAsinDiffUrl=await T.recordPosted(e,{link:'https://www.amazon.com/Ninja-Air/dp/B0DEDUP001/ref=sr_1?th=1',title:'Ninja Air Fryer 4 Quart Black',price:19.99});
  assert.equal(sameAsinDiffUrl.id,'B0DEDUP001');
  assert.equal(sameAsinDiffUrl.alreadyPosted,true);
  assert.equal(sameAsinDiffUrl.telegram.status,'already_sent');

  const wm1=await T.recordPosted(e,{link:'https://www.walmart.com/ip/Kids-Bike/7654321?athcpid=1',title:'Huffy 20-Inch Kids Bike Blue',price:99});
  assert.equal(wm1.alreadyPosted,false);
  assert.equal(wm1.telegram.status,'sent');
  const wm2=await T.recordPosted(e,{link:'https://www.walmart.com/ip/7654321',title:'Huffy 20-Inch Kids Bike Blue',price:99});
  assert.equal(wm2.id,wm1.id);
  assert.equal(wm2.alreadyPosted,true);
  assert.equal(wm2.telegram.status,'already_sent');

  const titled=await T.recordPosted(e,{link:'https://slickdeals.net/f/cozy-throw-blanket-1',title:'Cozy Knit Throw Blanket Queen Gray',price:14.5});
  assert.equal(titled.alreadyPosted,false);
  const titledAgain=await T.recordPosted(e,{link:'https://hip2save.com/2026/cozy-knit-throw-blanket/',title:'Cozy Knit Throw Blanket Queen Gray',price:14.50});
  assert.equal(titledAgain.id,titled.id);
  assert.equal(titledAgain.alreadyPosted,true);
  assert.equal(titledAgain.telegram.status,'already_sent');

  const listed=await T.listPosted(e,20);
  const ids=listed.map(x=>x.id);
  assert.equal(new Set(ids).size,ids.length);
  assert.equal(ids.filter(id=>id==='B0DEDUP001').length,1);
  const tgSends=log.filter(x=>/sendMessage|sendPhoto/.test(String(x.url)));
  assert.equal(tgSends.length,3);
  assert.ok(String(T.postedPage).includes('already in the follower shop'));
});

function githubFetch(log, {busy={}}={}){
 return async(url,opt={})=>{
  url=String(url);
  log.push({url,method:opt.method||'GET',body:opt.body?JSON.parse(opt.body):null});
  if(url.includes('/actions/workflows/')&&url.includes('/runs?')){
   const name=(url.match(/workflows\/([^/]+)\/runs/)||[])[1];
   const status=(url.match(/status=([^&]+)/)||[])[1];
   const count=(busy[name]||[]).includes(status)?1:0;
   return new Response(JSON.stringify({total_count:count}),{status:200});
  }
  if(url.includes('/dispatches')&&(opt.method||'GET')==='POST')return new Response(null,{status:204});
  return new Response('{}',{status:404});
 };
}

test('community leads dispatch only on the :11 hourly tick; Amazon still runs at :11 and :41', async()=>{
 assert.equal(T.shouldDispatchCommunityScan({scheduledTime:Date.UTC(2026,11,1,14,11,0)}),true);
 assert.equal(T.shouldDispatchCommunityScan({scheduledTime:Date.UTC(2026,11,1,14,41,0)}),false);
 assert.equal(T.shouldDispatchCommunityScan({scheduledTime:'2026-12-01T08:11:00.000Z'}),true);
 assert.equal(T.shouldDispatchCommunityScan({scheduledTime:'2026-12-01T08:41:00.000Z'}),false);
 assert.equal(T.shouldDispatchCommunityScan({}),false);
 assert.equal(T.shouldDispatchCommunityScan(null),false);

 const log=[];const waits=[];globalThis.fetch=githubFetch(log);
 const ctx={waitUntil(p){waits.push(p)}};
 const e=env({GH_DISPATCH_TOKEN:'tok'});

 await worker.scheduled({scheduledTime:Date.UTC(2026,11,1,14,11,7)},e,ctx);
 await Promise.all(waits);
 const posts11=log.filter(x=>x.method==='POST'&&x.url.includes('/dispatches'));
 assert.equal(posts11.filter(x=>x.url.includes('/workflows/amazon-scan.yml/')).length,1);
 assert.equal(posts11.filter(x=>x.url.includes('/workflows/scan.yml/')).length,1);
 assert.deepEqual(posts11[0].body,{ref:'main'});

 log.length=0;waits.length=0;
 await worker.scheduled({scheduledTime:Date.UTC(2026,11,1,14,41,7)},e,ctx);
 await Promise.all(waits);
 const posts41=log.filter(x=>x.method==='POST'&&x.url.includes('/dispatches'));
 assert.equal(posts41.filter(x=>x.url.includes('/workflows/amazon-scan.yml/')).length,1);
 assert.equal(posts41.filter(x=>x.url.includes('/workflows/scan.yml/')).length,0);
});

test('community and Amazon dispatches skip independently when a matching run is already queued', async()=>{
 const log=[];globalThis.fetch=githubFetch(log,{busy:{'scan.yml':['in_progress']}});
 await T.dispatchAmazonScan(env({GH_DISPATCH_TOKEN:'tok'}));
 await T.dispatchCommunityScan(env({GH_DISPATCH_TOKEN:'tok'}));
 const posts=log.filter(x=>x.method==='POST'&&x.url.includes('/dispatches'));
 assert.equal(posts.filter(x=>x.url.includes('/workflows/amazon-scan.yml/')).length,1);
 assert.equal(posts.filter(x=>x.url.includes('/workflows/scan.yml/')).length,0);

 log.length=0;
 globalThis.fetch=githubFetch(log,{busy:{'amazon-scan.yml':['queued']}});
 await T.dispatchAmazonScan(env({GH_DISPATCH_TOKEN:'tok'}));
 await T.dispatchCommunityScan(env({GH_DISPATCH_TOKEN:'tok'}));
 const posts2=log.filter(x=>x.method==='POST'&&x.url.includes('/dispatches'));
 assert.equal(posts2.filter(x=>x.url.includes('/workflows/amazon-scan.yml/')).length,0);
 assert.equal(posts2.filter(x=>x.url.includes('/workflows/scan.yml/')).length,1);
});

test('scan timers stay idle when GH_DISPATCH_TOKEN is missing', async()=>{
 const log=[];globalThis.fetch=githubFetch(log);
 await T.dispatchAmazonScan(env());
 await T.dispatchCommunityScan(env());
 assert.equal(log.length,0);
});
