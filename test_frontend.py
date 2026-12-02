"""Fast static smoke checks for public shop and private research UI.
No third-party dependencies; run before publishing site data.
"""
from html.parser import HTMLParser
from pathlib import Path
import re
import unittest

ROOT=Path(__file__).resolve().parent
class Elements(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids=set()
        self.links=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if 'id' in a:
            if a['id'] in self.ids: raise AssertionError('Duplicate element id: '+a['id'])
            self.ids.add(a['id'])
        if tag=='a': self.links.append(a.get('href',''))

def parse(name):
    text=(ROOT/name).read_text(encoding='utf-8')
    elements=Elements()
    elements.feed(text)
    return text,elements

class FrontendSmoke(unittest.TestCase):
    def test_shop_buttons_have_handlers(self):
        html,el=parse('shop.html')
        for name in ('search','category','sort','refresh','savePreferences','shareShop','installApp','preferences','status','results','featuredResults'):
            self.assertIn(name,el.ids)
        for name in ('refresh','savePreferences','shareShop','installApp'):
            self.assertIn("$('"+name+"').addEventListener",html)
        self.assertIn('data-pref',html)
        self.assertIn('amazon-deals.json',html)
        self.assertIn('featured-finds.json',html)
    def test_shop_affiliate_and_product_validation(self):
        html,_=parse('shop.html')
        self.assertIn('affiliate-links.js',html)
        self.assertIn('dealstoday0b3-20',(ROOT/'affiliate-links.js').read_text())
        self.assertIn('validAsin(d.asin)',html)
        self.assertIn("d.retailer==='Amazon'",html)
        self.assertIn('rel="sponsored noopener noreferrer"',html)
        self.assertIn('As an Amazon Associate',html)
    def test_app_files(self):
        html,_=parse('shop.html')
        self.assertIn('manifest.webmanifest',html)
        self.assertIn('shop-sw.js',html)
        for name in ('manifest.webmanifest','app-icon.svg','shop-sw.js'):
            self.assertTrue((ROOT/name).is_file())
    def test_dashboard_navigation_and_queue(self):
        html,el=parse('index.html')
        for name in ('tab-posting','panel-posting','postingResults','postingCount','copyShopLink','copyShopStatus','tab-deals','tab-history','tab-walmart'):
            self.assertIn(name,el.ids)
        for action in ('caption','comment','graphic','remove'):
            self.assertIn("data-post-action=\""+action+"\"",html)
        self.assertIn('function renderPostingQueue()',html)
        self.assertIn("selectTab('posting')",html)
        self.assertIn('postingLinkFor',html)
        self.assertIn('./shop.html',html)
        self.assertIn("'posting','watch','history','walmart'",html)
        self.assertIn('data-price-history',html)
        self.assertIn('function compactCard(',html)
        self.assertIn('function compactReview(',html)
        self.assertIn('id="newOnly"',html)
        self.assertIn('id="showAllScanned"',html)
        self.assertIn('amazon-all-products.json',html)
        self.assertIn("candidateAsins.has(String(d.asin))",html)
        self.assertIn("name='deals';$('newOnly').checked=true",html)
        self.assertIn('amazon-discovery-archive.json',html)
    def test_dashboard_quick_deal_finds(self):
        html,el=parse('index.html')
        self.assertIn('quickFinds',el.ids)
        for mode in ('best','drops','lows','clearance','deep','under15','essentials','gifts','used'):
            self.assertIn('data-quick="'+mode+'"',html)
            self.assertIn(mode+':{label:',html)
        # History-window labels must come from tracked price points, never from list prices.
        self.assertIn("e.windowDays=days>=365?365:days>=90?90:days>=30?30:0",html)
        self.assertIn('used prices are never new-item history lows',html)
        self.assertIn("'p_8:'+pct+'-99'",html)
        self.assertIn('special_offers:Clearance',html)
        self.assertIn('function communityPostingItems()',html)
        self.assertIn('Pass / Remove',html)
        self.assertIn('data/deals.json',html)
        self.assertIn('Paste exact Amazon or Walmart link',html)
        self.assertIn('function applyCardProductLink(',html)
        self.assertIn('Save link',html)
        self.assertIn('walmrt.us',html)
        self.assertIn('Please paste an Amazon or Walmart link',html)
        self.assertIn('isSavableRetailerLink',html)

    def test_public_shop_excludes_admin_controls(self):
        html,_=parse('shop.html')
        self.assertNotIn('DATABASE_URL',html)
        self.assertNotIn('JUDGMENT_KEY',html)
        self.assertNotIn('data-judgment=',html)
        self.assertNotIn('postingResults',html)


    def test_manual_deal_form_clears_after_submit(self):
        html,el=parse('index.html')
        for name in ('fbAdd','fbLink','fbTitle','fbPrice','fbWas','fbCoupon','fbNote','fbImage','fbGo','fbClear','fbMsg','fbFill'):
            self.assertIn(name,el.ids)
        self.assertIn('function clearFbForm(',html)
        self.assertIn("for(const id of ['fbLink','fbTitle','fbPrice','fbWas','fbCoupon','fbNote','fbImage'])",html)
        self.assertIn('Ready for your next deal — form cleared!',html)
        self.assertIn('More options (optional)',html)
        self.assertIn("id=\"fbClear\"",html)
        # Successful open clears the form; validation and blocked pop-ups keep the details.
        go=html[html.find("$('fbGo').addEventListener"):html.find("function postFacts")]
        self.assertIn("Add the product link and a title first.",go)
        self.assertLess(go.find("Add the product link and a title first."),go.find('clearFbForm()'))
        self.assertIn('Allow pop-ups for this site',go)
        self.assertLess(go.find('Allow pop-ups'),go.find('clearFbForm()'))
        self.assertIn('window.open(u.href',go)
        self.assertGreater(go.find('clearFbForm()'),go.find('window.open(u.href'))


    def test_deal_button_stays_on_deals_page(self):
        html,el=parse('index.html')
        self.assertIn('dealToast',el.ids)
        self.assertIn('dealToastUndo',el.ids)
        self.assertIn('dealToastView',el.ids)
        self.assertIn('function showMovedToast(',html)
        self.assertIn('function isClearedFromReview(',html)
        self.assertIn('Moved to Ready to Post',html)
        save=html[html.find('function saveJudgment('):html.find('function handleJudgmentClick(')]
        self.assertIn("choice==='deal'",save)
        self.assertIn('showMovedToast',save)
        self.assertNotIn("selectTab('posting')",save)
        self.assertIn('window.scrollTo(0,y)',save)
        # Picked deals leave the Deals (and Used) review lists.
        render=html[html.find('function render()'):html.find('function renderWalmartProducts(')]
        self.assertIn('!isClearedFromReview(d.asin)',render)
        used=html[html.find('function renderUsed()'):html.find("function usedLinks(")]
        self.assertIn('!isClearedFromReview(d.asin)',used)
        # Opening Ready to Post is opt-in from the toast, not automatic.
        self.assertIn("$('dealToastView').addEventListener",html)
        view=html[html.find("$('dealToastView').addEventListener"):html.find("$('dealToastView').addEventListener")+220]
        self.assertIn("selectTab('posting')",view)

    def test_shop_stays_simple_for_followers(self):
        html,el=parse('shop.html')
        self.assertIn('search',el.ids)
        self.assertIn('coupon-hint',html)
        self.assertIn('Tap to copy code',html)
        self.assertNotIn('function clearFbForm(',html)
        self.assertNotIn('data-judgment=',html)

    def test_leads_tab_paste_link_syncs_with_ready_to_post(self):
        html,el=parse('index.html')
        self.assertIn('leaditems',el.ids)
        self.assertIn('function productLinkBoxHtml(',html)
        self.assertIn('function syncSavedProductLinkViews(',html)
        self.assertIn('function applyCardProductLink(',html)
        render=html[html.find('function renderLeads('):html.find('// Community lead photo fallback')]
        self.assertIn('productLinkBoxHtml(',render)
        self.assertIn('data-post-kind="community"',render)
        self.assertIn('data-post-key=',render)
        self.assertIn('communityDealLink(',render)
        self.assertIn('hasExactPostLink(',render)
        self.assertIn('readCommunityDraft(',render)
        self.assertIn('data-lead-open',render)
        self.assertIn("Last updated '+date(leadsUpdated)",html)
        apply=html[html.find('function applyCardProductLink('):html.find('function communityDealLink(')]
        self.assertIn('syncSavedProductLinkViews()',apply)
        self.assertNotIn("selectTab('posting')",apply)
        self.assertIn('window.scrollTo(0,y)',apply)
        self.assertIn('Link saved — added to Ready to Post',apply)
        self.assertIn('Saved & sent to Ready to Post',apply)
        posting=html[html.find('function communityPostingItems()'):html.find('function renderPostingQueue()')]
        self.assertIn("if(!isSavableProductLink(String(draft.customLink||'').trim()))continue",posting)
        self.assertNotIn('Community finds appear here automatically',html)
        self.assertNotIn('They also appear automatically in Ready to Post',html)
        self.assertIn('you saved a product link for on the Leads tab',html)
        sync=html[html.find('function syncSavedProductLinkViews('):html.find('function applyCardProductLink(')]
        self.assertIn('renderPostingQueue()',sync)
        self.assertIn('renderLeads()',sync)
        # Saving from Leads must not wipe an existing Ready to Post caption.
        self.assertIn('else if(draft.customCaption)patch.customCaption=replaceCaptionLink(draft.customCaption,tagged)',html)
        self.assertIn("$('leaditems').addEventListener('click',e=>{const btn=e.target.closest('[data-post-action]')",html)
        self.assertIn("action==='savelink'",html[html.find("$('leaditems').addEventListener('click',e=>{const btn=e.target.closest('[data-post-action]')"):])
        self.assertIn("$('leaditems').addEventListener('keydown'",html)
        self.assertIn("$('leaditems').addEventListener('change'",html)
        # Ready to Post paste box remains in place.
        self.assertIn("$('postingResults').addEventListener('click'",html)
        self.assertIn("data-post-action=\"savelink\"",html)
        shop,_=parse('shop.html')
        self.assertNotIn('function applyCardProductLink(',shop)
        self.assertNotIn('function renderLeads(',shop)

    def test_post_everywhere_and_compact_cards(self):
        html,el=parse('index.html')
        card=html[html.find('function postingCardHtml('):html.find('function renderPostingQueue(')]
        self.assertIn('data-post-action="everywhere"',card)
        self.assertIn('Post everywhere',card)
        for action in ('caption','posted','remove','comment'):
            self.assertIn('data-post-action="'+action+'"',card)
        self.assertIn('post-actions2',card)
        self.assertIn('data-posted-slot',card)
        self.assertIn('✓ Posted',html)
        handler=html[html.find("if(btn.dataset.postAction==='everywhere')"):html.find("if(btn.dataset.postAction==='posted')")]
        self.assertIn('copyText(',handler)            # copies the caption
        self.assertIn('window.open(',handler)         # opens the private confirm page
        self.assertIn('postedPageUrl(',handler)
        self.assertIn('setLocallyPosted(kind,key,true)',handler)
        self.assertIn('Caption copied & shop page opened — paste to Facebook!',handler)
        self.assertNotIn('api.telegram.org',html)
        box=html[html.find('function productLinkBoxHtml('):html.find('function syncSavedProductLinkViews(')]
        self.assertIn("'Direct link'",box);self.assertIn('Saved & sent to Ready to Post',box)            # compact badge when a direct link exists
        self.assertIn('data-post-action="changelink"',box)
        self.assertIn('Paste exact Amazon or Walmart link',box)  # full box only when needed

    def test_ready_to_post_coupon_tap_to_copy(self):
        html,_=parse('index.html')
        self.assertIn('function couponCopyHtml(',html)
        self.assertIn('✂ Tap to copy code',html)
        self.assertIn('data-post-action="copycoupon"',html)
        self.assertIn("data-coupon-slot",html)
        self.assertIn("postAction==='copycoupon'",html)
        shop,_=parse('shop.html')
        self.assertIn('✂ Tap to copy code',shop)
        self.assertIn('Copy blocked',shop)

    def test_new_last_hour_and_watch_first_on_deals_and_leads(self):
        html,el=parse('index.html')
        for name in ('newHourDeals','newHourLeads'):
            self.assertIn(name,el.ids)
        self.assertIn('New (last hour)',html)
        self.assertIn('function isNewLastHour(',html)
        self.assertIn("'firstSeenAt'",html);self.assertIn("'firstSeen'",html)
        render=html[html.find('function render(){'):html.find('$(\'sort\').addEventListener')]
        self.assertIn('isNewLastHour(d,nowMs)',render)
        self.assertIn('watchFirst(filtered,watchReason)',render)
        self.assertIn('data-new-hour-off',render)
        self.assertIn('Nothing new in the last hour',render)
        leads=html[html.find('function renderLeads('):html.find('// Community lead photo fallback')]
        self.assertIn('isNewLastHour(d,nowMs)',leads)
        self.assertIn('watchFirst(',leads)
        self.assertIn('leadWatchReason',leads)
        self.assertIn('👁 Watched',leads)
        self.assertIn('Nothing new in the last hour',leads)
        self.assertIn('data-new-hour-off',leads)
        # earlier rules stay: leads only reach Ready to Post after a link is saved; DealNews stays out
        posting=html[html.find('function communityPostingItems()'):html.find('function renderPostingQueue()')]
        self.assertIn("if(!isSavableProductLink(String(draft.customLink||'').trim()))continue",posting)
        self.assertNotIn('dealnews.com',html)

if __name__=='__main__':unittest.main()
