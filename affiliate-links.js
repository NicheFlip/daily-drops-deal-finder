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
 module.exports={AFFILIATE_TAG,WALMART_IMPACT,amazonAffiliateUrl,walmartAffiliateUrl,affiliateUrl,stampAffiliateAnchors,rootHost,isAmazonShortHost,isWalmartShortHost,isAmazonHost,isWalmartHost,normalizeRetailerLink,isSavableRetailerLink,savedRetailerLinkMessage,buildDealCaption,captionShortTitle,captionHashtags,isLegacyCaption,readyCaption};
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
 t=t.replace(/\s*\+\s*w\/.*$/i,'').replace(/[\s\-–—:,|~*+&]+$/,'').replace(/!+$/,'').trim();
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
function buildDealCaption(d,link){
 d=d||{};const nl='\n';
 const url=captionLink(d,link);
 const store=captionStoreName(d,url);
 const price=captionDealPrice(d.price),was=captionWasPrice(d);
 const code=captionCleanCode(d.couponCode||d.coupon);
 const title=captionShortTitle(d.title);
 let head='🔥 ';
 if(price){head+='Only '+price+(store?' on '+store:'');if(was)head+=' (Reg. '+captionRegPrice(was)+')'}
 else head+='Deal alert'+(store?' on '+store:'');
 if(title)head+=' '+title;
 const lines=[head];
 if(code)lines.push('🏷 USE CODE: '+code);else if(captionClipCoupon(d))lines.push('🏷 Clip coupon on page');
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
