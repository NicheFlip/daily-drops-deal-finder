// Daily Drops Publisher — Cloudflare Worker. D1 binding: DB; secret: PUBLISH_SECRET.
// Admin UI and write API are same-origin; public API is read-only.
const SHOP_ORIGIN='https://nicheflip.github.io';
const AFFILIATE_TAG='dealstoday0b3-20';
const WALMART_IMPACT={accountId:'',adId:'',campaignId:''};

function rootHost(host){return String(host||'').toLowerCase().replace(/^www\./,'')}
function isAmazonShortHost(host){const h=rootHost(host);return h==='amzn.to'||h==='amzn.com'||h==='a.co'||h==='link.amazon'}
function isWalmartShortHost(host){const h=rootHost(host);return h==='walmrt.us'||h==='wmt.co'||h==='goto.walmart.com'||h.endsWith('.goto.walmart.com')}
function isAmazonHost(host){const h=rootHost(host);return isAmazonShortHost(h)||h==='amazon.com'||h.endsWith('.amazon.com')}
function isWalmartHost(host){const h=rootHost(host);return isWalmartShortHost(h)||h==='walmart.com'||h.endsWith('.walmart.com')}
function normalizeRetailerLink(value){let raw=String(value||'').trim().replace(/^[<\[]+|[>\]]+$/g,'').replace(/[),.;]+$/,'');if(!raw)return '';if(!/^https?:\/\//i.test(raw)&&/^((?:www\.)?(?:amazon\.com|amzn\.to|amzn\.com|a\.co|link\.amazon|walmart\.com|walmrt\.us|wmt\.co|goto\.walmart\.com))\b/i.test(raw))raw='https://'+raw;try{const u=new URL(raw);if(u.protocol!=='http:'&&u.protocol!=='https:')return '';u.protocol='https:';return u.href}catch{return ''}}
function amazonAffiliateUrl(value,asinHint){
 const asin=/^[A-Z0-9]{10}$/i.test(String(asinHint||''))?String(asinHint).toUpperCase():'';
 const raw=normalizeRetailerLink(value)||String(value||'').trim();
 try{
  const u=new URL(raw);
  const host=u.hostname.toLowerCase();
  if(isAmazonShortHost(host))return u.href;
  if(u.protocol!=='http:'&&u.protocol!=='https:')throw new Error('skip');
  if(isAmazonHost(host)){
   u.protocol='https:';
   u.searchParams.delete('tag');
   u.searchParams.set('tag',AFFILIATE_TAG);
   return u.toString();
  }
 }catch{}
 if(asin)return 'https://www.amazon.com/dp/'+encodeURIComponent(asin)+'?tag='+AFFILIATE_TAG;
 return raw;
}

function walmartAffiliateUrl(value){
 const raw=normalizeRetailerLink(value)||String(value||'').trim();
 try{
  const u=new URL(raw);
  if(u.protocol!=='http:'&&u.protocol!=='https:')return raw;
  const host=u.hostname.toLowerCase();
  if(isWalmartShortHost(host))return u.href;
  if(!isWalmartHost(host))return raw;
  u.protocol='https:';
  const {accountId,adId,campaignId}=WALMART_IMPACT;
  if(!accountId||!adId||!campaignId)return u.href;
  return 'https://goto.walmart.com/c/'+encodeURIComponent(accountId)+'/'+encodeURIComponent(adId)+'/'+encodeURIComponent(campaignId)+'?u='+encodeURIComponent(u.href);
 }catch{}
 return raw;
}

function affiliateUrl(value,asinHint){
 const raw=normalizeRetailerLink(value)||String(value||'').trim();
 let host='';
 try{host=new URL(raw).hostname.toLowerCase()}catch{}
 if(!raw&&asinHint)return amazonAffiliateUrl('',asinHint);
 if(isAmazonHost(host))return amazonAffiliateUrl(raw,asinHint);
 if(isWalmartHost(host))return walmartAffiliateUrl(raw);
 if(asinHint)return amazonAffiliateUrl(raw,asinHint);
 return raw;
}
const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{...headers,...extra}});
const encoder=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join('');
async function signature(secret,payload){const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(payload)))}
function equal(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
async function authorized(request,env){const cookie=request.headers.get('cookie')||'';const token=cookie.split(';').map(x=>x.trim()).find(x=>x.startsWith('dd_session='))?.slice(11);if(!token)return false;const parts=token.split('.');if(parts.length!==2||!/^[0-9]{10,13}$/.test(parts[0])||Number(parts[0])<Date.now()||Number(parts[0])>Date.now()+9*3600000)return false;return equal(parts[1],await signature(env.PUBLISH_SECRET,parts[0]))}
const PRODUCT_FEEDS=['https://nicheflip.github.io/daily-drops-deal-finder/data/amazon-deals.json','https://nicheflip.github.io/daily-drops-deal-finder/data/amazon-all-products.json'];
function communityImage(value){try{const u=new URL(String(value||''));if(u.protocol!=='https:'||u.username||u.password||u.href.length>1800||u.port)return '';const host=u.hostname.toLowerCase();if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal')||/^(?:[0-9.]+|\[.*\])$/.test(host))return '';return u.href}catch{return ''}}
function officialImage(value){try{const u=new URL(String(value||''));return u.protocol==='https:'&&['m.media-amazon.com','images-na.ssl-images-amazon.com'].includes(u.hostname)?u.href:''}catch{return ''}}
async function findProductImage(asin,env){
 const existing=await env.DB.prepare('SELECT image_url FROM deals WHERE asin=?').bind(asin).first();
 const saved=officialImage(existing?.image_url);if(saved)return saved;
 for(const feed of PRODUCT_FEEDS){
  try{
   const response=await fetch(feed,{signal:AbortSignal.timeout(3500),headers:{'accept':'application/json'}});
   if(!response.ok)continue;
   const body=await response.json();
   const products=[...(Array.isArray(body.deals)?body.deals:[]),...(Array.isArray(body.products)?body.products:[])];
   const found=products.find(d=>d.asin===asin&&officialImage(d.imageUrl||d.image));
   if(found)return officialImage(found.imageUrl||found.image);
  }catch(e){console.warn('Product image lookup skipped',feed,e?.message)}
 }
 return '';
}
function originOK(request){return request.headers.get('origin')===new URL(request.url).origin}
const cors={'access-control-allow-origin':SHOP_ORIGIN,'vary':'Origin','access-control-allow-methods':'GET'};
const adminPage=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Daily Drops Publisher</title><style>body{font:16px system-ui;background:#faf8f5;color:#24201d;max-width:600px;margin:auto;padding:24px}h1{font-size:25px}section{background:white;border:1px solid #ddd7cf;border-radius:15px;padding:18px;margin:15px 0}label{display:block;margin:12px 0}input,select,button{box-sizing:border-box;font:inherit;padding:12px;border-radius:9px;width:100%;border:1px solid #b8afa5}button{background:#5b2333;color:white;border:0;font-weight:700;margin:7px 0}button.secondary{background:#f0e9e6;color:#33252b}.muted{color:#625c57;font-size:14px}#editor{display:none}</style><h1>Daily Drops Publisher</h1><p class="muted">Private owner publishing. Your secret stays on this Cloudflare address, never in the public GitHub site.</p><section id="login"><h2>Sign in</h2><label>Publishing secret<input id="secret" type="password" autocomplete="off"></label><button id="signin">Unlock publishing</button></section><section id="editor"><h2>Review deal</h2><label>Verified Amazon link or ASIN<input id="asin" placeholder="Paste Amazon /dp/ link or ASIN" autocomplete="off"></label><label>Product title<input id="title" maxlength="220"></label><label>Verified price ($)<input id="price" type="number" min=".01" step=".01"></label><label>Community lead photo URL (optional)<input id="imageUrl" type="url" placeholder="https://..."></label><div id="photoPreview" style="display:none"><img id="photo" alt="Community lead photo preview" style="width:140px;height:140px;object-fit:contain;background:#fff;border-radius:8px"><label><input id="confirmImage" type="checkbox" style="width:auto"> I verified this photo shows the exact Amazon product</label></div><p class="muted">Official Amazon scanner photos are preferred. If unavailable, you can confirm the original community lead photo matches the exact product.</p><label>Decision<select id="status"><option value="published">Publish to shop</option><option value="saved">Save for later</option><option value="pass">Pass / remove from shop</option></select></label><button id="save">Save decision</button><button class="secondary" id="logout">Sign out</button></section><p id="message" role="status"></p><script>
const el=id=>document.getElementById(id),params=new URLSearchParams(location.search);
for(const id of ['asin','title','price','imageUrl'])if(params.has(id))el(id).value=params.get(id).slice(0,id==='imageUrl'?1800:220);
const message=t=>el('message').textContent=t;
function previewPhoto(){const v=el('imageUrl').value.trim();let ok=false;try{const u=new URL(v);ok=u.protocol==='https:'}catch{}el('photoPreview').style.display=ok?'block':'none';el('confirmImage').checked=false;if(ok)el('photo').src=v;else el('photo').removeAttribute('src')}
el('imageUrl').addEventListener('input',previewPhoto);previewPhoto();
function extractAsin(value){const raw=String(value||'').trim().toUpperCase();if(/^[A-Z0-9]{10}$/.test(raw))return raw;try{const u=new URL(value);const segments=u.pathname.split('/').filter(Boolean);if(u.hostname==='link.amazon'&&segments.length===1&&/^[A-Z0-9]{10}$/i.test(segments[0]))return segments[0].toUpperCase();if(!['amazon.com','www.amazon.com','smile.amazon.com'].includes(u.hostname))return '';let index=segments.indexOf('dp');if(index>=0)return /^[A-Z0-9]{10}$/i.test(segments[index+1]||'')?segments[index+1].toUpperCase():'';index=segments.indexOf('gp');if(index>=0&&segments[index+1]==='product'&&/^[A-Z0-9]{10}$/i.test(segments[index+2]||''))return segments[index+2].toUpperCase()}catch{}return ''}

async function refresh(){const r=await fetch('/api/session',{credentials:'same-origin'});const j=await r.json();el('login').style.display=j.authenticated?'none':'block';el('editor').style.display=j.authenticated?'block':'none'}
el('signin').onclick=async()=>{const secret=el('secret').value;el('secret').value='';const r=await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({secret})});message(r.ok?'Signed in. Review and publish.':'Sign-in failed.');await refresh()};
el('save').onclick=async()=>{const asin=extractAsin(el('asin').value),title=el('title').value.trim(),price=Number(el('price').value),status=el('status').value;if(!/^[A-Z0-9]{10}$/.test(asin)||!title||!(price>0)){message('Enter a valid ASIN, title, and verified price.');return}const r=await fetch('/api/deals',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({asin,title,price,status,imageUrl:el('imageUrl').value.trim(),imageConfirmed:el('confirmImage').checked})});const j=await r.json();message(r.ok?(j.imageFound?'Saved successfully with product photo.':'Saved. No exact Amazon product photo was found yet; this item will stay off the shop until one is available.'):(j.error||'Unable to save'))};
el('logout').onclick=async()=>{await fetch('/api/logout',{method:'POST'});await refresh();message('Signed out')};refresh();
<\/script></html>`;

// Community lead photo lookup: read only the og:image/twitter:image of allowed deal pages.
const OG_ALLOWED_HOSTS=['slickdeals.net','walmart.com','target.com','bestbuy.com','kohls.com','macys.com','homedepot.com','lowes.com','costco.com','ulta.com','sephora.com','oldnavy.gap.com','gap.com','nike.com','adidas.com','wayfair.com','samsclub.com','etsy.com','ebay.com','jcpenney.com','dickssportinggoods.com','academy.com','michaels.com','hobbylobby.com','bathandbodyworks.com','victoriassecret.com','amazon.com'];
function ogTitle(html){for(const tag of html.match(/<meta\b[^>]*>/gi)||[]){const key=(tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)||[])[1];if(!key||!['og:title','twitter:title'].includes(key.toLowerCase()))continue;const c=(tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)||[])[1];if(c)return ogDecode(c).replace(/\s+/g,' ').trim().slice(0,220)}const t=(html.match(/<title[^>]*>([^<]{4,300})<\/title>/i)||[])[1];return t?ogDecode(t).replace(/\s+/g,' ').trim().slice(0,220):''}
const ogHits=new Map();
function ogAllowed(value){try{const u=new URL(String(value||''));if(u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>1800)return null;const host=u.hostname.toLowerCase();return OG_ALLOWED_HOSTS.some(h=>host===h||host.endsWith('.'+h))?u:null}catch{return null}}
function ogLimited(request){const ip=request.headers.get('cf-connecting-ip')||'unknown',now=Date.now(),hit=ogHits.get(ip);if(!hit||now-hit.start>60000){if(ogHits.size>5000)ogHits.clear();ogHits.set(ip,{start:now,count:1});return false}hit.count++;return hit.count>60}
function ogDecode(v){return String(v).replace(/&amp;/g,'&').replace(/&#x2F;/gi,'/').replace(/&#47;/g,'/').replace(/&quot;/g,'"').replace(/&#39;/g,"'")}
function ogExtract(html,base){for(const tag of html.match(/<meta\b[^>]*>/gi)||[]){const key=(tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)||[])[1];if(!key||!['og:image','og:image:secure_url','twitter:image','twitter:image:src'].includes(key.toLowerCase()))continue;const content=(tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)||[])[1];if(!content)continue;try{const img=communityImage(new URL(ogDecode(content.trim()),base).href);if(img)return img}catch{}}return ''}
async function ogLookup(request,u,ctx){
 const ogCors={...cors,'cache-control':'public, max-age=86400'};
 const target=ogAllowed(u.searchParams.get('url'));
 if(!target)return json({imageUrl:null,error:'URL not allowed'},400,cors);
 target.hash='';['utm_source','utm_content','utm_medium','utm_campaign'].forEach(k=>target.searchParams.delete(k));
 const cacheKey=new Request('https://og-cache.invalid/?u='+encodeURIComponent(target.href));
 const cache=globalThis.caches?.default;
 if(cache){const hit=await cache.match(cacheKey).catch(()=>null);if(hit)return hit}
 if(ogLimited(request))return json({imageUrl:null,error:'Too many requests'},429,{...cors,'retry-after':'60'});
 let imageUrl='',title='';
 try{
  const r=await fetch(target.href,{redirect:'follow',signal:AbortSignal.timeout(5000),headers:{'accept':'text/html','user-agent':'Mozilla/5.0 (compatible; DailyDropsPublisher/1.0)'}});
  if(r.ok&&ogAllowed(r.url||target.href)&&String(r.headers.get('content-type')||'').includes('text/html')&&r.body){
   const reader=r.body.getReader(),decoder=new TextDecoder();let html='';
   while(html.length<400000){const {done,value}=await reader.read();if(done)break;html+=decoder.decode(value,{stream:true});if(/<\/head>/i.test(html))break}
   reader.cancel().catch(()=>{});
   imageUrl=ogExtract(html,r.url||target.href);title=ogTitle(html);
  }
 }catch{}
 const res=json({imageUrl:imageUrl||null,title:title||null},200,imageUrl?ogCors:{...cors,'cache-control':'public, max-age=3600'});
 if(cache&&ctx?.waitUntil)ctx.waitUntil(cache.put(cacheKey,res.clone()).catch(()=>{}));
 return res;
}
async function dispatchGithubWorkflow(env,workflow,label){
 const t=env.GH_DISPATCH_TOKEN;if(!t){console.log(label+' skipped: GH_DISPATCH_TOKEN not set');return}
 const api='https://api.github.com/repos/NicheFlip/daily-drops-deal-finder/actions',h={authorization:'Bearer '+t,accept:'application/vnd.github+json','user-agent':'daily-drops-scan-timer','x-github-api-version':'2022-11-28'};
 for(const st of ['in_progress','queued']){const r=await fetch(api+'/workflows/'+workflow+'/runs?per_page=1&status='+st,{headers:h,signal:AbortSignal.timeout(10000)});if(r.ok&&((await r.json()).total_count||0)>0){console.log(label+' skipped: a scan is already '+st);return}}
 const r=await fetch(api+'/workflows/'+workflow+'/dispatches',{method:'POST',headers:{...h,'content-type':'application/json'},body:JSON.stringify({ref:'main'}),signal:AbortSignal.timeout(10000)});
 console.log(r.status===204?label+' started '+workflow:label+' dispatch failed: HTTP '+r.status);
}
async function dispatchAmazonScan(env){return dispatchGithubWorkflow(env,'amazon-scan.yml','Scan timer')}
// Community leads: dispatch only on the :11 UTC tick so they refresh every hour
// without overlapping the :41 Amazon-only scan, and without adding a third cron.
async function dispatchCommunityScan(env){return dispatchGithubWorkflow(env,'scan.yml','Community leads timer')}
function shouldDispatchCommunityScan(event){
 const raw=event&&event.scheduledTime;
 const d=new Date(typeof raw==='number'?raw:String(raw||''));
 return Number.isFinite(d.getTime())&&d.getUTCMinutes()===11;
}
// ---- Posted deals: follower shop "Just posted on Facebook" + Telegram -------------------------
// Any store: Amazon links keep tag=dealstoday0b3-20, Walmart/Impact and other store links pass through.
// Saved in D1 table shop_posts (one row per product id = ASIN, Walmart item id, or store URL), listed at
// GET /api/posted, sent once to Telegram when TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID exist. Optional
// Facebook Page sync (cron) runs only when FB_PAGE_ID + FB_PAGE_TOKEN exist. Tokens are never returned or logged.
const AMAZON_DISCLOSURE='As an Amazon Associate, I earn from qualifying purchases.';
const TELEGRAM_CAPTION_LIMIT=1024,TELEGRAM_TEXT_LIMIT=4096;
const GRAPH_VERSION='v27.0';
const CONDITIONS=['Used','Open Box','Warehouse','Renewed'];
// Deal hashtags: deterministic, max 5, no duplicates. Same function in index.html, shop.html and the Worker (tested).
const HASHTAG_TOPICS=[[/\b(ps5|playstation|xbox|nintendo|switch 2|video ?games?|gaming)\b/,'#GamingDeals'],[/\b(lego|toys?|puzzles?|dolls?|plush|toysandgames|board games?)\b/,'#ToyDeals'],[/\b(kitchen|cookware|air fryer|blender|coffee|knife|knives|skillet|pans?|slow cooker|instant pot|homeandkitchen)\b/,'#KitchenDeals'],[/\b(headphones?|earbuds|laptop|tablet|ipad|tv|monitor|charger|camera|speaker|electronics|smart watch|doorbell|router)\b/,'#TechDeals'],[/\b(beauty|makeup|skincare|serum|lip|lipstick|mascara|fragrance|perfume|shampoo|hair)\b/,'#BeautyDeals'],[/\b(shirts?|shoes|sneakers?|jackets?|dress|pants|socks|hoodie|pajamas?|leggings|fashion|boots)\b/,'#FashionDeals'],[/\b(dogs?|cats?|pets?|petsupplies|litter)\b/,'#PetDeals'],[/\b(baby|diapers?|toddler|wipes)\b/,'#BabyDeals'],[/\b(tools?|drill|socket|craftsman|dewalt|milwaukee|toolsandhomeimprovement)\b/,'#ToolDeals'],[/\b(office|pens?|notebooks?|paper|officeproducts|school supplies)\b/,'#OfficeDeals'],[/\b(home|decor|bedding|towels?|sheets|vacuum|storage|trash bags?|blanket)\b/,'#HomeDeals']];
function dealStore(d){d=d||{};if(d.store)return String(d.store);const u=String(d.url||d.link||'');let host='';try{host=new URL(u).hostname.toLowerCase().replace(/^www\./,'')}catch{}
 if(/(^|\.)amazon\.com$|^amzn\.to$|^amzn\.com$|^a\.co$|^link\.amazon$/.test(host)||(!host&&/^[A-Z0-9]{10}$/.test(String(d.asin||''))))return 'Amazon';
 if(/(^|\.)walmart\.com$|^walmrt\.us$|^wmt\.co$/.test(host))return 'Walmart';if(!host)return '';const base=host.split('.').slice(-2,-1)[0]||host;return base.charAt(0).toUpperCase()+base.slice(1)}
function dealHashtags(d){d=d||{};const tags=[],add=t=>{if(t&&tags.length<5&&!tags.some(x=>x.toLowerCase()===t.toLowerCase()))tags.push(t)};
 const store=dealStore(d);add(store==='Amazon'?'#AmazonDeals':store==='Walmart'?'#WalmartDeals':store?'#'+store.replace(/[^A-Za-z0-9]/g,'')+'Deals':'#DealAlert');
 const text=(String(d.title||'')+' '+String(d.category||'')).toLowerCase();for(const [re,tag] of HASHTAG_TOPICS){if(re.test(text)){add(tag);break}}
 if(d.couponCode)add('#CouponCode');
 const p=Number(d.price),prev=Number(d.previousPrice),ref=Number(d.referencePrice);
 if(d.priceDrop===true||(prev>p&&p>0))add('#PriceDrop');
 if(d.conditionLabel)add(/open box/i.test(d.conditionLabel)?'#OpenBox':/warehouse|resale/i.test(d.conditionLabel)?'#AmazonResale':/renewed/i.test(d.conditionLabel)?'#Renewed':'#UsedDeals');
 if((Number(d.discountPercent)||(ref>p&&p>0?Math.round((1-p/ref)*100):0))>=50)add('#Clearance');
 add('#DealFinds');add('#SaveMoney');return tags}
function cleanCoupon(v){const c=String(v||'').trim().replace(/\s+/g,'').toUpperCase();return /^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(c)?c:''}

const postedReady=new WeakSet();
async function ensurePostedTables(env){
 if(postedReady.has(env.DB))return;
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS shop_posts (id TEXT PRIMARY KEY, asin TEXT, store TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL, price REAL, coupon TEXT, note TEXT, image_url TEXT, condition_label TEXT, prime INTEGER NOT NULL DEFAULT 0, caption TEXT, source TEXT NOT NULL, fb_post_id TEXT, posted_at TEXT NOT NULL, telegram_status TEXT, telegram_message_id TEXT, telegram_sent_at TEXT, updated_at TEXT NOT NULL)").run();
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS fb_seen_posts (post_id TEXT PRIMARY KEY, seen_at TEXT NOT NULL)").run();
 postedReady.add(env.DB);
}
function asinFromUrl(value){try{const u=new URL(String(value||''));if(!/(^|\.)amazon\.com$/.test(u.hostname))return '';const m=u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i);return m?m[1].toUpperCase():''}catch{return ''}}
function amazonLink(asin,value){
 const canonical='https://www.amazon.com/dp/'+asin+'?tag='+AFFILIATE_TAG;
 try{const u=new URL(String(value||''));if(u.protocol!=='https:'||u.username||u.password||u.port)return canonical;
  if(isAmazonShortHost(u.hostname)||isWalmartShortHost(u.hostname))return u.href.slice(0,300);
 }catch{}
 return canonical;
}
function safeHttps(value){try{const u=new URL(String(value||'').trim());if(u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>1500)return null;const h=u.hostname.toLowerCase();if(h==='localhost'||h.endsWith('.local')||h.endsWith('.internal')||/^(?:[0-9.]+|\[.*\])$/.test(h))return null;return u}catch{return null}}
// Product id + outgoing link for any store link (dedupe key across dashboard and Facebook sync).
function dealIdentity(rawLink,asinHint){
 const asin=/^[A-Z0-9]{10}$/.test(String(asinHint||'').toUpperCase())?String(asinHint).toUpperCase():asinFromUrl(rawLink);
 if(asin)return {id:asin,asin,store:'Amazon',url:amazonLink(asin,rawLink)};
 const u=safeHttps(rawLink);if(!u)return null;const host=u.hostname.toLowerCase().replace(/^www\./,'');
 let target=u;const inner=u.searchParams.get('u');if(inner&&safeHttps(inner))target=safeHttps(inner);  // Impact links carry the product URL in u=
 const th=target.hostname.toLowerCase().replace(/^www\./,'');
 if(/(^|\.)amazon\.com$/.test(u.hostname.toLowerCase()))return {id:'u:'+th+u.pathname.replace(/\/+$/,'').toLowerCase().slice(0,200),asin:null,store:'Amazon',url:amazonAffiliateUrl(u.href)};
 if(/walmart\.com$/.test(th)){const m=target.pathname.match(/\/ip\/(?:[^/]+\/)?(\d{5,})/);return {id:m?'wm:'+m[1]:'u:'+th+target.pathname.replace(/\/+$/,'').toLowerCase(),asin:null,store:'Walmart',url:walmartAffiliateUrl(u.href)}}
 const store=dealStore({url:target.href})||host;
 return {id:'u:'+th+target.pathname.replace(/\/+$/,'').toLowerCase().slice(0,200),asin:null,store,url:u.href};
}
function walmartIdFromUrl(value){try{const u=new URL(String(value||''));let target=u;const host=u.hostname.toLowerCase();const inner=u.searchParams.get('u');if((host==='goto.walmart.com'||host.endsWith('.goto.walmart.com'))&&inner){try{target=new URL(inner)}catch{}}const m=target.pathname.match(/\/ip\/(?:[^/]+\/)?(\d{5,})/);return m?m[1]:''}catch{return String(value||'').match(/^\d{5,}$/)?.[0]||''}}
function identityUrl(value){const asin=asinFromUrl(value);if(asin)return 'https://www.amazon.com/dp/'+asin;const wm=walmartIdFromUrl(value);if(wm)return 'https://www.walmart.com/ip/'+wm;const u=safeHttps(value);if(!u)return '';const host=u.hostname.toLowerCase().replace(/^www\./,'');const path=u.pathname||'';if(/(^|\.)amazon\.com$/.test(host)&&!/\/(?:dp|gp\/product|gp\/aw\/d)\//i.test(path))return '';if(/(^|\.)walmart\.com$/.test(host)&&!/\/ip\//i.test(path))return '';return 'https://'+host+(path.replace(/\/ref=.*$/,'').replace(/\/+$/,'')||'/').toLowerCase()}
function titlePriceKey(d){const title=String(d&&d.title||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();const n=Number(d&&d.price);if(title.length<12||!Number.isFinite(n)||n<=0)return '';return 'tp:'+title.slice(0,160)+':'+Math.round(n*100)}
async function findExistingPosted(env,d){
 if(!d)return null;
 const byId=await env.DB.prepare('SELECT * FROM shop_posts WHERE id=?').bind(d.id).first();
 if(byId)return byId;
 if(d.asin){const byAsin=await env.DB.prepare('SELECT * FROM shop_posts WHERE asin=? ORDER BY posted_at DESC LIMIT 1').bind(d.asin).first();if(byAsin)return byAsin}
 const wm=walmartIdFromUrl(d.url||'');
 if(wm){
  const byWm=await env.DB.prepare("SELECT * FROM shop_posts WHERE id=? OR (store='Walmart' AND url LIKE ?) ORDER BY posted_at DESC LIMIT 8").bind('wm:'+wm,'%/'+wm+'%').all();
  const hit=(byWm.results||[]).find(r=>r.id==='wm:'+wm||walmartIdFromUrl(r.url)===wm);
  if(hit)return hit;
 }
 const ident=identityUrl(d.url||'');
 const tp=titlePriceKey(d);
 if(!ident&&!tp)return null;
 const recent=await env.DB.prepare('SELECT * FROM shop_posts ORDER BY posted_at DESC LIMIT 400').all();
 for(const r of (recent.results||[])){
  if(ident&&identityUrl(r.url)===ident)return r;
  if(tp&&titlePriceKey({title:r.title,price:r.price})===tp)return r;
 }
 return null;
}
const htmlEscape=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const DISCLOSE=d=>dealStore(d)==='Amazon'?AMAZON_DISCLOSURE:'I may earn a commission from links in this post.';
function moneyText(n){n=Number(n);return Number.isFinite(n)&&n>0?'$'+(Math.round(n*100)/100).toFixed(2):''}
function dealPrice(d){const n=Number(d&&d.price);return Number.isFinite(n)&&n>0?n:null}
function dealWasPrice(d){
 const p=dealPrice(d);let best=null;
 for(const k of ['wasPrice','listPrice','originalPrice','referencePrice','previousPrice']){const n=Number(d&&d[k]);if(Number.isFinite(n)&&n>0&&(!p||n>p)&&(best===null||n>best))best=n}
 if(best)return best;
 const m=String((d&&(d.caption||d.note))||'').match(/(?:was|list price|down from|originally|reg(?:ular)?\.?)\s*:?\s*\$\s*(\d{1,5}(?:\.\d{2})?)/i);
 if(m){const n=Number(m[1]);if(n>0&&(!p||n>p))return n}
 return null;
}
function dealDiscountPct(d){
 for(const k of ['discountPercent','discountPct','pctOff','percentOff']){const n=Number(d&&d[k]);if(Number.isFinite(n)&&n>=1&&n<=99)return Math.round(n)}
 const p=dealPrice(d),was=dealWasPrice(d);
 if(p&&was&&was>p){const pct=Math.round((1-p/was)*100);if(pct>=1&&pct<=99)return pct}
 const m=String((d&&d.caption)||'').match(/(\d{1,2})\s*%\s*off/i);
 if(m){const n=Number(m[1]);if(n>=1&&n<=99)return n}
 return null;
}
function isPriceDrop(d){if(d&&d.priceDrop===true)return true;const p=dealPrice(d),prev=Number(d&&d.previousPrice);return !!(p&&prev>p)}
function telegramCoupon(d){
 const code=cleanCoupon(d&&(d.couponCode||d.coupon));if(code)return {kind:'code',code};
 if(/clip(?:\s+\w+){0,4}\s+coupon|\bcoupon on (?:the )?page\b/i.test(String((d&&(d.couponNote||d.note||d.caption))||'')))return {kind:'clip'};
 return null;
}
function shopLabel(d){const store=dealStore(d);return store==='Amazon'?'Shop Deal on Amazon':store==='Walmart'?'Shop Deal on Walmart':store?'Shop Deal on '+store:'Shop this Deal'}
function telegramLink(d){
 const tagged=affiliateUrl((d&&(d.url||d.link))||'',d&&d.asin);
 return /^https:\/\//.test(tagged)?tagged:(d&&d.asin?'https://www.amazon.com/dp/'+d.asin+'?tag='+AFFILIATE_TAG:'');
}
function trimTitle(title,max=160){
 const t=String(title||'').replace(/\s+/g,' ').trim();if(!t)return 'Deal';if(t.length<=max)return t;
 const cut=t.slice(0,max-1),br=cut.replace(/[\s,|;:\-–]+[^\s,|;:\-–]*$/,'');
 return (br.length>=40?br:cut).trimEnd()+'…';
}
// Shared clean caption format (identical copy of affiliate-links.js, checked by tests).
/*CAPTION-BUILDER-START*/
const CAPTION_TOPICS=[[/\b(ps5|playstation|xbox|nintendo|switch 2|video ?games?|gaming)\b/,'#GamingDeals'],[/\b(lego|toys?|puzzles?|dolls?|plush|toysandgames|board games?)\b/,'#ToyDeals'],[/\b(kitchen|cookware|air fryer|blender|coffee|knife|knives|skillet|pans?|slow cooker|instant pot|homeandkitchen)\b/,'#KitchenDeals'],[/\b(headphones?|earbuds|laptop|tablet|ipad|tv|monitor|charger|camera|speaker|electronics|smart watch|doorbell|router)\b/,'#TechDeals'],[/\b(beauty|makeup|skincare|serum|lip|lipstick|mascara|fragrance|perfume|shampoo|hair)\b/,'#BeautyDeals'],[/\b(shirts?|shoes|sneakers?|jackets?|dress|pants|socks|hoodie|hoodies|pajamas?|leggings|fashion|boots)\b/,'#FashionDeals'],[/\b(dogs?|cats?|pets?|petsupplies|litter)\b/,'#PetDeals'],[/\b(baby|diapers?|toddler|wipes)\b/,'#BabyDeals'],[/\b(tools?|drill|socket|craftsman|dewalt|milwaukee|toolsandhomeimprovement)\b/,'#ToolDeals'],[/\b(office|pens?|notebooks?|paper|officeproducts|school supplies)\b/,'#OfficeDeals'],[/\b(home|decor|bedding|towels?|sheets|vacuum|storage|trash bags?|blanket)\b/,'#HomeDeals']];
function captionCleanCode(v){const c=String(v||'').trim().replace(/\s+/g,'').toUpperCase();return /^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(c)?c:''}
function captionStoreName(d,link){
 d=d||{};const given=String(d.store||d.retailer||'').trim();
 if(/^(amazon|walmart)$/i.test(given))return given.charAt(0).toUpperCase()+given.slice(1).toLowerCase();
 for(const u of [link,d.url,d.productUrl,d.link]){let host='';try{host=new URL(String(u||'')).hostname.toLowerCase().replace(/^www\./,'')}catch{}
  if(/(^|\.)amazon\.com$|^amzn\.to$|^amzn\.com$|^a\.co$|^link\.amazon$/.test(host))return 'Amazon';
  if(/(^|\.)walmart\.com$|^walmrt\.us$|^wmt\.co$|(^|\.)goto\.walmart\.com$/.test(host))return 'Walmart'}
 if(/^[A-Z0-9]{10}$/.test(String(d.asin||'')))return 'Amazon';
 if(given&&!/verify|other/i.test(given))return given;
 return '';
}
// Deal price keeps cents ($13.99, $27.00). Reg. price drops .00 ($37) but keeps real cents ($37.50).
function captionDealPrice(n){n=Number(n);return Number.isFinite(n)&&n>0?'$'+(Math.round(n*100)/100).toFixed(2):''}
function captionRegPrice(n){n=Number(n);if(!Number.isFinite(n)||n<=0)return '';const r=Math.round(n*100)/100;return '$'+(Number.isInteger(r)?String(r):r.toFixed(2))}
const CAPTION_REG_RE=/\(?\b(?:reg(?:ularly)?\.?|was|orig(?:inally)?\.?|valued at|list(?: price)?)\s*:?\s*\$\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?!\d)/i;
function captionRegFromTitle(title){const m=String(title||'').match(CAPTION_REG_RE);if(!m)return 0;const n=Number(m[1].replace(/,/g,'')+(m[2]?'.'+m[2]:''));return n>0?n:0}
function captionWasPrice(d){
 d=d||{};const p=Number(d.price);
 for(const k of ['wasPrice','listPrice','originalPrice','referencePrice']){const n=Number(d[k]);if(Number.isFinite(n)&&n>0&&p>0&&n>p)return n}
 const t=captionRegFromTitle(d.title);return t>0&&p>0&&t>p?t:0;
}
function captionShortTitle(title,max=80){
 let t=String(title||'').replace(/\s+/g,' ').trim();
 // Leading blog tags: *HOT*, HOT!, [NEW], [SnS, AC], Price Drop:, RUN! …
 for(let i=0;i<3;i++)t=t.replace(/^\s*(?:\[[^\]]{1,30}\]|\*[^*]{1,20}\*|(?:hot|wow|run|deal alert|price drop|back in stock|rare price drop|last day|ends today|today only)\s*[!:|–-])\s*/i,'');
 // Leading price: "$8.09 | Name", "$12.88* | Name", "$69.99: Name"
 t=t.replace(/^\$\s*\d[\d,]*(?:\.\d{1,2})?\*?\s*(?:or\s*\$\s*\d[\d,]*(?:\.\d{1,2})?\s*)?[|:]\s*/,'');
 // Amazon-style "| extra description" and "…" tails
 t=t.split(/\s+\|\s+/)[0];
 // Price phrases inside the headline: "Only $13.99 on Amazon", "Just $9.99 Shipped", "- $14.29 AC", "$5"
 t=t.replace(/\s*[-–—:,]?\s*\b(?:only|just|now|from|under|starting at|as low as)\s+\$\s*\d[\d,]*(?:\.\d{1,2})?\b/ig,'');
 t=t.replace(/\s+\$\s*\d[\d,]*(?:\.\d{1,2})?\*?(?!\s*(?:off|value|cash|gift card)\b)(?=\s|$|[!?.,])/ig,'');
 // Store phrases: "on Amazon", "at Walmart", "on Walmart.com"
 t=t.replace(/\s*\b(?:on|at|@|from)\s+(?:amazon(?:\.com)?|walmart(?:\.com)?|target(?:\.com)?|woot|kohl'?s|best buy|ebay)(?=\s|$|[!?.,)])/ig,'');
 t=t.replace(/\s*\+?\s*\b(?:shipped|free s&h|free shipping)(?:\s+(?:w\/|with)\s*[\w+]+)?(?:\s+or\s+(?:on\s+)?\$[\d+]+)?(?:\s+on\s+\$[\d+]+)?\b/ig,'').replace(/\s+\bac\b(?=\s|$)/g,'').replace(/\s+w\/\s*s&s\b/ig,'');
 // Parentheses that only carry price / hype info: (Reg. $37), ($27 Value), (Great Baby Gift!)
 t=t.replace(/\s*\(([^)]*)\)/g,(m,inner)=>/\breg(?:ularly)?\b|\bwas\b|valued?\b|\$\s*\d|%|\bgift\b|!/i.test(inner)?'':m);
 t=t.replace(/\s*\[[^\]]*\]\s*/g,' ').replace(/\s+/g,' ').trim();
 t=t.replace(/\s*\+\s*w\/.*$/i,'').replace(/!+$/,'').trim();
 // A trailing "– Just Buy 3 Bottles" instruction moves to the deal-note line ("🛒 Buy 3").
 t=t.replace(/\s*[-–—:,|]\s*(?:just\s+)?buy\s+\d+\s+(?:bottles|items|boxes|packs)$/i,'').replace(/\s+each$/i,'').replace(/[\s\-–—:,|~*+&]+$/,'').trim();
 t=t.replace(/^[\s\-–—:,|~*]+/,'');
 if(t.length>max){const cut=t.slice(0,max),br=cut.replace(/\s+\S*$/,'');t=(br.length>=max*0.5?br:cut).replace(/[\s,;:\-–—|]+$/,'')+'…'}
 return t;
}
function captionClipCoupon(d){d=d||{};return /clip(?:\s+\w+){0,4}\s+coupon|\bcoupon on (?:the )?page\b|\bclip\b[^.]{0,30}\bcoupon\b/i.test(String(d.couponNote||'')+' '+String(d.note||''))}
function captionHashtags(d,store,code){
 d=d||{};const tags=[],add=t=>{if(t&&!/^#dailydropswithheather$/i.test(t)&&tags.length<5&&!tags.some(x=>x.toLowerCase()===t.toLowerCase()))tags.push(t)};
 add(store==='Amazon'?'#AmazonDeals':store==='Walmart'?'#WalmartDeals':store?'#'+store.replace(/[^A-Za-z0-9]/g,'')+'Deals':'#DealAlert');
 if(code)add('#CouponCode');
 add('#DealFinds');add('#SaveMoney');
 const text=(captionShortTitle(d.title,400)+' '+String(d.category||'')).toLowerCase();
 for(const [re,tag] of CAPTION_TOPICS){if(re.test(text)){add(tag);break}}
 return tags;
}
function captionLink(d,link){
 d=d||{};let raw=String(link||'').trim()||String(d.url||d.productUrl||d.link||'').trim();
 if(typeof affiliateUrl==='function'){const tagged=affiliateUrl(raw,d.asin);if(tagged)raw=tagged}
 if(!raw&&d.asin&&/^[A-Z0-9]{10}$/i.test(d.asin))raw='https://www.amazon.com/dp/'+String(d.asin).toUpperCase()+'?tag='+AFFILIATE_TAG;
 return raw;
}
// GB-17: deal-instruction notes pulled from a community lead's description/title (clip coupon,
// Subscribe & Save, buy X get Y, price in cart, Prime-only, stack with a code, select a size…).
// Max 2 short lines, deduped. Source/blog filler ("Spotted on", "via", "shipped", reg. prices,
// forum notes about codes not applying) never becomes a note.
function captionDealText(d){
 d=d||{};const bits=[];
 for(const k of ['description','summary','dealDescription']){const v=String(d[k]||'').trim();if(v)bits.push(v)}
 for(const k of ['couponNote','note']){const v=String(d[k]||'').trim();if(v)bits.push(v)}
 const notes=String(d.notes||'').trim();if(notes&&!/^deal lead only\b/i.test(notes))bits.push(notes);
 bits.push(String(d.title||''));
 return bits.join(' ').replace(/https?:\/\/\S+/g,' ')
  .replace(/\bnote:\s*amazon promo codes don[’']t always apply[^.]*\.(?:\s*if you run into[^.]*\.)?/gi,' ')
  .replace(/\s+/g,' ');
}
const CAPTION_NOTE_RULES=[
 // [type, regex, builder(match) -> note text without emoji, key]
 ['clip',/\bclip(?:ping)?[’'”"]?\s+(?:the\s+|a\s+|this\s+)?(?:(\d{1,2})\s*%\s*(?:off\s*)?|\$\s*(\d+(?:\.\d{1,2})?)\s*(?:off\s*)?)(?:digital\s+|clippable\s+)?coupon\b|\bclipp?able\s+(\d{1,2})\s*%\s*(?:off\s*)?coupon\b|\b(\d{1,2})\s*%\s*off\s+(?:when|if)\s+you\s+[’'”"]?clip[’'”"]?\s+(?:the\s+)?(?:digital\s+)?coupon\b/gi,
  m=>{const pct=m[1]||m[3]||m[4];return pct?'Clip the '+pct+'% coupon on the page':'Clip the $'+String(m[2]).replace(/\.00$/,'')+' coupon on the page'},'clip'],
 ['clip',/\bclip(?:ping)?[’'”"]?\s+(?:the\s+|a\s+|this\s+)?(?:digital\s+|on-page\s+)?coupon\b|\bclipp?able\s+(?:digital\s+)?coupon\b|\bcoupon on (?:the )?(?:product )?page\b/gi,
  ()=>'Clip the coupon on the page','clip'],
 ['bogo',/\bbuy\s+(\d+|one|two|three)\s*,?\s*(?:and\s+)?get\s+(\d+|one|two|three)\s+(?:free|for free)\b/gi,
  m=>{const n={'one':'1','two':'2','three':'3'};const a=n[m[1].toLowerCase()]||m[1],b=n[m[2].toLowerCase()]||m[2];return 'Buy '+a+', get '+b+' free'},'bogo'],
 ['bogo',/\bbogo\b\s+(free|\d+% off|half off)\b|\bbogo\b(?!\s+(?:offers|deals|coupons|sales))(?=\s*(?:$|[!.,|–—-]))/gi,
  ()=>'Buy 1, get 1 free','bogo'],
 // "Just Buy 3 Bottles!" in a title: the price is per bottle when you buy 3.
 ['buy',/\b(?:just\s+)?buy\s+(\d+|two|three|four)\s+(bottles|items|boxes|packs)\b(?!\s*,?\s*(?:and\s+)?get\b)/gi,
  m=>{const n={'two':'2','three':'3','four':'4'};return 'Buy '+(n[m[1].toLowerCase()]||m[1])+' '+m[2].toLowerCase()},'buy'],
 ['sns',/\bsubscribe\s*(?:&|and|\+)\s*save\b|\bw\/\s*s&s\b|\bs&\s?s\b/gi,
  ()=>'Subscribe & Save','sns'],
 ['cart',/\b(?:price\s+)?(?:drops?|lower|discount(?:ed)?)\s+(?:shown\s+)?in\s+(?:the\s+)?cart\b|\bsee\s+(?:the\s+)?price\s+in\s+(?:the\s+)?cart\b|\bextra\s+savings?\s+in\s+(?:the\s+)?cart\b|\bapplied\s+in\s+(?:the\s+)?cart\b|\bdiscount\s+applied\s+in\s+cart\b/gi,
  ()=>'Price drops in cart','cart'],
 // "Free shipping for Prime members" is not a condition for the price, so it is not a note.
 ['prime',/\bprime[- ]only\b|\bprime members? only\b|\bfor prime members\s*:|\bprime (?:membership|members?)\s+required\b|\brequires?\s+(?:an?\s+)?(?:active\s+)?(?:amazon\s+)?prime\s+(?:membership|account)\b(?!\s+for\s+(?:the\s+)?(?:extra|additional))|\bextra\s+\d{1,2}\s*%\s+prime\s+discount\b|\bprime member price\b/gi,
  m=>/discount|price/i.test(m[0])&&!/requir/i.test(m[0])?'Prime member price':'Prime members only','prime'],
];
const CAPTION_NOTE_EMOJI={clip:'✂️',bogo:'🛒',sns:'🔁',cart:'🛒',prime:'⭐',stack:'➕',select:'✅',buy:'🛒'};
function captionDealNotes(d,code){
 d=d||{};const text=captionDealText(d),hits=[];
 for(const [type,re,build,key] of CAPTION_NOTE_RULES){
  // Several phrasings can describe the same step ("clip the digital coupon … Clip the 25% off
  // digital coupon"). Use the most detailed one, placed where the step is first mentioned.
  re.lastIndex=0;let m,first=-1,best=null;
  while((m=re.exec(text))){
   if(first<0)first=m.index;
   const t=build(m);if(best===null||(!/\d/.test(best)&&/\d/.test(t)))best=t;
   if(!m[0].length)re.lastIndex++;
  }
  if(first<0)continue;
  const prev=hits.find(h=>h.key===key);
  if(prev){prev.at=Math.min(prev.at,first);if(!/\d/.test(prev.text)&&/\d/.test(best))prev.text=best;continue}
  hits.push({at:first,type,key,text:best});
 }
 // "stack with code X" only when it's a different code from the USE CODE line
 const st=/\bstack(?:ing|s|ed)?\b[^.]{0,40}?\b(?:promo\s+|coupon\s+)?code\s*:?\s*([A-Z0-9]{3,20})\b/gi.exec(text);
 if(st&&/\d/.test(st[1])&&st[1].toUpperCase()!==String(code||'').toUpperCase())hits.push({at:st.index,type:'stack',text:'Stack with code '+st[1].toUpperCase()});
 // "select/choose the 20oz size" style instructions
 const sel=/\b(?:select|choose)\s+(?:the\s+)?((?:\d+(?:\.\d+)?\s*(?:oz|inch|in|ct|count|pack|lb|ml)\b|[A-Z][a-z]+)\s+(?:size|colou?r|style|pack|count|option))\b/.exec(text);
 if(sel)hits.push({at:sel.index,type:'select',text:'Select the '+sel[1].replace(/\s+/g,' ').trim()});
 hits.sort((a,b)=>a.at-b.at);
 return hits.slice(0,2).map(h=>CAPTION_NOTE_EMOJI[h.type]+' '+h.text);
}
function captionCodeFromText(d){
 const text=captionDealText(d);
 const re=/\b(?:promo|coupon|discount)\s*code\s*:?\s*([A-Z0-9]{3,20})\b|\bw\/\s*code\s+([A-Z0-9]{3,20})\b/gi;
 let m;while((m=re.exec(text))){
  const c=(m[1]||m[2]||'').toUpperCase();
  if(/^(FREE|SAVE|CODE|THE|AND|WITH|BELOW|ABOVE|HERE|AMAZON|WALMART)$/.test(c))continue;
  return captionCleanCode(c);
 }
 return '';
}
function buildDealCaption(d,link){
 d=d||{};const nl='\n';
 const url=captionLink(d,link);
 const store=captionStoreName(d,url);
 const price=captionDealPrice(d.price),was=captionWasPrice(d);
 const code=captionCleanCode(d.couponCode||d.coupon)||captionCodeFromText(d);
 const title=captionShortTitle(d.title);
 let head='🔥 ';
 if(price){head+='Only '+price+(store?' on '+store:'');if(was)head+=' (Reg. '+captionRegPrice(was)+')'}
 else head+='Deal alert'+(store?' on '+store:'');
 if(title)head+=' '+title;
 const lines=[head];
 if(code)lines.push('🏷 USE CODE: '+code);
 const notes=captionDealNotes(d,code);
 if(!code&&!notes.length&&captionClipCoupon(d))notes.push('✂️ Clip the coupon on the page');
 for(const n of notes)lines.push(n);
 lines.push('',('👉 '+url).trim()+' #ad','',captionHashtags(d,store,code).join(' '));
 return lines.join(nl);
}
// Captions saved before the clean format (or auto-saved copies of them) carry filler like
// "Spotted on Hip2Save", "Prices change fast", "Follow Daily Drops…" or a long disclosure line.
// A caption Heather wrote herself without any of that is kept exactly as she typed it.
const CAPTION_FILLER_RES=[/\bspotted on\b/i,/\bvia (?:slickdeals|hip2save|dealnews|bens bargains|techbargains|passionate penny pincher)\b/i,/\bunverified\b/i,/\bprices change fast\b/i,/\bprice checked\b/i,/\bfollow daily drops\b/i,/\bworth a closer look\b/i,/\bas an amazon associate\b/i,/\bmay earn a commission\b/i,/\(my price tracking\)/i,/\bsold by amazon · free shipping/i,/#dailydropswithheather/i];
function isLegacyCaption(text){const t=String(text||'');return !!t.trim()&&CAPTION_FILLER_RES.some(re=>re.test(t))}
function readyCaption(custom,d,link){const c=String(custom||'');return c.trim()&&!isLegacyCaption(c)?c:buildDealCaption(d,link)}
/*CAPTION-BUILDER-END*/

// Clean Kickass-style Telegram HTML: bold discount header, price, title, coupon, tappable affiliate link, short disclosure. No hashtag dump.
// Telegram uses the same clean lines as the Facebook caption (#ad right after the link),
// as HTML: tappable link, tap-to-copy code, and the required disclosure at the end.
function buildTelegramCaption(d,limit=TELEGRAM_CAPTION_LIMIT){
 d=d||{};
 const titleFallback=String(d.title||'').trim()?d.title:(typeof postTitle==='function'?postTitle(String(d.caption||'')):'');
 const base={...d,title:titleFallback};
 if(!captionWasPrice(base)){const w=dealWasPrice(d);if(w)base.wasPrice=w}
 if(!captionCleanCode(base.couponCode||base.coupon)){const c=telegramCoupon(d);if(c&&c.kind==='clip')base.couponNote=(base.couponNote||'')+' clip coupon on page'}
 const link=telegramLink(d);
 const html=plain=>plain.split('\n').map(l=>{
  if(link&&l===(link+' #ad').trim())return '<a href="'+htmlEscape(link)+'">'+htmlEscape(link)+'</a> #ad';
  const c=l.match(/^🏷 USE CODE: (\S+)$/);
  if(c)return '🏷 USE CODE: <code>'+htmlEscape(c[1])+'</code>';
  return htmlEscape(l);
 }).join('\n');
 let text=html(buildTelegramPost(base,link));
 for(let max=7;text.length>limit&&max>=3;max--)text=html(buildTelegramPost({...base,title:telegramShortName(titleFallback,max)},link));
 return text;
}
async function telegramCall(env,method,body){
 const r=await fetch('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/'+method,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
 let j={};try{j=await r.json()}catch{}
 return {ok:r.ok&&j.ok===true,id:j.result?.message_id,error:j.ok?'':String(j.description||('HTTP '+r.status)).slice(0,160)};
}
async function sendTelegramDeal(env,d){
 if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)return {status:'not_configured'};
 const chat_id=String(env.TELEGRAM_CHAT_ID).trim();let res=null;
 if(d.imageUrl&&/^https:\/\//.test(d.imageUrl))res=await telegramCall(env,'sendPhoto',{chat_id,photo:d.imageUrl,caption:buildTelegramCaption(d),parse_mode:'HTML'});
 if(!res||!res.ok)res=await telegramCall(env,'sendMessage',{chat_id,text:buildTelegramCaption(d,TELEGRAM_TEXT_LIMIT),parse_mode:'HTML'});
 return res.ok?{status:'sent',messageId:String(res.id||'')}:{status:'failed',error:res.error};
}
function cleanPosted(d){
 const who=dealIdentity(d.link||d.url,d.asin);if(!who)return null;
 const title=String(d.title||'').replace(/\s+/g,' ').trim().slice(0,220);if(!title)return null;
 const price=Number(d.price);
 return {...who,title,price:Number.isFinite(price)&&price>0&&price<100000?Math.round(price*100)/100:null,couponCode:cleanCoupon(d.couponCode||d.coupon),note:String(d.note||'').replace(/\s+/g,' ').trim().slice(0,200),
  imageUrl:officialImage(d.imageUrl)||(d.imageConfirmed===true?communityImage(d.imageUrl):'')||communityImage(d.fbImage)||'',
  conditionLabel:CONDITIONS.includes(d.conditionLabel)?d.conditionLabel:null,prime:who.store==='Amazon'&&d.prime===true,caption:String(d.caption||'').replace(/#DailyDropsWithHeather\s*/gi,'').slice(0,3000),
  source:d.source==='facebook'?'facebook':'dashboard',fbPostId:d.fbPostId?String(d.fbPostId).slice(0,80):null,wasPrice:(()=>{const n=Number(d.wasPrice||d.listPrice||d.referencePrice||d.originalPrice);return Number.isFinite(n)&&n>0?Math.round(n*100)/100:null})()};
}
// Save one posted deal, then send it to Telegram once (claimed atomically so two taps can't double-send).
async function recordPosted(env,raw,{sendTelegram=true,resend=false}={}){
 await ensurePostedTables(env);
 const d=cleanPosted(raw);if(!d)return {error:'Add a valid https product link and a title'};
 const existing=await findExistingPosted(env,d);
 if(existing){d.id=existing.id;if(existing.asin&&!d.asin)d.asin=existing.asin}
 if(!d.imageUrl&&d.asin)d.imageUrl=await findProductImage(d.asin,env).catch(()=>'')||'';
 const now=new Date().toISOString();
 await env.DB.prepare("INSERT INTO shop_posts (id,asin,store,url,title,price,coupon,note,image_url,condition_label,prime,caption,source,fb_post_id,posted_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET url=excluded.url,title=excluded.title,asin=COALESCE(shop_posts.asin,excluded.asin),price=COALESCE(excluded.price,shop_posts.price),coupon=COALESCE(NULLIF(excluded.coupon,''),shop_posts.coupon),note=COALESCE(NULLIF(excluded.note,''),shop_posts.note),image_url=COALESCE(NULLIF(excluded.image_url,''),shop_posts.image_url),condition_label=excluded.condition_label,prime=excluded.prime,caption=excluded.caption,fb_post_id=COALESCE(excluded.fb_post_id,shop_posts.fb_post_id),posted_at=COALESCE(shop_posts.posted_at,excluded.posted_at),updated_at=excluded.updated_at")
  .bind(d.id,d.asin,d.store,d.url,d.title,d.price,d.couponCode,d.note,d.imageUrl||null,d.conditionLabel,d.prime?1:0,d.caption,d.source,d.fbPostId,now,now).run();
 let telegram={status:'skipped'};
 if(sendTelegram){
  if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)telegram={status:'not_configured'};
  else{
   const auto=resend?null:await autoSentMatch(env,d).catch(()=>null);
   if(auto){
    // Already auto-posted from the scanner: mark this shop row as sent too, and never send twice.
    await env.DB.prepare("UPDATE shop_posts SET telegram_status='sent',telegram_message_id=COALESCE(telegram_message_id,?),telegram_sent_at=COALESCE(telegram_sent_at,?) WHERE id=? AND (telegram_status IS NULL OR telegram_status NOT IN ('sent','sending'))").bind(auto.message_id||null,auto.posted_at||new Date().toISOString(),d.id).run();
    telegram={status:'already_sent',auto:true};
   }else{
   const claim=await env.DB.prepare("UPDATE shop_posts SET telegram_status='sending' WHERE id=? AND (telegram_status IS NULL OR telegram_status NOT IN ('sent','sending')"+(resend?" OR 1=1":"")+")").bind(d.id).run();
   if(!(claim.meta&&claim.meta.changes===1))telegram={status:'already_sent'};
   else{
    telegram=await sendTelegramDeal(env,d).catch(e=>({status:'failed',error:String(e&&e.name||'error')}));
    await env.DB.prepare("UPDATE shop_posts SET telegram_status=?,telegram_message_id=?,telegram_sent_at=? WHERE id=?").bind(telegram.status==='sent'?'sent':'failed',telegram.messageId||null,telegram.status==='sent'?new Date().toISOString():null,d.id).run();
   }
   }
  }
 }
 return {ok:true,id:d.id,asin:d.asin,store:d.store,imageFound:!!d.imageUrl,alreadyPosted:!!existing,telegram};
}
async function listPosted(env,limit=60){
 await ensurePostedTables(env);
 const {results}=await env.DB.prepare("SELECT id,asin,store,url,title,price,coupon AS couponCode,note,image_url AS imageUrl,condition_label AS conditionLabel,prime,source,posted_at AS postedAt,telegram_status AS telegramStatus FROM shop_posts ORDER BY posted_at DESC LIMIT ?").bind(limit).all();
 return results.map(r=>({...r,prime:!!r.prime,retailer:r.store,couponCode:r.couponCode||'',note:r.note||''}));
}
// ---- Optional Facebook Page sync (cron). Needs FB_PAGE_ID + FB_PAGE_TOKEN; otherwise does nothing.
function postLinks(text){const refs=[];for(const m of String(text||'').matchAll(/https?:\/\/[^\s<>"')]+/g)){const u=m[0].replace(/[.,!?]+$/,'');if(!/facebook\.com|fb\.me|instagram\.com|t\.me\//i.test(u)&&!refs.includes(u))refs.push(u)}return refs.slice(0,3)}
function postCoupon(text){const m=String(text||'').match(/\b(?:[Cc]ode|[Cc]oupon|[Pp]romo|CODE|COUPON|PROMO)\b\s*(?:code|CODE)?\s*[:\-]?\s*["“']?([A-Z0-9][A-Z0-9_-]{2,24})\b/);return m?cleanCoupon(m[1]):''}
function postPrice(text){const m=String(text||'').match(/\$\s?(\d{1,5}(?:\.\d{2})?)/);return m?Number(m[1]):null}
async function resolveLink(url){
 // amzn.to / link.amazon / a.co short links: follow redirects (no body read) to find the product.
 if(!/\/\/(?:amzn\.to|a\.co|link\.amazon)\//i.test(url))return url;
 try{let next=url;for(let hop=0;hop<3;hop++){const r=await fetch(next,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(6000)});const loc=r.headers.get('location');if(!loc)break;next=new URL(loc,next).href;if(asinFromUrl(next))return next}}catch{}
 return url;
}
async function scannerProduct(asin){
 for(const feed of [...PRODUCT_FEEDS,'https://nicheflip.github.io/daily-drops-deal-finder/data/amazon-used-offers.json']){
  try{const r=await fetch(feed,{signal:AbortSignal.timeout(4000)});if(!r.ok)continue;const b=await r.json();
   const hit=[...(b.deals||[]),...(b.products||[]),...(b.offers||[])].find(x=>x&&x.asin===asin);if(hit)return hit}catch{}
 }
 return null;
}
function postTitle(message){const line=String(message||'').split('\n').map(l=>l.replace(/https?:\/\/\S+/g,'').replace(/#\w+/g,'').trim()).find(l=>l.replace(/[^A-Za-z]/g,'').length>=8&&!/^(?:use )?(?:code|coupon)\b/i.test(l));return (line||'').replace(/^[^\w$]+/,'').replace(/^\$\s?\d+(?:\.\d{2})?\s*[-–:|]?\s*/,'').slice(0,200)}
async function syncFacebook(env,{fetchPosts}={}){
 if(!env.FB_PAGE_ID||!env.FB_PAGE_TOKEN)return {status:'not_configured'};
 await ensurePostedTables(env);
 let posts=[];
 if(fetchPosts)posts=await fetchPosts();
 else{
  const u='https://graph.facebook.com/'+GRAPH_VERSION+'/'+encodeURIComponent(String(env.FB_PAGE_ID).trim())+'/posts?fields=id,message,created_time,full_picture,permalink_url,is_published&limit=15';
  const r=await fetch(u,{headers:{authorization:'Bearer '+env.FB_PAGE_TOKEN},signal:AbortSignal.timeout(10000)});
  if(!r.ok){let msg='HTTP '+r.status;try{msg=String((await r.json()).error?.message||msg).slice(0,140)}catch{}console.log('Facebook sync skipped: '+msg);return {status:'error',error:msg}}
  posts=((await r.json()).data)||[];
 }
 const seenCount=(await env.DB.prepare('SELECT COUNT(*) AS n FROM fb_seen_posts').first())?.n||0;
 const firstRun=seenCount===0;   // first sync: add recent posts to the shop but don't flood Telegram
 let added=0,sent=0;
 for(const p of posts){
  if(!p||!p.id||p.is_published===false)continue;
  const fresh=await env.DB.prepare('INSERT OR IGNORE INTO fb_seen_posts (post_id,seen_at) VALUES (?,?)').bind(String(p.id),new Date().toISOString()).run();
  if(!(fresh.meta&&fresh.meta.changes===1))continue;
  if(Date.now()-Date.parse(p.created_time||0)>7*86400000)continue;
  for(const ref of postLinks(p.message)){
   const resolved=await resolveLink(ref);const who=dealIdentity(resolved);if(!who)continue;
   const known=await env.DB.prepare('SELECT id FROM shop_posts WHERE id=?').bind(who.id).first();if(known)continue;  // already added from the dashboard
   const s=who.asin?(await scannerProduct(who.asin)||{}):{};
   const res=await recordPosted(env,{asin:who.asin,link:who.asin&&/amazon\.com\//.test(resolved)&&!/\/\/(?:amzn\.to|link\.amazon)\//.test(ref)?'':ref,title:s.title||postTitle(p.message)||(who.store+' deal'),price:Number(s.price)||postPrice(p.message),couponCode:postCoupon(p.message),imageUrl:s.imageUrl,fbImage:p.full_picture,conditionLabel:s.conditionLabel,prime:s.soldByAmazon===true,caption:p.message,source:'facebook',fbPostId:p.id},{sendTelegram:!firstRun});
   if(res.ok){added++;if(res.telegram.status==='sent')sent++}
   break;   // one shop item per Facebook post
  }
 }
 return {status:'ok',added,sent,firstRun};
}
// ---- Auto-post scanner deals to Telegram (GB-21) ------------------------------------------------
// After each Amazon/Walmart scan the scanner workflow calls POST /api/auto-post (Bearer AUTO_POST_SECRET)
// and the 30-minute cron is a safety net. Only verified scanner deals post (never community leads), each
// product once ever (ASIN, Walmart id, canonical URL, title+price; checked against Telegram sent records and
// the shop's posted list), up to `cap` per scan, biggest discount first, a few seconds apart.
// Telegram only: scanner deals already have their own place in the shop, and the shop's posted list means
// "Heather posted this on Facebook". The Telegram text/photo comes from sendTelegramDeal (single caption path).
const AUTO_DEFAULTS={enabled:true,cap:5,minDiscount:0};
const AUTO_MAX_CAP=10,AUTO_MAX_AGE_HOURS=3,AUTO_SPACING_MS=4000,AUTO_MAX_ATTEMPTS=3,AUTO_FALLBACK_MINUTES=50,AUTO_MAX_BODY=3000000;
const AUTO_FEED='https://nicheflip.github.io/daily-drops-deal-finder/data/amazon-deals.json';
const autoReady=new WeakSet();
async function ensureAutoTables(env){
 if(autoReady.has(env.DB))return;
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS telegram_auto_posts (id TEXT PRIMARY KEY, asin TEXT, store TEXT, url TEXT, title TEXT, price REAL, discount_pct REAL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, message_id TEXT, error TEXT, scan_updated TEXT, posted_at TEXT, updated_at TEXT NOT NULL)").run();
 await env.DB.prepare("CREATE TABLE IF NOT EXISTS auto_post_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)").run();
 autoReady.add(env.DB);
}
function cleanAutoSettings(raw,base=AUTO_DEFAULTS){
 raw=raw||{};const out={...base};
 if(raw.enabled!==undefined)out.enabled=raw.enabled===true||raw.enabled==='true'||raw.enabled===1||raw.enabled==='1';
 if(raw.cap!==undefined){const n=Math.round(Number(raw.cap));if(Number.isFinite(n))out.cap=Math.min(AUTO_MAX_CAP,Math.max(1,n))}
 if(raw.minDiscount!==undefined){const n=Math.round(Number(raw.minDiscount));if(Number.isFinite(n))out.minDiscount=Math.min(90,Math.max(0,n))}
 return out;
}
async function getAutoSettings(env){
 await ensureAutoTables(env);
 const {results}=await env.DB.prepare("SELECT key,value FROM auto_post_settings").all();
 const map={};for(const r of results||[])map[r.key]=r.value;
 const base=cleanAutoSettings({enabled:map.enabled,cap:map.cap,minDiscount:map.minDiscount});
 let lastRun=null;try{lastRun=map.lastRun?JSON.parse(map.lastRun):null}catch{}
 return {...base,lastRun,lastScan:map.lastScan||''};
}
async function putAutoSetting(env,key,value){
 await env.DB.prepare("INSERT INTO auto_post_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key,String(value)).run();
}
async function saveAutoSettings(env,patch){
 const cur=await getAutoSettings(env),next=cleanAutoSettings(patch,{enabled:cur.enabled,cap:cur.cap,minDiscount:cur.minDiscount});
 await putAutoSetting(env,'enabled',next.enabled?'true':'false');await putAutoSetting(env,'cap',next.cap);await putAutoSetting(env,'minDiscount',next.minDiscount);
 return next;
}
function autoUpsize(url){const u=officialImage(url);return u?u.replace(/\._SL\d+_\./,'._SL500_.'):''}
// Pure: which scanner deals may auto-post, best first. Never used/open-box, never glitches, only fresh checks.
function selectAutoDeals(deals,settings,now=Date.now()){
 const eligible=[],skipped={};const skip=r=>{skipped[r]=(skipped[r]||0)+1};
 for(const raw of Array.isArray(deals)?deals:[]){
  if(!raw||typeof raw!=='object'){skip('invalid');continue}
  const store=String(raw.retailer||raw.store||'').trim();
  if(store!=='Amazon'&&store!=='Walmart'){skip('not_amazon_or_walmart');continue}
  const title=String(raw.title||'').replace(/\s+/g,' ').trim();const price=Number(raw.price);
  if(!title||!Number.isFinite(price)||price<=0||price>=100000){skip('invalid');continue}
  if(raw.possibleGlitch===true){skip('possible_glitch');continue}
  if(CONDITIONS.includes(raw.conditionLabel)||CONDITIONS.includes(raw.condition)){skip('used_or_open_box');continue}
  if(store==='Amazon'&&!(raw.freeShipping===true||raw.isPrime===true||raw.soldByAmazon===true||raw.shippingStatus==='amazon')){skip('no_prime_or_free_shipping');continue}
  const checked=Date.parse(raw.checkedAt||'');
  if(!Number.isFinite(checked)||now-checked>AUTO_MAX_AGE_HOURS*3600000||checked-now>3600000){skip('stale_check');continue}
  const asin=/^[A-Z0-9]{10}$/.test(String(raw.asin||'').toUpperCase())?String(raw.asin).toUpperCase():'';
  const link=String(raw.url||raw.link||'');
  const who=dealIdentity(link,asin);if(!who||(store==='Amazon'&&!who.asin)){skip('no_product_link');continue}
  const pct=dealDiscountPct(raw)||0;
  if(settings.minDiscount>0&&pct<settings.minDiscount){skip('below_min_discount');continue}
  const ref=Number(raw.referencePrice);
  eligible.push({...who,title:title.slice(0,220),price:Math.round(price*100)/100,referencePrice:Number.isFinite(ref)&&ref>price?ref:null,discountPercent:pct||null,
   imageUrl:autoUpsize(raw.imageUrl||raw.image),couponCode:'',conditionLabel:null,prime:who.store==='Amazon',_score:Number(raw.dealScore)||0});
 }
 eligible.sort((a,b)=>(b.discountPercent||0)-(a.discountPercent||0)||b._score-a._score||a.title.localeCompare(b.title));
 return {eligible,skipped};
}
function autoKeys(d){
 const keys=[];if(d.id)keys.push('id:'+d.id);if(d.asin)keys.push('asin:'+d.asin);
 const ident=identityUrl(d.url||'');if(ident)keys.push('url:'+ident);
 const wm=walmartIdFromUrl(d.url||'');if(wm)keys.push('wm:'+wm);
 const tp=titlePriceKey(d);if(tp)keys.push(tp);
 return keys;
}
async function loadAutoSeen(env){
 const seen=new Map();
 const shop=await env.DB.prepare("SELECT id,asin,url,title,price FROM shop_posts ORDER BY posted_at DESC LIMIT 1500").all();
 for(const r of shop.results||[])for(const k of autoKeys({id:r.id,asin:r.asin,url:r.url,title:r.title,price:r.price}))if(!seen.has(k))seen.set(k,'already_in_shop');
 const tg=await env.DB.prepare("SELECT id,asin,url,title,price,status,attempts FROM telegram_auto_posts ORDER BY updated_at DESC LIMIT 1500").all();
 for(const r of tg.results||[]){
  if(r.status==='failed'&&Number(r.attempts)<AUTO_MAX_ATTEMPTS)continue;  // a failed send may be retried a couple of times
  for(const k of autoKeys({id:r.id,asin:r.asin,url:r.url,title:r.title,price:r.price}))seen.set(k,'already_sent_to_telegram');
 }
 return seen;
}
const sleepMs=ms=>ms>0?new Promise(r=>setTimeout(r,ms)):Promise.resolve();
async function runAutoPost(env,{deals,scanUpdated='',source='scanner',dryRun=false,delayMs=AUTO_SPACING_MS,now=Date.now(),force=false}={}){
 await ensurePostedTables(env);await ensureAutoTables(env);
 const settings=await getAutoSettings(env);
 const base={ok:true,dryRun,source,enabled:settings.enabled,cap:settings.cap,minDiscount:settings.minDiscount,scanUpdated:scanUpdated||null,considered:Array.isArray(deals)?deals.length:0,posted:[],wouldPost:[],failed:[],skipped:{}};
 const configured=!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID);
 if(!dryRun){
  if(!settings.enabled)return {...base,status:'off'};
  if(!configured)return {...base,status:'not_configured'};
  if(scanUpdated&&settings.lastScan===scanUpdated&&!force)return {...base,status:'already_processed'};
 }
 const {eligible,skipped}=selectAutoDeals(deals,settings,now);base.skipped={...skipped};
 const seen=await loadAutoSeen(env);const batch=new Set();let attempted=0,rateLimited=false;
 for(const d of eligible){
  if(attempted>=settings.cap)break;
  const keys=autoKeys(d);
  const dup=keys.map(k=>seen.get(k)).find(Boolean);
  if(dup){base.skipped[dup]=(base.skipped[dup]||0)+1;continue}
  if(keys.some(k=>batch.has(k))){base.skipped.duplicate_in_scan=(base.skipped.duplicate_in_scan||0)+1;continue}
  keys.forEach(k=>batch.add(k));
  const item={id:d.id,asin:d.asin,title:d.title,price:d.price,discountPercent:d.discountPercent,store:d.store};
  if(dryRun){base.wouldPost.push({...item,caption:buildTelegramCaption(d),hasPhoto:!!d.imageUrl});attempted++;continue}
  const stamp=new Date().toISOString();
  const claim=await env.DB.prepare("INSERT INTO telegram_auto_posts (id,asin,store,url,title,price,discount_pct,status,attempts,scan_updated,updated_at) VALUES (?,?,?,?,?,?,?,'sending',1,?,?) ON CONFLICT(id) DO UPDATE SET status='sending',attempts=telegram_auto_posts.attempts+1,scan_updated=excluded.scan_updated,updated_at=excluded.updated_at WHERE telegram_auto_posts.status='failed' AND telegram_auto_posts.attempts<?")
   .bind(d.id,d.asin,d.store,d.url,d.title,d.price,d.discountPercent,scanUpdated||null,stamp,AUTO_MAX_ATTEMPTS).run();
  if(!(claim.meta&&claim.meta.changes===1)){base.skipped.already_sent_to_telegram=(base.skipped.already_sent_to_telegram||0)+1;continue}
  if(attempted>0)await sleepMs(delayMs);
  attempted++;
  const res=await sendTelegramDeal(env,d).catch(e=>({status:'failed',error:String(e&&e.name||'error')}));
  const ok=res.status==='sent',end=new Date().toISOString();
  await env.DB.prepare("UPDATE telegram_auto_posts SET status=?,message_id=?,error=?,posted_at=?,updated_at=? WHERE id=?").bind(ok?'sent':'failed',res.messageId||null,ok?null:String(res.error||'').slice(0,160),ok?end:null,end,d.id).run();
  if(ok)base.posted.push(item);else{base.failed.push({...item,error:String(res.error||'').slice(0,120)});if(/too many requests|retry after|\b429\b/i.test(String(res.error||''))){rateLimited=true;break}}
 }
 if(!dryRun){
  const summary={at:new Date().toISOString(),source,scanUpdated:scanUpdated||null,posted:base.posted.length,failed:base.failed.length,rateLimited,titles:base.posted.map(p=>p.title.slice(0,60))};
  await putAutoSetting(env,'lastRun',JSON.stringify(summary));
  if(scanUpdated&&!rateLimited)await putAutoSetting(env,'lastScan',scanUpdated);
  base.rateLimited=rateLimited;
 }
 base.status=dryRun?'dry_run':'done';
 return base;
}
async function fetchScannerFeed(){
 const r=await fetch(AUTO_FEED+'?ts='+Date.now(),{signal:AbortSignal.timeout(10000),headers:{accept:'application/json'}});
 if(!r.ok)throw new Error('feed HTTP '+r.status);
 const b=await r.json();return {deals:Array.isArray(b.deals)?b.deals:[],updated:String(b.updated||'')};
}
// Cron safety net: only after one scanner call has worked, and only when none has run for ~50 minutes (so it never doubles the normal run).
async function autoPostFallback(env){
 if(!env.DB||!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)return {status:'skipped'};
 const s=await getAutoSettings(env);if(!s.enabled)return {status:'off'};
 const last=s.lastRun&&Date.parse(s.lastRun.at);
 if(!Number.isFinite(last))return {status:'not_started'};  // the scanner's own call must have worked once before the safety net turns on
 if(Date.now()-last<AUTO_FALLBACK_MINUTES*60000)return {status:'recent_run'};
 const feed=await fetchScannerFeed();
 return runAutoPost(env,{deals:feed.deals,scanUpdated:feed.updated,source:'cron'});
}
// Telegram sent records for deals auto-posted from the scanner (so the manual flow can say "already sent").
async function autoSentMatch(env,d){
 await ensureAutoTables(env);
 const rows=await env.DB.prepare("SELECT id,asin,url,title,price,message_id,posted_at FROM telegram_auto_posts WHERE status='sent' ORDER BY posted_at DESC LIMIT 1500").all();
 const mine=new Set(autoKeys(d));
 return (rows.results||[]).find(r=>autoKeys({id:r.id,asin:r.asin,url:r.url,title:r.title,price:r.price}).some(k=>mine.has(k)))||null;
}
async function listAutoSent(env,limit=300){
 await ensureAutoTables(env);
 const {results}=await env.DB.prepare("SELECT id,asin,url,title,price,posted_at AS postedAt FROM telegram_auto_posts WHERE status='sent' ORDER BY posted_at DESC LIMIT ?").bind(limit).all();
 return results||[];
}
const postedPage=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Add a deal · Daily Drops</title><style>body{font:16px system-ui;background:#fcf9f5;color:#25212a;max-width:640px;margin:auto;padding:14px 14px 28px}h1{font-size:1.45rem;margin:4px 0}h2{font-size:1.05rem;margin:0 0 8px}section{background:#fff;border:1px solid #eadfe0;border-radius:14px;padding:16px;margin:12px 0;box-shadow:0 4px 16px rgba(78,26,42,.05)}label{display:block;margin:10px 0 0;font-weight:650;font-size:.92rem}input,select,textarea,button{box-sizing:border-box;font:inherit;padding:12px;border-radius:10px;width:100%;border:1px solid #d9cfd0;margin-top:6px}textarea{min-height:96px}button{background:#820d31;color:#fff;border:0;font-weight:700;margin:8px 0 0;min-height:48px}button.secondary{background:#f8edf0;color:#620b27}.muted{color:#756a70;font-size:14px;font-weight:500}.row{display:flex;gap:10px;align-items:center;margin:0 0 8px}.row img{width:72px;height:72px;object-fit:contain;background:#fff;border-radius:8px;border:1px solid #eadfe0;flex:0 0 72px}.ok{color:#12664a;font-weight:700}.warn{color:#9b3a31;font-weight:700}#editor,#list,#autoSection{display:none}.item{display:flex;gap:10px;align-items:center;border-top:1px solid #eee;padding:8px 0}.item img{width:48px;height:48px;object-fit:contain}.item button{width:auto;min-height:40px;padding:6px 12px;margin:0}.check{display:flex;gap:8px;align-items:center;font-weight:650;margin:12px 0 4px}.check input{width:auto;margin:0}.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}.two label{margin-top:10px}.more{margin:12px 0 4px;border:1px solid #eadfe0;border-radius:12px;padding:2px 12px 10px;background:#fffdfc}.more>summary{cursor:pointer;font-weight:750;min-height:44px;display:flex;align-items:center;color:#620b27}#previewRow.is-empty{display:none}#message{min-height:1.4em;margin:10px 0 0;padding:10px 12px;border-radius:10px}#message:empty{display:none;padding:0;border:0}#message.ok{background:#e7f6ee;border:1px solid #b7e0c8}#message.warn{background:#fdecea;border:1px solid #f0c2bc}.actions{display:grid;gap:8px;margin-top:8px}@media(max-width:420px){body{padding:10px 10px 24px}section{padding:14px;margin:10px 0}h1{font-size:1.3rem}}</style>
<h1>Add a deal</h1>
<p class="muted">Saves it to your shop. If Telegram is connected, it can send it there too.</p>
<section id="login"><h2>Sign in</h2><label>Publishing secret<input id="secret" type="password" autocomplete="off"></label><button id="signin" type="button">Unlock</button></section>
<section id="editor">
<p id="integrations" class="muted"></p>
<div class="row is-empty" id="previewRow"><img id="photo" alt=""><div><strong id="ptitle"></strong><div id="pmeta" class="muted"></div></div></div>
<label>Product link<input id="link" type="url" inputmode="url" autocomplete="off" placeholder="Paste Amazon or Walmart link"></label>
<label>Title<input id="title" maxlength="220" autocomplete="off" placeholder="Product name"></label>
<div class="two"><label>Deal price ($)<input id="price" type="number" min=".01" step=".01" inputmode="decimal" placeholder="0.00"></label><label>Coupon code<input id="coupon" maxlength="30" autocomplete="off" placeholder="optional"></label></div>
<details class="more" id="moreOpts"><summary>More options (optional)</summary>
<label>Was price ($)<input id="wasPrice" type="number" min=".01" step=".01" inputmode="decimal" placeholder="optional"></label>
<label>Photo link<input id="imageUrl" type="url" inputmode="url" placeholder="https://…"></label>
<label>Short note<input id="note" maxlength="200" placeholder="e.g. Clip the 20% coupon on the page"></label>
<label>Condition<select id="condition"><option value="">New</option><option>Used</option><option>Open Box</option><option>Warehouse</option><option>Renewed</option></select></label>
<label class="check"><input id="prime" type="checkbox"> Sold by Amazon (Prime · free shipping)</label>
<label>Caption for Telegram (same as your Facebook post)<textarea id="caption"></textarea></label>
</details>
<label class="check"><input id="sendTg" type="checkbox" checked> Also send to Telegram (only once per product)</label>
<div class="actions"><button id="save" type="button">✓ Add to shop<span id="tgWord"> &amp; send to Telegram</span></button><button class="secondary" id="clear" type="button">Clear form</button></div>
<p id="message" role="status" class="ok"></p>
</section>
<section id="autoSection">
<h2>🤖 Auto-post scanner deals to Telegram</h2>
<p class="muted">After every scan, the best new Amazon deals post to Telegram by themselves, each product only once. Community leads never auto-post.</p>
<label class="check"><input id="autoOn" type="checkbox"> Auto-post is ON</label>
<div class="two"><label>Most deals per scan<input id="autoCap" type="number" min="1" max="10" inputmode="numeric"></label><label>Smallest % off (0 = no minimum)<input id="autoMin" type="number" min="0" max="90" inputmode="numeric"></label></div>
<button id="autoSave" type="button">Save auto-post settings</button>
<p id="autoStatus" class="muted"></p>
<button class="secondary" id="autoPreview" type="button">Preview what would post next</button>
<div id="autoPreviewOut" class="muted"></div>
</section>
<section id="list">
<h2>Recently posted</h2>
<div id="items" class="muted">Loading…</div>
<button class="secondary" id="test" type="button">Send a Telegram test message</button>
<button class="secondary" id="logout" type="button">Sign out</button>
</section>
<script>
const el=id=>document.getElementById(id),params=new URLSearchParams(location.search);
let currentAsin=(params.get('asin')||'').toUpperCase();
el('link').value=params.get('link')||(/^[A-Z0-9]{10}$/.test(currentAsin)?'https://www.amazon.com/dp/'+currentAsin:'');
for(const id of ['title','price','coupon','imageUrl','note','caption','wasPrice'])if(params.has(id))el(id).value=params.get(id).slice(0,id==='caption'?3000:id==='imageUrl'?1800:300);
if(params.get('condition'))el('condition').value=params.get('condition');
el('prime').checked=params.get('prime')==='1';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function preview(){
el('ptitle').textContent=el('title').value||'Product';
el('pmeta').textContent=(el('price').value?'$'+Number(el('price').value).toFixed(2):'')+(el('wasPrice').value?' · was $'+Number(el('wasPrice').value).toFixed(2):'')+(el('coupon').value?' · code '+el('coupon').value.toUpperCase():'')+(el('condition').value?' · '+el('condition').value:'');
const v=el('imageUrl').value.trim();
if(/^https:/.test(v)){el('photo').src=v;el('photo').style.display=''}else{el('photo').removeAttribute('src');el('photo').style.display='none'}
el('previewRow').classList.toggle('is-empty',!el('title').value&&!el('price').value&&!/^https:/.test(v));
}
for(const id of ['title','price','coupon','condition','imageUrl','wasPrice'])el(id).addEventListener('input',preview);
preview();
el('sendTg').addEventListener('change',()=>el('tgWord').style.display=el('sendTg').checked?'':'none');
const msg=(t,bad)=>{el('message').textContent=t;el('message').className=bad?'warn':'ok'};
function clearForm(){
for(const id of ['link','title','price','coupon','imageUrl','note','caption','wasPrice'])el(id).value='';
el('condition').value='';
el('prime').checked=false;
el('sendTg').checked=true;
el('tgWord').style.display='';
currentAsin='';
preview();
try{history.replaceState({},'',location.pathname)}catch{}
}
el('clear').onclick=()=>{clearForm();msg('Form cleared. Ready for your next deal.');el('link').focus()};
async function refresh(){
const j=await (await fetch('/api/session',{credentials:'same-origin'})).json();
el('login').style.display=j.authenticated?'none':'block';
for(const id of ['editor','list','autoSection'])el(id).style.display=j.authenticated?'block':'none';
if(j.authenticated){
el('integrations').innerHTML='Telegram: '+(j.telegram?'<span class=ok>connected</span>':'<span class=warn>not set up yet (shop still updates)</span>')+' · Facebook auto-sync: '+(j.facebookSync?'<span class=ok>on</span>':'off');
loadList();loadAuto()}
}
async function loadAuto(){
const r=await fetch('/api/auto-post/settings',{cache:'no-store'});if(!r.ok)return;const j=await r.json();
el('autoOn').checked=!!j.enabled;el('autoCap').value=j.cap;el('autoMin').value=j.minDiscount;
const lr=j.lastRun;
el('autoStatus').textContent=(j.enabled?'ON':'OFF')+' · up to '+j.cap+' per scan'+(j.minDiscount>0?' · at least '+j.minDiscount+'% off':' · no minimum % off')+(lr?' · last run '+new Date(lr.at).toLocaleString()+': '+lr.posted+' posted'+(lr.failed?', '+lr.failed+' failed':''):' · no runs yet')+(j.secretSet?'':' · scanner hookup not finished yet')
}
async function saveAuto(){
const r=await fetch('/api/auto-post/settings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({enabled:el('autoOn').checked,cap:Number(el('autoCap').value)||5,minDiscount:Number(el('autoMin').value)||0})});
msg(r.ok?'✓ Auto-post settings saved.':'Could not save the auto-post settings.',!r.ok);await loadAuto()
}
el('autoSave').onclick=saveAuto;el('autoOn').onchange=saveAuto;
el('autoPreview').onclick=async()=>{
el('autoPreviewOut').textContent='Checking the latest scan…';
const r=await fetch('/api/auto-post',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({dryRun:true})});const j=await r.json();
if(!r.ok){el('autoPreviewOut').textContent=j.error||'Could not preview.';return}
el('autoPreviewOut').innerHTML=(j.wouldPost||[]).map(x=>'<details class="more"><summary>'+esc(String(x.title).slice(0,70))+' · $'+Number(x.price).toFixed(2)+(x.discountPercent?' · '+x.discountPercent+'% off':'')+'</summary><pre style="white-space:pre-wrap;font:inherit">'+esc(x.caption)+'</pre></details>').join('')||'Nothing new would post right now.'
};
async function loadList(){
const j=await (await fetch('/api/posted',{cache:'no-store'})).json();
el('items').innerHTML=(j.deals||[]).slice(0,25).map(d=>'<div class="item">'+(d.imageUrl?'<img src="'+esc(d.imageUrl)+'" alt="">':'')+'<div style="flex:1;min-width:0"><div>'+esc(String(d.title).slice(0,70))+'</div><div class="muted">'+esc(d.store||'')+(d.price?' · $'+Number(d.price).toFixed(2):'')+(d.couponCode?' · code '+esc(d.couponCode):'')+' · '+new Date(d.postedAt).toLocaleDateString()+(d.source==='facebook'?' · from Facebook':'')+(d.telegramStatus==='sent'?' · sent to Telegram':'')+'</div></div><button class="secondary" data-remove="'+esc(d.id)+'">Remove</button></div>').join('')||'Nothing posted yet.'}
el('signin').onclick=async()=>{
const secret=el('secret').value;el('secret').value='';
const r=await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({secret})});
msg(r.ok?'Signed in.':'Sign-in failed.',!r.ok);
await refresh()
};
el('save').onclick=async()=>{
if(!/^https:\\/\\//.test(el('link').value.trim())||!el('title').value.trim()){msg('Add the product link (https://…) and a title.',true);return}
el('save').disabled=true;
try{
const img=el('imageUrl').value.trim();
const r=await fetch('/api/posted',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({asin:currentAsin&&el('link').value.toUpperCase().includes(currentAsin)?currentAsin:null,link:el('link').value.trim(),title:el('title').value,price:Number(el('price').value)||null,wasPrice:Number(el('wasPrice').value)||null,couponCode:el('coupon').value,note:el('note').value,imageUrl:img,imageConfirmed:!!img,conditionLabel:el('condition').value||null,prime:el('prime').checked,caption:el('caption').value,sendTelegram:el('sendTg').checked})});
const j=await r.json();
if(!r.ok){msg(j.error||'Could not save.',true);return}
const t=j.telegram?.status;
clearForm();
msg((j.alreadyPosted?'This deal is already in the follower shop — not added again.':'✅ Added to the follower shop.')+(t==='sent'?' ✓ Sent to Telegram.':t==='already_sent'?' Telegram was already sent earlier, not sent again.':t==='not_configured'?' Telegram is not set up yet.':t==='failed'?' Telegram send failed: '+(j.telegram.error||''):'')+' Ready for your next deal — form cleared!',t==='failed');
el('link').focus();
loadList()
}finally{el('save').disabled=false}
};
el('items').onclick=async e=>{
const b=e.target.closest('[data-remove]');
if(!b)return;
await fetch('/api/posted',{method:'DELETE',headers:{'content-type':'application/json'},body:JSON.stringify({id:b.dataset.remove})});
loadList()
};
el('test').onclick=async()=>{
const r=await fetch('/api/telegram/test',{method:'POST'});
const j=await r.json();
msg(j.ok?'✓ Test message sent to Telegram.':'Telegram test failed: '+(j.error||'not set up'),!j.ok)
};
el('logout').onclick=async()=>{
await fetch('/api/logout',{method:'POST'});
await refresh()
};
refresh();
<\/script></html>`;
export default {async scheduled(event,env,ctx){ctx.waitUntil(dispatchAmazonScan(env).catch(e=>console.error('Scan timer error',e)));if(shouldDispatchCommunityScan(event))ctx.waitUntil(dispatchCommunityScan(env).catch(e=>console.error('Community leads timer error',e)));ctx.waitUntil(autoPostFallback(env).then(r=>{if(r&&r.status==='done')console.log('Auto-post (cron fallback)',JSON.stringify({posted:r.posted.length,failed:r.failed.length}))}).catch(e=>console.error('Auto-post fallback error',e&&e.name)));ctx.waitUntil(syncFacebook(env).then(r=>{if(r.status!=='not_configured')console.log('Facebook sync',JSON.stringify(r))}).catch(e=>console.error('Facebook sync error',e&&e.name)))},
async fetch(request,env,ctx){
 try{
  const u=new URL(request.url),path=u.pathname;
  if(!env.DB||!env.PUBLISH_SECRET)return json({error:'Worker setup incomplete: DB and PUBLISH_SECRET required'},503);
  if(path==='/'&&request.method==='GET')return new Response(adminPage,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https: data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'referrer-policy':'no-referrer'}});
  if(path==='/api/deals'&&request.method==='GET'){
   const {results}=await env.DB.prepare("SELECT asin,title,price,affiliate_url AS url,image_url AS imageUrl,source,verified_at AS checkedAt FROM deals WHERE status='published' ORDER BY verified_at DESC LIMIT 500").all();
   return json({format:'daily-drops-publisher-v1',deals:results.map(x=>({...x,retailer:'Amazon',category:'Other',keyword:'Owner verified',discountPercent:0}))},200,cors);
  }
  if(path==='/api/catalog'&&request.method==='GET'){
   const {results}=await env.DB.prepare("SELECT asin,title,price,affiliate_url AS url,image_url AS imageUrl,source,status,verified_at AS checkedAt FROM deals ORDER BY updated_at DESC LIMIT 1000").all();
   return json({format:'daily-drops-publisher-v1',deals:results.map(x=>({...x,retailer:'Amazon',category:'Other',keyword:'Owner verified',discountPercent:0}))},200,cors);
  }
  if(path==='/api/og'&&request.method==='GET')return await ogLookup(request,u,ctx);
  if(path==='/api/health'&&request.method==='GET'){
   try{await env.DB.prepare('SELECT asin FROM deals LIMIT 1').first();return json({ok:true,database:'connected',version:'publisher-v2'},200,cors)}
   catch{return json({ok:false,database:'unavailable'},503,cors)}
  }
  if(path==='/api/session'&&request.method==='GET'){const ok=await authorized(request,env);return json(ok?{authenticated:true,telegram:!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID),facebookSync:!!(env.FB_PAGE_ID&&env.FB_PAGE_TOKEN)}:{authenticated:false})}
  if(path==='/posted'&&request.method==='GET')return new Response(postedPage,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https: data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'referrer-policy':'no-referrer'}});
  if(path==='/api/posted'&&request.method==='GET')return json({format:'daily-drops-posted-v1',deals:await listPosted(env),telegramAuto:await listAutoSent(env).catch(()=>[])},200,cors);
  if(path==='/api/posted'&&(request.method==='POST'||request.method==='DELETE')){
   if(!originOK(request)||!(await authorized(request,env)))return json({error:'Sign in on the private Posted page first'},403);
   const d=await request.json().catch(()=>({}));
   if(request.method==='DELETE'){const id=String(d.id||d.asin||'');if(!/^(?:[A-Z0-9]{10}|wm:\d{5,}|u:[^\s]{3,220})$/.test(id))return json({error:'Invalid id'},400);await ensurePostedTables(env);await env.DB.prepare('DELETE FROM shop_posts WHERE id=?').bind(id).run();return json({ok:true,id,removed:true})}
   const res=await recordPosted(env,{...d,source:'dashboard'},{sendTelegram:d.sendTelegram!==false,resend:d.resend===true});
   return res.error?json({error:res.error},400):json(res);
  }
  if(path==='/api/auto-post'&&request.method==='POST'){
   // Scanner workflow (Bearer AUTO_POST_SECRET) posts new deals; a signed-in session may only preview (dry run).
   const bearer=(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
   const viaSecret=!!(env.AUTO_POST_SECRET&&bearer&&equal(bearer,env.AUTO_POST_SECRET));
   const viaSession=!viaSecret&&originOK(request)&&await authorized(request,env);
   if(!viaSecret&&!viaSession)return json({error:'Not allowed'},403);
   const text=await request.text();if(text.length>AUTO_MAX_BODY)return json({error:'Too large'},413);
   let d={};try{d=text?JSON.parse(text):{}}catch{return json({error:'Invalid JSON'},400)}
   let deals=Array.isArray(d.deals)?d.deals:null,updated=String(d.updated||'').slice(0,60);
   if(!deals){const feed=await fetchScannerFeed();deals=feed.deals;updated=feed.updated}
   const res=await runAutoPost(env,{deals,scanUpdated:updated,source:viaSecret?'scanner':'preview',dryRun:viaSession||d.dryRun===true,force:viaSecret&&d.force===true});
   return json(res);
  }
  if(path==='/api/auto-post/settings'&&(request.method==='GET'||request.method==='POST')){
   if(!(request.method==='GET'||originOK(request))||!(await authorized(request,env)))return json({error:'Sign in first'},403);
   let s2;
   if(request.method==='POST'){const d=await request.json().catch(()=>({}));await saveAutoSettings(env,d)}
   s2=await getAutoSettings(env);
   return json({enabled:s2.enabled,cap:s2.cap,minDiscount:s2.minDiscount,lastRun:s2.lastRun,telegram:!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID),secretSet:!!env.AUTO_POST_SECRET});
  }
  if(path==='/api/telegram/test'&&request.method==='POST'){
   if(!originOK(request)||!(await authorized(request,env)))return json({error:'Sign in first'},403);
   if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)return json({ok:false,error:'TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are not set yet'});
   const r=await telegramCall(env,'sendMessage',{chat_id:String(env.TELEGRAM_CHAT_ID).trim(),text:'✅ Daily Drops with Heather is connected. New deals will appear here.'}).catch(e=>({ok:false,error:String(e&&e.name)}));
   return json({ok:r.ok,error:r.ok?undefined:r.error});
  }
  if(path==='/api/login'&&request.method==='POST'){
   if(!originOK(request))return json({error:'Origin rejected'},403);
   const d=await request.json().catch(()=>({}));
   if(!equal(d.secret,env.PUBLISH_SECRET))return json({error:'Invalid credentials'},401);
   const expires=String(Date.now()+8*3600000),sig=await signature(env.PUBLISH_SECRET,expires);
   return json({ok:true},200,{'set-cookie':'dd_session='+expires+'.'+sig+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800'});
  }
  if(path==='/api/logout'&&request.method==='POST'){
   if(!originOK(request))return json({error:'Origin rejected'},403);
   return json({ok:true},200,{'set-cookie':'dd_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'});
  }
  if(path==='/api/deals'&&request.method==='POST'){
   if(!originOK(request)||!(await authorized(request,env)))return json({error:'Sign in on the private publisher page first'},403);
   const d=await request.json().catch(()=>({})),asin=String(d.asin||'').trim().toUpperCase(),title=String(d.title||'').trim(),price=Number(d.price),status=d.status;
   if(!/^[A-Z0-9]{10}$/.test(asin)||!title||title.length>220||!Number.isFinite(price)||price<=0||price>100000||!['published','saved','pass'].includes(status))return json({error:'Invalid product, price, or decision'},400);
   const now=new Date().toISOString(),url='https://www.amazon.com/dp/'+asin+'?tag='+AFFILIATE_TAG,official=await findProductImage(asin,env),imageUrl=official||(d.imageConfirmed===true?communityImage(d.imageUrl):'');
   await env.DB.prepare("INSERT INTO deals (asin,title,price,affiliate_url,image_url,source,status,verified_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(asin) DO UPDATE SET title=excluded.title,price=excluded.price,affiliate_url=excluded.affiliate_url,image_url=COALESCE(excluded.image_url,deals.image_url),status=excluded.status,verified_at=excluded.verified_at,updated_at=excluded.updated_at").bind(asin,title,Math.round(price*100)/100,url,imageUrl||null,'Owner verified community lead',status,now,now).run();
   return json({ok:true,asin,status,imageFound:!!imageUrl,imageSource:official?'Amazon scanner':imageUrl?'Verified community photo':'none'});
  }
  return json({error:'Not found'},404);
 }catch(e){console.error('Publisher error',e);return json({error:'Publisher temporarily unavailable'},500)}
}};
/*TELEGRAM-POST-START*/
// ---------------------------------------------------------------------------
// Telegram-only caption (GB-20): short, like the big deal channels. Few lines,
// no hashtags, no long disclosure (#ad covers the post). Facebook / Copy-post
// captions keep using buildDealCaption above and are unchanged.
//   🚨 77% OFF 🔥 PRICE DROP      (>=60% off)
//   🔥 55% OFF                    (40-59% off)
//   🔥                            (<40% / unknown, only for a price-drop or lowest-price flag)
//   Short product name            (6-8 words)
//   $29.99 (Reg. $129.99)
//   🏷 USE CODE: X                (if any)
//   ✂️ one deal note              (if any)
//
//   link #ad
// ---------------------------------------------------------------------------
function telegramDiscountPct(d){
 d=d||{};const p=Number(d.price),w=Number(captionWasPrice(d));
 if(p>0&&w>p){const pct=Math.round((1-p/w)*100);if(pct>=1&&pct<=99)return pct}
 for(const k of ['discountPercent','discountPct','pctOff','percentOff']){const n=Number(d[k]);if(Number.isFinite(n)&&n>=1&&n<=99)return Math.round(n)}
 for(const k of ['caption','note','description']){const m=String(d[k]||'').match(/(\d{1,2})\s*%\s*off/i);if(m){const n=Number(m[1]);if(n>=1&&n<=99)return n}}
 return null;
}
function telegramHotFlag(d){
 d=d||{};
 if(d.priceDrop===true||d.newObservedLow===true||d.lowestPrice===true)return true;
 if(/observed_(?:reduction|low)|new_low/i.test(String(d.priceEvidence||'')))return true;
 const p=Number(d.price),prev=Number(d.previousPrice);if(p>0&&prev>p)return true;
 return /\bprice drop|lowest (?:price|ever)|\brecord low\b/i.test([d.caption,d.note,d.description].map(x=>String(x||'')).join(' '));
}
function telegramHook(d){
 const pct=telegramDiscountPct(d);
 if(pct!==null&&pct>=60)return '🚨 '+pct+'% OFF 🔥 PRICE DROP';
 if(pct!==null&&pct>=40)return '🔥 '+pct+'% OFF';
 return telegramHotFlag(d)?'🔥':'';
}
// Spec words that start a list of features rather than the product name.
const TG_SPEC_WORDS=/^(?:with|w\/|for|includes?|featuring|features?)\b/i;
function telegramShortName(title,maxWords=8){
 let t=captionShortTitle(String(title||''),400).replace(/…$/,'');
 t=t.replace(/\s*\([^)]*\)/g,' ').replace(/\s*\[[^\]]*\]\s*/g,' ').replace(/\s+/g,' ').trim();
 // Cut at the first comma, colon, semicolon or sentence end.
 let cut=t.search(/\s*[,;:]\s*|\.\s|\.$/);
 // Dash: keep the part after it when the part before is short ("Blink Outdoor 4 – Wireless smart security camera").
 const dash=t.search(/\s+[–—-]\s+/);
 if(dash>=0&&(cut<0||dash<cut)){
  const left=t.slice(0,dash).trim(),right=t.slice(dash).replace(/^\s+[–—-]\s+/,'');
  if(left.split(/\s+/).length<=5&&!TG_SPEC_WORDS.test(right))t=left+' '+right;
  else t=left;
  cut=t.search(/\s*[,;:]\s*|\.\s|\.$/);
 }
 if(cut>=0)t=t.slice(0,cut);
 t=t.replace(/\s+[–—-]\s+/g,' ').replace(/[\s\-–—:,;.!|]+$/,'').replace(/\s+/g,' ').trim();
 const words=t.split(' ').filter(Boolean);
 if(words.length>maxWords)t=words.slice(0,maxWords).join(' ').replace(/[\s\-–—:,;.!|]+$/,'');
 return t;
}
function telegramPriceLine(d){
 d=d||{};const price=captionDealPrice(d.price);if(!price)return '';
 const was=Number(captionWasPrice(d));
 return price+(was>Number(d.price)?' (Reg. '+captionRegPrice(was)+')':'');
}
function telegramNoteLine(d,code){
 const notes=captionDealNotes(d,code).filter(n=>!(code&&/USE CODE/i.test(n)));
 if(notes.length)return notes[0];
 if(!code&&captionClipCoupon(d))return '✂️ Clip the coupon on the page';
 return '';
}
// Plain-text Telegram caption (not escaped).
function buildTelegramPost(d,link){
 d=d||{};const lines=[];
 const url=captionLink(d,link);
 const code=captionCleanCode(d.couponCode||d.coupon)||captionCodeFromText(d);
 const hook=telegramHook(d);if(hook)lines.push(hook);
 const name=telegramShortName(d.title);if(name)lines.push(name);
 const price=telegramPriceLine(d);if(price)lines.push(price);
 if(code)lines.push('🏷 USE CODE: '+code);
 const note=telegramNoteLine(d,code);if(note)lines.push(note);
 lines.push('',(url+' #ad').trim());
 return lines.join('\n');
}
/*TELEGRAM-POST-END*/
