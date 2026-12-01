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
 module.exports={AFFILIATE_TAG,WALMART_IMPACT,amazonAffiliateUrl,walmartAffiliateUrl,affiliateUrl,stampAffiliateAnchors,rootHost,isAmazonShortHost,isWalmartShortHost,isAmazonHost,isWalmartHost,normalizeRetailerLink,isSavableRetailerLink,savedRetailerLinkMessage};
}
