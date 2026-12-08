// Shared Amazon / Walmart outgoing-link helpers for the dashboard and the follower shop.
// Amazon Associates tag is already in use across the project. Do not change it here
// without updating the Worker and the publisher as well.
const AFFILIATE_TAG='dealstoday0b3-20';

// Walmart / Impact deep links use:
//   https://goto.walmart.com/c/<AccountID>/<AdID>/<CampaignID>?u=<encoded walmart url>
// Official docs: https://help.impact.com/partner/.../create-a-deep-link-for-an-ad
// Leave these blank until Heather pastes the three IDs from an existing Walmart
// tracking link in Impact (see comments below). Never invent IDs — untagged
// Walmart URLs are returned unchanged when any ID is missing.
// Where to find them: sign in at impact.com → the Walmart program → Links / Create Link.
// Open (or create) a tracking link. The path is /c/{Account ID}/{Ad ID}/{Campaign ID}.
// Account ID is also shown on the Impact account/profile. Campaign ID is the Walmart
// campaign (sometimes called Program ID). Ad ID is the specific ad used for the link.
const WALMART_IMPACT={accountId:'',adId:'',campaignId:''};

// Wayfair affiliate (placeholder, like WALMART_IMPACT). Nothing is set up for Wayfair yet,
// so every Wayfair link stays plain. To turn it on later, paste Heather's Wayfair tracking
// link prefix here, for example the Impact deep-link form
//   https://<wayfair-tracking-domain>/c/<AccountID>/<AdID>/<CampaignID>?u=
// The Wayfair page address is added to the end, URL-encoded. Leave blank = no change.
const WAYFAIR_AFFILIATE={linkPrefix:''};

function isWayfairHost(host){const h=rootHost(host);return h==='wayfair.com'||h.endsWith('.wayfair.com')}
function wayfairAffiliateUrl(value){
 const raw=String(value||'').trim();
 const prefix=String((WAYFAIR_AFFILIATE&&WAYFAIR_AFFILIATE.linkPrefix)||'').trim();
 if(!prefix||!/^https:\/\//i.test(prefix))return raw;
 try{
  const u=new URL(raw);
  if(u.protocol!=='https:'||!isWayfairHost(u.hostname))return raw;
  return prefix+encodeURIComponent(u.href);
 }catch{}
 return raw;
}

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
  // Official creator / Impact short links already carry Heather's credit. Never unwrap or rewrite them.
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
 if(isWayfairHost(host))return wayfairAffiliateUrl(raw);
 if(asinHint)return amazonAffiliateUrl(raw,asinHint);
 return raw;
}

function isSavableRetailerLink(value){
 const raw=normalizeRetailerLink(value);
 if(!raw)return '';
 try{
  const host=new URL(raw).hostname.toLowerCase();
  if(isAmazonShortHost(host)||isWalmartShortHost(host))return affiliateUrl(raw);
  if(isAmazonHost(host)||isWalmartHost(host))return affiliateUrl(raw);
 }catch{}
 return '';
}

function savedRetailerLinkMessage(url){
 try{
  const host=new URL(url).hostname.toLowerCase();
  if(isWalmartHost(host))return '✓ Walmart link saved';
  if(isAmazonShortHost(host))return '✓ Amazon link saved';
  if(isAmazonHost(host))return '✓ Direct Amazon link saved with your tag';
 }catch{}
 return '✓ Link saved';
}

function stampAffiliateAnchors(root){
 if(typeof document==='undefined')return;
 const box=root||document;
 box.querySelectorAll('a[href]').forEach(a=>{
  const href=a.getAttribute('href');if(!href||!/^https?:/i.test(href))return;
  const next=affiliateUrl(href);
  if(next&&next!==href)a.setAttribute('href',next);
 });
}

if(typeof document!=='undefined'){
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>stampAffiliateAnchors());
 else stampAffiliateAnchors();
}
if(typeof module!=='undefined'&&module.exports){
 module.exports={AFFILIATE_TAG,WALMART_IMPACT,WAYFAIR_AFFILIATE,wayfairAffiliateUrl,isWayfairHost,amazonAffiliateUrl,walmartAffiliateUrl,affiliateUrl,stampAffiliateAnchors,rootHost,isAmazonShortHost,isWalmartShortHost,isAmazonHost,isWalmartHost,normalizeRetailerLink,isSavableRetailerLink,savedRetailerLinkMessage,buildDealCaption,captionShortTitle,captionHashtags,isLegacyCaption,readyCaption,captionDealNotes,captionCodeFromText};
}

// ---------------------------------------------------------------------------
// One caption format for every post (dashboard Copy post / Post everywhere /
// Ready to Post default caption + preview, Add a deal, shop "Share this find").
// The Cloudflare Worker keeps an identical copy between the CAPTION-BUILDER
// markers (tested for parity) because it is deployed as a single file.
//
//   🔥 Only $13.99 on Amazon (Reg. $37) Women’s Oversized Hoodies
//   🏷 USE CODE: EFLZISPU
//
//   👉 https://link.amazon/B04gUneaA #ad
//
//   #AmazonDeals #CouponCode #DealFinds #SaveMoney
// ---------------------------------------------------------------------------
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
if(typeof module!=='undefined'&&module.exports)Object.assign(module.exports,{buildTelegramPost,telegramHook,telegramShortName,telegramDiscountPct});
