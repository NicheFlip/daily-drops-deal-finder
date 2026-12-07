"""Community RSS parser, affiliate tagging, dedupe, and Ready to Post routing."""
import json
import pathlib
import re
import unittest
from unittest.mock import patch

import scan

ROOT = pathlib.Path(__file__).resolve().parent
INDEX = (ROOT / 'index.html').read_text(encoding='utf-8')
FEEDS = json.loads((ROOT / 'feeds.json').read_text())

SLICK_XML = """<?xml version="1.0"?>
<rss version="2.0"><channel>
<item>
  <title>38-Pc Fisher-Price Wooden Flower Puzzle $7.30 at Walmart</title>
  <link>https://slickdeals.net/f/20387313-puzzle</link>
  <description>&lt;img src="https://static.slickdealscdn.com/attachment/1/pic.jpg?w=300" /&gt; Deal at Walmart.</description>
</item>
<item>
  <title>Firearm safe 50% off at Amazon</title>
  <link>https://slickdeals.net/f/guns</link>
  <description>Amazon firearm deal</description>
</item>
</channel></rss>
"""

DEALNEWS_XML = """<?xml version="1.0"?>
<rss version="2.0" xmlns:dn="https://www.dealnews.com/ns/rss/1.0.htm" xmlns:media="http://search.yahoo.com/mrss/">
<channel>
<item>
  <title>Artistro Paint Marker Set for $9 + free shipping w/ Prime</title>
  <link>https://www.dealnews.com/Artistro-Paint/22451675.html?iref=rss</link>
  <description>&lt;img src='https://d.dlnws.com/64599/pic.jpg?h=250' /&gt; This set is $9 at Amazon.</description>
  <dn:retailer>Amazon</dn:retailer>
  <dn:price currency="USD">9.45</dn:price>
  <media:content url="https://d.dlnws.com/64599/pic.jpg?h=250&amp;w=250" medium="image" />
</item>
<item>
  <title>Best Buy TV sale $200</title>
  <link>https://www.dealnews.com/tv.html</link>
  <description>A TV at Best Buy</description>
  <dn:retailer>Best Buy</dn:retailer>
  <dn:price>200</dn:price>
</item>
</channel></rss>
"""

TECH_XML = """<?xml version="1.0"?>
<rss version="2.0"><channel>
<item>
  <title>HPBS Jump Starter $34.99</title>
  <link>https://www.techbargains.com/deal/jump-starter</link>
  <description>Buy at Amazon: https://www.amazon.com/gp/product/B0G7YQGM2L/ref=ox_sc_act_image_1?smid=ANMGWO1K8OE8V&amp;th=1</description>
  <vendorname>Amazon</vendorname>
  <imagelink>https://www.techbargains.com/images/jump.webp?w=80</imagelink>
</item>
</channel></rss>
"""

HIP_XML = """<?xml version="1.0"?>
<rss version="2.0"><channel>
<item>
  <title>JLab Wireless Earbuds from $14.53 on Amazon</title>
  <link>https://hip2save.com/deals/jlab-wireless-headphones/</link>
  <description>Save an extra 15% when you use promo code JLAB15 at checkout!</description>
  <thumbnail-image>https://hip2save.com/wp-content/uploads/2026/11/JLab.jpg?resize=306,182</thumbnail-image>
</item>
<item>
  <title>Anthropologie Extra 60% Off Sale Items</title>
  <link>https://hip2save.com/deals/anthropologie-sale/</link>
  <description>In-store and online at Anthropologie.</description>
</item>
</channel></rss>
"""

BEN_XML = """<?xml version="1.0"?>
<rss version="2.0"><channel>
<item>
  <title>Solar Outdoor Light $24 at Walmart</title>
  <link>https://bensbargains.com/bargain/solar-light/#rss</link>
  <description>&lt;img src="//cdn.bensbargains.com/media/img/450/283159.webp" /&gt; Walmart clearance for $24. Skip https://www.walmart.com/plus and use https://www.walmart.com/ip/123456789.</description>
</item>
</channel></rss>
"""

ATOM_XML = """<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Kitchen towels 12-pack $8 at Amazon</title>
    <link href="https://example.com/atom-deal"/>
    <summary>Amazon deal on towels.</summary>
  </entry>
</feed>
"""


class AffiliateHelpers(unittest.TestCase):
    def test_amazon_tag_is_added_and_replaces_other_tags(self):
        url = scan.amazon_affiliate_url('https://www.amazon.com/dp/B0G7YQGM2L?tag=someoneelse-20&th=1')
        self.assertIn('tag=dealstoday0b3-20', url)
        self.assertNotIn('someoneelse-20', url)
        self.assertIn('th=1', url)
        self.assertTrue(url.startswith('https://'))

    def test_short_amazon_links_are_left_alone(self):
        self.assertEqual(scan.amazon_affiliate_url('https://amzn.to/abcd'), 'https://amzn.to/abcd')
        self.assertEqual(scan.amazon_affiliate_url('https://link.amazon/B0ABCDEF12'), 'https://link.amazon/B0ABCDEF12')

    def test_walmart_passthrough_until_impact_ids_exist(self):
        url = 'https://www.walmart.com/ip/123456789'
        self.assertEqual(scan.walmart_affiliate_url(url), url)
        self.assertEqual(scan.affiliate_url(url), url)

    def test_asin_and_product_url_from_gp_product_link(self):
        text = 'https://www.amazon.com/gp/product/B0G7YQGM2L/ref=ox?th=1'
        self.assertEqual(scan.extract_asin(text), 'B0G7YQGM2L')
        product = scan.extract_product_url(text)
        self.assertIn('/dp/B0G7YQGM2L', product)
        self.assertIn('tag=dealstoday0b3-20', product)


class FeedParsing(unittest.TestCase):
    def test_slickdeals_keeps_walmart_and_drops_blocked(self):
        leads = scan.parse_feed_items(SLICK_XML.encode(), 'Slickdeals Frontpage')
        self.assertEqual(len(leads), 1)
        self.assertEqual(leads[0]['retailer'], 'Walmart')
        self.assertEqual(leads[0]['price'], 7.3)
        self.assertTrue(leads[0]['imageUrl'].startswith('https://static.slickdealscdn.com/'))
        self.assertFalse(leads[0]['verified'])

    def test_dealnews_uses_namespaced_retailer_price_and_image(self):
        leads = scan.parse_feed_items(DEALNEWS_XML.encode(), 'DealNews')
        self.assertEqual(len(leads), 1)
        d = leads[0]
        self.assertEqual(d['retailer'], 'Amazon')
        self.assertEqual(d['price'], 9.45)
        self.assertTrue(d['imageUrl'].startswith('https://d.dlnws.com/'))
        self.assertEqual(d['source'], 'DealNews')

    def test_techbargains_extracts_tagged_amazon_product(self):
        leads = scan.parse_feed_items(TECH_XML.encode(), 'TechBargains')
        self.assertEqual(len(leads), 1)
        d = leads[0]
        self.assertEqual(d['asin'], 'B0G7YQGM2L')
        self.assertIn('tag=dealstoday0b3-20', d['productUrl'])
        self.assertEqual(d['retailer'], 'Amazon')
        self.assertEqual(d['price'], 34.99)
        self.assertTrue(d['imageUrl'].startswith('https://www.techbargains.com/images/'))

    def test_hip2save_coupon_and_non_amazon_filtered(self):
        leads = scan.parse_feed_items(HIP_XML.encode(), 'Hip2Save')
        self.assertEqual(len(leads), 1)
        self.assertEqual(leads[0]['couponCode'], 'JLAB15')
        self.assertEqual(leads[0]['price'], 14.53)
        self.assertIn('JLab.jpg', leads[0]['imageUrl'])

    def test_bens_prefers_walmart_product_over_plus_and_https_image(self):
        leads = scan.parse_feed_items(BEN_XML.encode(), "Ben's Bargains")
        self.assertEqual(len(leads), 1)
        self.assertEqual(leads[0]['retailer'], 'Walmart')
        self.assertEqual(leads[0]['productUrl'], 'https://www.walmart.com/ip/123456789')
        self.assertTrue(leads[0]['imageUrl'].startswith('https://cdn.bensbargains.com/'))

    def test_atom_and_partner_other_retailer(self):
        leads = scan.parse_feed_items(ATOM_XML.encode(), 'Sales-Aholic', is_partner=False)
        self.assertEqual(len(leads), 1)
        other = """<?xml version="1.0"?><rss><channel><item>
          <title>Target clearance towels $4</title>
          <link>https://sales-aholic.com/deals/towels</link>
          <description>In store at Target. clearance</description>
        </item></channel></rss>"""
        partner = scan.parse_feed_items(other.encode(), 'Sales-Aholic', is_partner=True)
        self.assertEqual(partner[0]['retailer'], 'Other / verify')
        generic = scan.parse_feed_items(other.replace('clearance', 'weekly ad').encode(), 'Random Feed', is_partner=False)
        self.assertEqual(generic, [])

    def test_one_bad_feed_does_not_drop_others(self):
        previous = []
        good = scan.parse_feed_items(TECH_XML.encode(), 'TechBargains')
        # garbage bytes are ignored by parse_feed_items
        self.assertEqual(scan.parse_feed_items(b'<not-xml', 'Broken'), [])
        merged = scan.merge_leads(previous, good)
        self.assertEqual(len(merged), 1)

    def test_dedupe_prefers_richer_record_and_keeps_first_seen(self):
        older = {
            'title': 'Jump Starter',
            'url': 'https://slickdeals.net/f/jump',
            'source': 'Slickdeals Frontpage',
            'retailer': 'Amazon',
            'firstSeen': '2026-11-01T00:00:00+00:00',
            'lastSeen': '2026-11-01T00:00:00+00:00',
            'imageUrl': '',
            'verified': False,
            'notes': 'Deal lead only. Verify retailer price and coupon terms.',
        }
        richer = scan.parse_feed_items(TECH_XML.encode(), 'TechBargains')[0]
        richer['firstSeen'] = '2026-11-30T00:00:00+00:00'
        richer['lastSeen'] = '2026-11-30T00:00:00+00:00'
        # Same ASIN on a later source should merge into one lead.
        older['asin'] = 'B0G7YQGM2L'
        merged = scan.merge_leads([older], [richer])
        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]['firstSeen'], '2026-11-01T00:00:00+00:00')
        self.assertEqual(merged[0]['asin'], 'B0G7YQGM2L')
        self.assertIn('tag=dealstoday0b3-20', merged[0]['productUrl'])
        self.assertEqual(merged[0]['price'], 34.99)


class FeedConfig(unittest.TestCase):
    def test_feeds_json_lists_verified_public_sources(self):
        names = [f['name'] for f in FEEDS['feeds']]
        for name in (
            'Slickdeals Frontpage', 'Slickdeals Popular', 'Slickdeals Amazon', 'Slickdeals Walmart',
            'Hip2Save', 'Passionate Penny Pincher',
            "Ben's Bargains", 'TechBargains',
        ):
            self.assertIn(name, names)
        self.assertNotIn('DealNews', names)
        self.assertNotIn('DealNews Amazon', names)
        for feed in FEEDS['feeds']:
            self.assertTrue(feed['url'].startswith('https://'))
            self.assertNotIn('dealnews.com', feed['url'].lower())
            self.assertNotIn('dealnews', feed['name'].lower())
        site_names = [s['name'] for s in FEEDS['sites']]
        self.assertIn('Sales-Aholic', site_names)
        self.assertIn('Heavenly Steals', site_names)

    def test_scan_script_does_not_run_on_import(self):
        # run_scan is opt-in; importing the module must not fetch the network.
        self.assertTrue(callable(scan.run_scan))
        self.assertEqual(scan.AFFILIATE_TAG, 'dealstoday0b3-20')



class ExactProductLinkExtraction(unittest.TestCase):
    def test_truncated_amazon_url_rebuilds_tagged_dp_link(self):
        url = scan.extract_product_url('See https://www.amazon.com/TOSHIBA-Cl...B0GTWS2JNF today')
        self.assertEqual(scan.extract_asin('https://www.amazon.com/TOSHIBA-Cl...B0GTWS2JNF'), 'B0GTWS2JNF')
        self.assertIn('/dp/B0GTWS2JNF', url)
        self.assertIn('tag=dealstoday0b3-20', url)
        self.assertNotIn('...', url)
        self.assertTrue(scan.is_exact_product_url(url))

    def test_redirect_query_and_foreign_tag_are_replaced(self):
        from urllib.parse import quote
        wrapped = 'https://slickdeals.net/click?u2=' + quote(
            'https://www.amazon.com/dp/B0ABCDEF12?tag=otherblog-20&ascsubtag=x&th=1', safe=''
        )
        url = scan.extract_product_url(wrapped)
        self.assertIn('/dp/B0ABCDEF12', url)
        self.assertIn('tag=dealstoday0b3-20', url)
        self.assertNotIn('otherblog-20', url)
        self.assertNotIn('ascsubtag', url)

    def test_truncated_walmart_recovers_id_and_drops_broken_urls(self):
        self.assertEqual(
            scan.extract_product_url('https://www.walmart.com/ip/Goodye.../158600281'),
            'https://www.walmart.com/ip/158600281',
        )
        self.assertEqual(scan.extract_product_url('https://www.walmart.com/ip/200658...54606F5157'), '')
        lead = scan.apply_product_fields({'productUrl': 'https://www.walmart.com/ip/200658...54606F5157'})
        self.assertFalse(lead.get('hasExactLink'))
        self.assertNotIn('productUrl', lead)

    def test_slickdeals_cta_asin_beats_comment_links(self):
        html = (
            '<a href="#" data-qa-ddp-seedeal-button data-store-slug="amazon" '
            'data-aps-asin="B0GTWS2JNF">Get Deal at Amazon</a>'
            '<a href="https://www.amazon.com/dp/B0F1DGM1TM" data-aps-asin="B0F1DGM1TM">comment</a>'
        )
        url, asin, short = scan.extract_from_deal_page(html)
        self.assertEqual(asin, 'B0GTWS2JNF')
        self.assertIn('/dp/B0GTWS2JNF', url)
        self.assertIn('tag=dealstoday0b3-20', url)
        self.assertEqual(short, '')

    def test_page_with_two_products_is_not_guessed(self):
        url, asin, short = scan.extract_from_deal_page(
            'https://www.amazon.com/dp/B0AAAAAAA1 and https://www.amazon.com/dp/B0AAAAAAA2'
        )
        self.assertEqual((url, asin, short), ('', '', ''))

    def test_resolver_uses_deal_pages_and_short_links(self):
        html = (
            '<a data-qa-ddp-seedeal-button data-store-slug="amazon" '
            'data-aps-asin="B0GTWS2JNF">Get Deal</a>'
        )
        leads = [{'title': 'TV', 'url': 'https://slickdeals.net/f/1', 'retailer': 'Amazon'}]
        scan.resolve_community_product_links(
            leads, budget=20,
            fetch_page=lambda url, timeout: (url, html.encode()),
            resolve_short=lambda *a, **k: '',
        )
        self.assertTrue(leads[0]['hasExactLink'])
        self.assertEqual(leads[0]['asin'], 'B0GTWS2JNF')
        self.assertIn('tag=dealstoday0b3-20', leads[0]['productUrl'])

        skipped = [{'title': 'X', 'url': 'https://example.com/nope'}]
        scan.resolve_community_product_links(
            skipped, budget=20,
            fetch_page=lambda *a, **k: (_ for _ in ()).throw(RuntimeError('should not fetch')),
            resolve_short=lambda *a, **k: '',
        )
        self.assertFalse(skipped[0].get('hasExactLink'))

        short_leads = [{'title': 'PPP', 'url': 'https://www.passionatepennypincher.com/deal'}]
        scan.resolve_community_product_links(
            short_leads, budget=20,
            fetch_page=lambda url, timeout: (url, b'one short https://amzn.to/40aAahu link'),
            resolve_short=lambda url, timeout=None: 'https://www.amazon.com/dp/B0SHORT001?tag=dealstoday0b3-20',
        )
        self.assertEqual(short_leads[0]['asin'], 'B0SHORT001')
        self.assertTrue(short_leads[0]['hasExactLink'])

    def test_third_party_short_links_are_not_treated_as_exact(self):
        self.assertEqual(scan.canonicalize_product_url('https://amzn.to/abcd'), '')
        self.assertFalse(scan.is_exact_product_url('https://amzn.to/abcd'))
        self.assertFalse(scan.is_exact_product_url('https://www.amazon.com/s?k=towels'))


class ReadyToPostRouting(unittest.TestCase):
    def test_dashboard_only_promotes_saved_community_leads_to_ready_to_post(self):
        self.assertIn('function communityPostingItems()', INDEX)
        posting = INDEX[INDEX.find('function communityDraftIndex()'):INDEX.find('function renderPostingQueue()')]
        self.assertIn("if(!draft||!isSavableProductLink(String(draft.customLink||'').trim()))continue", posting)
        self.assertNotIn('Community finds appear here automatically', INDEX)
        self.assertNotIn('land here automatically', INDEX)
        self.assertNotIn('already in this list', INDEX)
        self.assertNotIn('They also appear automatically in Ready to Post', INDEX)
        self.assertIn('you saved a product link for on the Leads tab', INDEX)
        self.assertIn('Moved to Ready to Post ✓', INDEX)
        self.assertIn('Saved & sent to Ready to Post', INDEX)
        self.assertIn('function passCommunityLead(', INDEX)
        self.assertIn('data/deals.json', INDEX)
        self.assertIn('data-post-kind="\'+esc(kind)+\'"', INDEX)
        self.assertIn('Pass / Remove', INDEX)
        self.assertIn('postingView', INDEX)
        self.assertIn('Community finds', INDEX)
        self.assertIn('dailyDropsCommunityPassedV1', INDEX)
        self.assertIn('communityDealLink', INDEX)
        self.assertIn('loadLeads()', INDEX)
        self.assertIn("kind==='community'", INDEX)

        self.assertIn('Paste exact Amazon or Walmart link', INDEX)
        self.assertIn('Save link', INDEX)
        self.assertIn('savedRetailerLinkMessage(tagged)', INDEX)
        self.assertIn('walmrt.us', INDEX)
        self.assertIn('Please paste an Amazon or Walmart link', INDEX)
        self.assertIn('isSavableRetailerLink', INDEX)
        self.assertIn('function applyCardProductLink(', INDEX)
        self.assertIn('function isExactProductLink(', INDEX)
        self.assertIn('data-post-exact-link', INDEX)
        self.assertIn("data-post-action=\"savelink\"", INDEX)
        self.assertIn('dailyDropsCommunityDraftsV1', INDEX)
        self.assertIn('customLink', INDEX)
        self.assertIn('function syncSavedProductLinkViews(', INDEX)
        self.assertIn('function renderLeads(', INDEX)
        render=INDEX[INDEX.find('function renderLeads('):INDEX.find('// Community lead photo fallback')]
        self.assertIn('productLinkBoxHtml(', render)
        self.assertIn('data-post-kind="community"', render)
        self.assertIn('data-post-key=', render)
        self.assertIn('communityLeadKey(', render)
        sync=INDEX[INDEX.find('function syncSavedProductLinkViews('):INDEX.find('function applyCardProductLink(')]
        self.assertIn('renderPostingQueue()', sync)
        self.assertIn('renderLeads()', sync)
        apply=INDEX[INDEX.find('function applyCardProductLink('):INDEX.find('function communityDealLink(')]
        self.assertNotIn("selectTab('posting')", apply)

    def test_ready_to_post_hides_duplicates_and_has_sales_aholic_shortcut(self):
        self.assertIn('function identityKeys(', INDEX)
        self.assertIn('function scannerOrPostedKeys(', INDEX)
        self.assertIn('function matchPosted(', INDEX)
        # Saved leads are no longer dropped as duplicates; they show with an "Already posted" label.
        self.assertIn('function readyDedupeNotice(', INDEX)
        self.assertIn('Already posted', INDEX)
        self.assertIn('Open Sales-Aholic Deals', INDEX)
        self.assertIn('id="salesAholicShortcut"', INDEX)
        self.assertIn('https://sales-aholic.com/deals', INDEX)
        # Paste-and-submit product link box on Ready to Post cards stays available.
        self.assertIn('data-post-link', INDEX)
        self.assertIn('Use a different affiliate link', INDEX)

    def test_community_cards_show_source_and_unverified_warning(self):
        self.assertIn('post-source', INDEX)
        self.assertIn('Unverified community lead', INDEX)
        self.assertIn('Spotted ', INDEX)  # card subtitle; captions themselves no longer mention sources
        # Active sources appear as operator shortcuts; DealNews is retired.
        self.assertNotIn('https://www.dealnews.com/', INDEX)
        self.assertNotIn('dealnews.com', INDEX.lower())
        self.assertIn('https://hip2save.com/', INDEX)
        self.assertIn('https://www.bensbargains.com/', INDEX)
        self.assertIn('https://www.techbargains.com/', INDEX)
        self.assertIn('https://www.passionatepennypincher.com/', INDEX)

    def test_shop_does_not_auto_publish_unverified_community_leads(self):
        shop = (ROOT / 'shop.html').read_text(encoding='utf-8')
        self.assertIn('community-verified.json', shop)
        self.assertNotIn('data/deals.json', shop)
        self.assertNotIn('function passCommunityLead(', shop)

    def test_main_guard_and_existing_affiliate_and_timer_untouched(self):
        text = (ROOT / 'scan.py').read_text(encoding='utf-8')
        self.assertIn("if __name__ == '__main__':", text)
        self.assertIn("No retailer scraping", text)
        workflow = (ROOT / '.github/workflows/amazon-scan.yml').read_text(encoding='utf-8')
        self.assertIn("cron: '11,41 * * * *'", workflow)
        self.assertIn('AMAZON_SCAN_REQUEST_BUDGET', workflow)

    def test_community_leads_scan_hourly_and_show_last_updated(self):
        workflow = (ROOT / '.github/workflows/scan.yml').read_text(encoding='utf-8')
        self.assertIn("cron: '17 * * * *'", workflow)
        self.assertIn('workflow_dispatch:', workflow)
        self.assertIn('group: community-leads-scan', workflow)
        self.assertIn('cancel-in-progress: false', workflow)
        self.assertIn('python scan.py', workflow)
        self.assertIn('Refresh community deal leads', workflow)
        self.assertIn('ref: main', workflow)
        worker = (ROOT / 'cloudflare/daily-drops-publisher-worker.js').read_text(encoding='utf-8')
        self.assertIn("dispatchGithubWorkflow(env,'scan.yml','Community leads timer')", worker)
        self.assertIn('function shouldDispatchCommunityScan(', worker)
        self.assertIn('d.getUTCMinutes()===11', worker)
        self.assertIn('if(shouldDispatchCommunityScan(event))', worker)
        # Amazon 30-minute timer stays on the existing :11/:41 Worker cron.
        deploy = (ROOT / '.github/workflows/deploy-cloudflare-publisher.yml').read_text(encoding='utf-8')
        self.assertIn('"11,41 * * * *"', deploy)
        amazon = (ROOT / '.github/workflows/amazon-scan.yml').read_text(encoding='utf-8')
        self.assertIn("cron: '11,41 * * * *'", amazon)
        self.assertIn('AMAZON_SCAN_REQUEST_BUDGET', amazon)
        publish = (ROOT / '.github/workflows/publish-site.yml').read_text(encoding='utf-8')
        self.assertIn('Hourly deal lead scan', publish)
        self.assertIn('leadsUpdated', INDEX)
        self.assertIn("Last updated '+date(leadsUpdated)", INDEX)
        load = INDEX[INDEX.find('async function loadLeads('):INDEX.find('function leadAsin(')]
        self.assertIn("payload.updated", load)


    def test_dealnews_is_removed_from_feeds_and_existing_leads(self):
        names = [f['name'] for f in FEEDS['feeds']]
        self.assertNotIn('DealNews', names)
        self.assertNotIn('DealNews Amazon', names)
        self.assertTrue(scan.is_blocked_community_lead({
            'title': 'Canon EOS Rebel T7',
            'source': 'DealNews',
            'url': 'https://www.dealnews.com/products/Canon-Inc/Canon-EOS-Rebel-T7-DSLR-Camera-w-2-Lenses/81247.html',
        }))
        self.assertTrue(scan.is_blocked_community_lead({
            'title': 'Amazon gadget',
            'source': 'DealNews Amazon',
            'url': 'https://www.dealnews.com/c168/Amazon/gadget.html',
        }))
        self.assertTrue(scan.is_blocked_community_feed({
            'name': 'DealNews', 'url': 'https://www.dealnews.com/?rss=1'
        }))
        self.assertFalse(scan.is_blocked_community_lead({
            'title': 'Ninja Air Fryer',
            'source': 'TechBargains',
            'url': 'https://www.techbargains.com/ninja',
            'productUrl': 'https://www.amazon.com/dp/B0G7YQGM2L?tag=dealstoday0b3-20',
        }))
        previous = [{
            'title': 'Canon EOS Rebel T7 DSLR Camera w 2 Lenses',
            'source': 'DealNews',
            'url': 'https://www.dealnews.com/products/Canon-Inc/Canon-EOS-Rebel-T7-DSLR-Camera-w-2-Lenses/81247.html',
            'retailer': 'Amazon',
            'price': 399,
        }]
        incoming = scan.parse_feed_items(TECH_XML.encode(), 'TechBargains')
        merged = scan.merge_leads(previous, incoming)
        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]['source'], 'TechBargains')
        self.assertFalse(any(scan.is_blocked_community_lead(d) for d in merged))
        # Live published leads must already be free of DealNews.
        payload = json.loads((ROOT / 'data' / 'deals.json').read_text())
        deals = payload.get('deals') or []
        self.assertTrue(deals)
        self.assertEqual([d for d in deals if scan.is_blocked_community_lead(d)], [])
        blob = json.dumps(payload).lower()
        self.assertNotIn('dealnews.com', blob)
        self.assertNotIn('"dealnews"', blob)

    def test_leads_tab_save_is_the_ready_to_post_handoff(self):
        apply = INDEX[INDEX.find('function applyCardProductLink('):INDEX.find('function communityDealLink(')]
        self.assertIn("fromLeads=!!card.closest('#panel-leads,#leaditems')", apply)
        self.assertIn('Moved to Ready to Post ✓', apply)
        self.assertIn('Moved to Ready to Post ✓', apply)
        self.assertIn('showMovedToast(', apply)
        self.assertNotIn("selectTab('posting')", apply)
        self.assertIn('onUndo', apply)
        self.assertIn('delete drafts[key].customLink', apply)
        render = INDEX[INDEX.find('function renderLeads('):INDEX.find('// Community lead photo fallback')]
        self.assertIn('leadsTab:true', render)
        self.assertIn('exact:!!savedLink', render)
        self.assertIn('Paste an exact product link and tap Save link to add it to Ready to Post', render)
        self.assertIn('function productLinkBoxHtml(', INDEX)
        box = INDEX[INDEX.find('function productLinkBoxHtml('):INDEX.find('function syncSavedProductLinkViews(')]
        self.assertIn('Saved & sent to Ready to Post', box)
        self.assertIn('Saving a link adds this deal to Ready to Post', box)
        self.assertIn('wmt.co', box)
        self.assertIn('a.co', box)




class CrossSourceDedupe(unittest.TestCase):
    def test_keys_cover_asin_walmart_url_and_title_price(self):
        asin_a = {'title': 'Ninja Air Fryer 4 Quart', 'asin': 'B0G7YQGM2L', 'price': 34.99,
                  'url': 'https://slickdeals.net/f/ninja-1', 'source': 'Slickdeals Frontpage'}
        asin_b = {'title': 'Ninja Air Fryer 4qt', 'productUrl': 'https://www.amazon.com/dp/B0G7YQGM2L?tag=other-20',
                  'price': 32.00, 'url': 'https://www.techbargains.com/ninja', 'source': 'TechBargains'}
        merged = scan.merge_leads([asin_a], [asin_b])
        self.assertEqual(len(merged), 1)
        self.assertEqual(scan.extract_asin(merged[0].get('asin') or merged[0].get('productUrl')), 'B0G7YQGM2L')

        wm_a = {'title': 'Huffy 20-Inch Kids Bike', 'url': 'https://slickdeals.net/f/bike',
                'productUrl': 'https://www.walmart.com/ip/Huffy-Kids-Bike/123456789?athcpid=x',
                'price': 99, 'source': 'Slickdeals Walmart', 'retailer': 'Walmart'}
        wm_b = {'title': 'Huffy Kids Bike 20 inch', 'url': 'https://hip2save.com/huffy',
                'productUrl': 'https://www.walmart.com/ip/123456789',
                'price': 89, 'source': 'Hip2Save', 'retailer': 'Walmart'}
        self.assertIn('wm:123456789', scan.lead_keys(wm_a))
        self.assertEqual(len(scan.merge_leads([wm_a], [wm_b])), 1)

        titled_a = {'title': 'Cozy Knit Throw Blanket Queen Gray', 'price': 14.50,
                    'url': 'https://slickdeals.net/f/throw-1', 'source': 'Slickdeals Frontpage', 'retailer': 'Amazon'}
        titled_b = {'title': 'Cozy knit throw blanket  queen   gray!!', 'price': 14.5,
                    'url': 'https://hip2save.com/2026/throw', 'source': 'Hip2Save', 'retailer': 'Amazon'}
        self.assertEqual(scan.title_price_key(titled_a), scan.title_price_key(titled_b))
        self.assertEqual(len(scan.merge_leads([titled_a], [titled_b])), 1)

        different_price = dict(titled_b)
        different_price['price'] = 22
        self.assertEqual(len(scan.merge_leads([titled_a], [different_price])), 2)

    def test_search_urls_are_not_treated_as_the_same_product(self):
        a = {'title': 'Kitchen deal one extra words', 'price': 10,
             'url': 'https://www.amazon.com/s?k=kitchen+towels', 'retailer': 'Amazon'}
        b = {'title': 'Other kitchen find extra words', 'price': 11,
             'url': 'https://www.amazon.com/s?k=mixing+bowls', 'retailer': 'Amazon'}
        self.assertFalse(set(scan.lead_keys(a)) & set(scan.lead_keys(b)))
        self.assertEqual(len(scan.merge_leads([a], [b])), 2)


class SalesAholicFallback(unittest.TestCase):
    def test_challenge_page_is_detected_and_not_parsed(self):
        challenge = b"""<!DOCTYPE html><html><head><title>Vercel Security Checkpoint</title></head>
        <body>Enable JavaScript to continue</body></html>"""
        self.assertTrue(scan.is_challenge_page(challenge, status=429))
        self.assertEqual(scan.parse_html_product_leads(challenge, 'Sales-Aholic', 'https://sales-aholic.com/deals'), [])
        self.assertFalse(scan.is_challenge_page(b'<html><title>Today\'s deals</title><body>hello</body></html>', status=200))

    def test_html_deals_page_extracts_tagged_amazon_and_walmart_links(self):
        html = """<!doctype html><html><body>
        <a href="https://www.amazon.com/Ninja-Air-Fryer/dp/B0TESTASI1?tag=someone-20">Ninja Air Fryer 4 Quart Black</a>
        <a href="https://www.walmart.com/ip/Huffy-Kids-Bike/555556666?athcpid=1">Huffy 20-Inch Kids Bike $99.00</a>
        <a href="https://www.target.com/p/towels">Target towels we should skip</a>
        </body></html>"""
        leads = scan.parse_html_product_leads(html.encode(), 'Sales-Aholic', 'https://sales-aholic.com/deals', now='2026-11-30T00:00:00+00:00')
        retailers = sorted(d['retailer'] for d in leads)
        self.assertEqual(retailers, ['Amazon', 'Walmart'])
        amazon = next(d for d in leads if d['retailer'] == 'Amazon')
        self.assertEqual(amazon['asin'], 'B0TESTASI1')
        self.assertIn('tag=dealstoday0b3-20', amazon['productUrl'])
        self.assertNotIn('someone-20', amazon['productUrl'])
        walmart = next(d for d in leads if d['retailer'] == 'Walmart')
        self.assertIn('/ip/', walmart['productUrl'])
        self.assertIn('555556666', walmart['productUrl'])
        self.assertEqual(walmart['price'], 99.0)

    def test_blocked_site_is_skipped_without_inventing_leads(self):
        calls = []
        def fake_fetch(url, user_agent, timeout=10):
            calls.append(url)
            body = b'<!DOCTYPE html><html><head><title>Vercel Security Checkpoint</title></head><body>Enable JavaScript to continue</body></html>'
            return url, body, 429
        original = scan.fetch_response
        scan.fetch_response = fake_fetch
        try:
            feeds, leads = scan.read_partner_site({'name': 'Sales-Aholic', 'url': 'https://sales-aholic.com/deals'})
        finally:
            scan.fetch_response = original
        self.assertEqual(feeds, [])
        self.assertEqual(leads, [])
        self.assertEqual(calls, ['https://sales-aholic.com/deals'])


if __name__ == '__main__':
    unittest.main()
