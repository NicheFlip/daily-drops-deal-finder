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
        self.assertIn('/gp/product/B0G7YQGM2L', product)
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
            'DealNews', 'DealNews Amazon', 'Hip2Save', 'Passionate Penny Pincher',
            "Ben's Bargains", 'TechBargains',
        ):
            self.assertIn(name, names)
        for feed in FEEDS['feeds']:
            self.assertTrue(feed['url'].startswith('https://'))
        site_names = [s['name'] for s in FEEDS['sites']]
        self.assertIn('Sales-Aholic', site_names)
        self.assertIn('Heavenly Steals', site_names)

    def test_scan_script_does_not_run_on_import(self):
        # run_scan is opt-in; importing the module must not fetch the network.
        self.assertTrue(callable(scan.run_scan))
        self.assertEqual(scan.AFFILIATE_TAG, 'dealstoday0b3-20')


class ReadyToPostRouting(unittest.TestCase):
    def test_dashboard_auto_loads_community_into_ready_to_post(self):
        self.assertIn('function communityPostingItems()', INDEX)
        self.assertIn("retailer!=='Amazon'&&retailer!=='Walmart'", INDEX)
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

    def test_community_cards_show_source_and_unverified_warning(self):
        self.assertIn('post-source', INDEX)
        self.assertIn('Unverified community lead', INDEX)
        self.assertIn('Spotted on ', INDEX)
        # New sources appear as operator shortcuts too.
        self.assertIn('https://www.dealnews.com/', INDEX)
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


if __name__ == '__main__':
    unittest.main()
