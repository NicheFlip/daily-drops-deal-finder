// Offline tests: scanner deals auto-post to Telegram (GB-21). Run: node --test cloudflare/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const src=readFileSync(new URL('./daily-drops-publisher-worker.js',import.meta.url),'utf8')
 +'\nexport const __t={runAutoPost,selectAutoDeals,getAutoSettings,saveAutoSettings,autoSentMatch,recordPosted,listPosted,autoPostFallback,cleanAutoSettings,postedPage};';
const file=join(mkdtempSync(join(tmpdir(),'ddw-auto-')),'worker.mjs');writeFileSync(file,src);
const mod=await import(file);const worker=mod.default,T=mod.__t;

function d1(){const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE deals (asin TEXT PRIMARY KEY,title TEXT,price REAL,affiliate_url TEXT,image_url TEXT,source TEXT,status TEXT,verified_at TEXT,updated_at TEXT)");
 const stmt=(sql,args=[])=>({bind:(...a)=>stmt(sql,a),run:async()=>{const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}}},first:async()=>db.prepare(sql).get(...args)??null,all:async()=>({results:db.prepare(sql).all(...args)})});
 return {prepare:sql=>stmt(sql),raw:db};}
const TG={TELEGRAM_BOT_TOKEN:'123:ABC',TELEGRAM_CHAT_ID:'-1001891462903'};
const env=(extra={})=>({DB:d1(),PUBLISH_SECRET:'s3cret',AUTO_POST_SECRET:'auto-secret-xyz',...extra});
function fakeFetch(log,{fail=new Set(),rate=false,feed=null}={}){return async(url,opt={})=>{url=String(url);log.push({url,body:opt.body?JSON.parse(opt.body):null});
 if(url.startsWith('https://api.telegram.org/')){const method=url.split('/').pop();
  if(rate)return new Response(JSON.stringify({ok:false,description:'Too Many Requests: retry after 5'}),{status:429});
  const b=JSON.parse(opt.body);const bad=[...fail].some(x=>String(b.caption||b.text||'').includes(x));
  return new Response(JSON.stringify(bad?{ok:false,description:'Bad Request'}:{ok:true,result:{message_id:log.length}}),{status:bad?400:200})}
 if(url.startsWith('https://nicheflip.github.io/')&&feed)return new Response(JSON.stringify(feed),{status:200});
 return new Response('{}',{status:404})}}
const tgCalls=log=>log.filter(x=>x.url.startsWith('https://api.telegram.org/'));

const NOW=Date.parse('2026-12-08T14:00:00Z');
const iso=min=>new Date(NOW-min*60000).toISOString();
const deal=(asin,pct,over={})=>({asin,title:'Product '+asin+' with a long enough name',retailer:'Amazon',url:'https://www.amazon.com/dp/'+asin,imageUrl:'https://m.media-amazon.com/images/I/'+asin+'._SL160_.jpg',price:20,referencePrice:Math.round(20/(1-pct/100)),discountPercent:pct,checkedAt:iso(10),possibleGlitch:false,isPrime:true,freeShipping:true,soldByAmazon:true,shippingStatus:'amazon',dealScore:pct-40,...over});
const run=(e,deals,o={})=>T.runAutoPost(e,{deals,scanUpdated:'scan-1',delayMs:0,now:NOW,...o});

test('defaults: ON, cap 5, no minimum; settings are clamped and saved',async()=>{
 const e=env(TG);const s=await T.getAutoSettings(e);
 assert.equal(s.enabled,true);assert.equal(s.cap,5);assert.equal(s.minDiscount,0);
 const n=await T.saveAutoSettings(e,{enabled:false,cap:99,minDiscount:55});
 assert.deepEqual([n.enabled,n.cap,n.minDiscount],[false,10,55]);
 const again=await T.getAutoSettings(e);assert.deepEqual([again.enabled,again.cap,again.minDiscount],[false,10,55]);
 assert.equal((await T.saveAutoSettings(e,{cap:0})).cap,1);
});

test('selection: only fresh verified Amazon/Walmart scanner deals, biggest discount first',()=>{
 const settings={enabled:true,cap:5,minDiscount:0};
 const deals=[deal('B0AAAAAAA1',45),deal('B0AAAAAAA2',80),deal('B0AAAAAAA3',60,{possibleGlitch:true}),deal('B0AAAAAAA4',70,{checkedAt:iso(400)}),
  deal('B0AAAAAAA5',65,{freeShipping:false,isPrime:false,soldByAmazon:false,shippingStatus:'third_party'}),deal('B0AAAAAAA6',50,{conditionLabel:'Used'}),
  deal('B0AAAAAAA7',55,{retailer:'Target'}),deal('B0AAAAAAA8',62)];
 const {eligible,skipped}=T.selectAutoDeals(deals,settings,NOW);
 assert.deepEqual(eligible.map(d=>d.asin),['B0AAAAAAA2','B0AAAAAAA8','B0AAAAAAA1']);
 assert.equal(skipped.possible_glitch,1);assert.equal(skipped.stale_check,1);assert.equal(skipped.no_prime_or_free_shipping,1);assert.equal(skipped.used_or_open_box,1);assert.equal(skipped.not_amazon_or_walmart,1);
 assert.equal(eligible[0].url,'https://www.amazon.com/dp/B0AAAAAAA2?tag=dealstoday0b3-20');
 assert.match(eligible[0].imageUrl,/_SL500_/);
 assert.equal(T.selectAutoDeals(deals,{minDiscount:60},NOW).eligible.length,2);
});

test('dry run renders captions and writes nothing; live run posts cap deals once, spaced and tagged',async()=>{
 const log=[];globalThis.fetch=fakeFetch(log);const e=env(TG);
 const deals=[1,2,3,4,5,6,7].map(i=>deal('B0BBBBBB0'+i,40+i*5));
 const dry=await run(e,deals,{dryRun:true});
 assert.equal(dry.status,'dry_run');assert.equal(dry.wouldPost.length,5);assert.equal(dry.wouldPost[0].asin,'B0BBBBBB07');
 assert.ok(dry.wouldPost[0].caption.includes('tag=dealstoday0b3-20'));assert.ok(dry.wouldPost[0].caption.includes('#ad'));
 assert.equal(tgCalls(log).length,0);
 assert.equal((await e.DB.prepare('SELECT COUNT(*) AS n FROM telegram_auto_posts').first()).n,0);
 const live=await run(e,deals);
 assert.equal(live.status,'done');assert.equal(live.posted.length,5);assert.deepEqual(live.posted.map(p=>p.asin),['B0BBBBBB07','B0BBBBBB06','B0BBBBBB05','B0BBBBBB04','B0BBBBBB03']);
 const calls=tgCalls(log);assert.equal(calls.length,5);assert.ok(calls.every(c=>c.url.endsWith('/sendPhoto')&&c.body.chat_id==='-1001891462903'&&c.body.photo.includes('_SL500_')));
 // same scan again, and the next scan: each product posts once ever
 assert.equal((await run(e,deals)).status,'already_processed');
 const next=await run(e,deals,{scanUpdated:'scan-2'});
 assert.deepEqual(next.posted.map(p=>p.asin),['B0BBBBBB02','B0BBBBBB01']);
 assert.equal((await run(e,deals,{scanUpdated:'scan-3'})).posted.length,0);
 assert.equal(tgCalls(log).length,7);
 const settings=await T.getAutoSettings(e);assert.equal(settings.lastRun.posted,0);assert.equal(settings.lastScan,'scan-3');
});

test('off switch, missing Telegram secrets, and community leads never post',async()=>{
 const log=[];globalThis.fetch=fakeFetch(log);
 const e=env(TG);await T.saveAutoSettings(e,{enabled:false});
 assert.equal((await run(e,[deal('B0CCCCCC01',60)])).status,'off');
 const e2=env();assert.equal((await run(e2,[deal('B0CCCCCC01',60)])).status,'not_configured');
 const e3=env(TG);const lead=deal('B0CCCCCC02',70,{retailer:'Slickdeals',source:'Slickdeals Frontpage'});
 const r=await run(e3,[lead]);assert.equal(r.posted.length,0);assert.equal(r.skipped.not_amazon_or_walmart,1);
 assert.equal(tgCalls(log).length,0);
});

test('dedupe: skips deals already posted manually (shop) or sent to Telegram, by ASIN, Walmart id, URL, title+price',async()=>{
 const log=[];globalThis.fetch=fakeFetch(log);const e=env(TG);
 await T.recordPosted(e,{asin:'B0DDDDDD01',title:'Manual Posted Thing Alpha',price:20,imageUrl:'https://m.media-amazon.com/i.jpg'},{sendTelegram:false});
 await T.recordPosted(e,{link:'https://www.walmart.com/ip/Some-Item/123456789',title:'Walmart Manual Item Beta',price:25},{sendTelegram:false});
 const deals=[deal('B0DDDDDD01',70),deal('B0DDDDDD02',69,{title:'Manual Posted Thing Alpha Shifted',price:21}),deal('B0DDDDDD03',68),
  deal('B0DDDDDD04',67,{retailer:'Walmart',url:'https://www.walmart.com/ip/Another-Name/123456789',asin:undefined,isPrime:false,freeShipping:false,soldByAmazon:false,shippingStatus:''}),
  deal('B0DDDDDD05',66,{title:'Same Title Same Price Gamma',price:30}),deal('B0DDDDDD06',65,{title:'Same Title Same Price Gamma',price:30,url:'https://www.amazon.com/dp/B0DDDDDD06'})];
 const r=await run(e,deals);
 const asins=r.posted.map(p=>p.asin).filter(Boolean);
 assert.deepEqual(asins,['B0DDDDDD02','B0DDDDDD03','B0DDDDDD05']);
 assert.equal(r.skipped.already_in_shop,2);assert.equal(r.skipped.duplicate_in_scan,1);
 // Title+price match against a Telegram auto-sent record
 const r2=await run(e,[deal('B0DDDDDD09',64,{title:'Same Title Same Price Gamma',price:30})],{scanUpdated:'scan-2'});
 assert.equal(r2.posted.length,0);assert.equal(r2.skipped.already_sent_to_telegram,1);
});

test('failed sends retry on a later scan up to 3 times; rate limit stops the run',async()=>{
 const log=[];globalThis.fetch=fakeFetch(log,{fail:new Set(['Brokenone'])});const e=env(TG);
 const bad=deal('B0EEEEEE01',90,{title:'Brokenone product title long'}),ok=deal('B0EEEEEE02',50);
 const r1=await run(e,[bad,ok]);assert.equal(r1.failed.length,1);assert.equal(r1.posted.length,1);
 const r2=await run(e,[bad,ok],{scanUpdated:'scan-2'});assert.equal(r2.failed.length,1);
 const r3=await run(e,[bad,ok],{scanUpdated:'scan-3'});assert.equal(r3.failed.length,1);
 const r4=await run(e,[bad,ok],{scanUpdated:'scan-4'});assert.equal(r4.failed.length+r4.posted.length,0);
 const log2=[];globalThis.fetch=fakeFetch(log2,{rate:true});const e2=env(TG);
 const rl=await run(e2,[deal('B0EEEEEE03',80),deal('B0EEEEEE04',70)]);
 assert.equal(rl.rateLimited,true);assert.equal(rl.failed.length,1);
 assert.equal(tgCalls(log2).length,2);  // photo + text fallback for the first deal, then stop
});

test('manual flow shows an auto-posted deal as already sent and never double-posts it',async()=>{
 const log=[];globalThis.fetch=fakeFetch(log);const e=env(TG);
 await run(e,[deal('B0FFFFFF01',77)]);assert.equal(tgCalls(log).length,1);
 const m=await T.recordPosted(e,{asin:'B0FFFFFF01',title:'Product B0FFFFFF01 with a long enough name',price:20,imageUrl:'https://m.media-amazon.com/i.jpg'});
 assert.equal(m.telegram.status,'already_sent');assert.equal(tgCalls(log).length,1);
 const rows=await T.listPosted(e);assert.equal(rows[0].telegramStatus,'sent');
});

test('HTTP: secret required to post; sessions may only preview; settings need sign-in; /api/posted lists auto-sent',async()=>{
 const log=[];globalThis.fetch=fakeFetch(log);const e=env(TG);
 const call=(path,init={})=>worker.fetch(new Request('https://w.example'+path,init),e,{waitUntil(){}});
 const body=JSON.stringify({updated:'scan-http',deals:[deal('B0GGGGGG01',75,{checkedAt:new Date().toISOString()})]});
 assert.equal((await call('/api/auto-post',{method:'POST',body})).status,403);
 assert.equal((await call('/api/auto-post',{method:'POST',body,headers:{authorization:'Bearer wrong'}})).status,403);
 const dry=await (await call('/api/auto-post',{method:'POST',body:JSON.stringify({dryRun:true,updated:'x',deals:JSON.parse(body).deals}),headers:{authorization:'Bearer auto-secret-xyz'}})).json();
 assert.equal(dry.status,'dry_run');assert.equal(tgCalls(log).length,0);
 const res=await call('/api/auto-post',{method:'POST',body,headers:{authorization:'Bearer auto-secret-xyz'}});
 const j=await res.json();assert.equal(res.status,200);assert.equal(j.posted.length,1);assert.ok(!JSON.stringify(j).includes('123:ABC')&&!JSON.stringify(j).includes('auto-secret-xyz'));
 const feed=await (await call('/api/posted')).json();assert.equal(feed.telegramAuto[0].asin,'B0GGGGGG01');assert.equal(feed.deals.length,0);
 assert.equal((await call('/api/auto-post/settings')).status,403);
 const login=await call('/api/login',{method:'POST',headers:{origin:'https://w.example','content-type':'application/json'},body:JSON.stringify({secret:'s3cret'})});
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const get=await (await call('/api/auto-post/settings',{headers:{cookie}})).json();
 assert.deepEqual([get.enabled,get.cap,get.minDiscount,get.secretSet],[true,5,0,true]);
 const saved=await (await call('/api/auto-post/settings',{method:'POST',headers:{cookie,origin:'https://w.example','content-type':'application/json'},body:JSON.stringify({enabled:false,cap:3,minDiscount:50})})).json();
 assert.deepEqual([saved.enabled,saved.cap,saved.minDiscount],[false,3,50]);
 assert.equal((await call('/api/auto-post/settings',{method:'POST',headers:{cookie,'content-type':'application/json'},body:'{}'})).status,403);
 const prev=await call('/api/auto-post',{method:'POST',headers:{cookie,origin:'https://w.example','content-type':'application/json'},body:JSON.stringify({dryRun:false,updated:'q',deals:[deal('B0GGGGGG02',80,{checkedAt:new Date().toISOString()})]})});
 assert.equal((await prev.json()).dryRun,true);  // a signed-in session can never trigger a live post here
 assert.equal(tgCalls(log).length,1);
});

test('cron fallback only runs when no scanner call posted recently',async()=>{
 const live=deal('B0HHHHHH01',70,{checkedAt:new Date().toISOString()});
 const log=[];globalThis.fetch=fakeFetch(log,{feed:{updated:'scan-cron',deals:[live]}});const e=env(TG);
 assert.equal((await T.autoPostFallback(e)).status,'not_started');  // never before the scanner's own call has worked
 assert.equal(tgCalls(log).length,0);
 await T.runAutoPost(e,{deals:[],scanUpdated:'scan-0',delayMs:0});
 await e.DB.prepare("INSERT INTO auto_post_settings (key,value) VALUES ('lastRun',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({at:new Date(Date.now()-90*60000).toISOString()})).run();
 const first=await T.autoPostFallback(e);assert.equal(first.status,'done');assert.equal(first.posted.length,1);
 assert.equal((await T.autoPostFallback(e)).status,'recent_run');
 const e2=env();assert.equal((await T.autoPostFallback(e2)).status,'skipped');
 const e3=env(TG);await T.saveAutoSettings(e3,{enabled:false});assert.equal((await T.autoPostFallback(e3)).status,'off');
});

test('/posted page has the on/off switch, per-scan cap, minimum discount and preview; script parses',()=>{
 for(const id of ['autoOn','autoCap','autoMin','autoSave','autoPreview'])assert.ok(T.postedPage.includes('id="'+id+'"'),id);
 const script=T.postedPage.split('<script>')[1].split('</script>')[0];
 new Function(script);
});
