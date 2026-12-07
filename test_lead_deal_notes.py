"""GB-17: deal instructions from a community lead's description go into the Ready to Post caption.

Order: price + title, 🏷 USE CODE (if any), 1-2 short deal-note lines (✂️ clip, 🔁 Subscribe & Save,
🛒 buy X get Y / price drops in cart, ⭐ Prime), 👉 link #ad, hashtags (max 5).
Samples are real lead text from the live community feeds (tests_gb17_samples.json).
"""
import json, pathlib, shutil, subprocess, unittest

import scan

ROOT = pathlib.Path(__file__).parent
HELPER = (ROOT / 'affiliate-links.js').read_text(encoding='utf-8')
INDEX = (ROOT / 'index.html').read_text(encoding='utf-8')
WORKER = (ROOT / 'cloudflare' / 'daily-drops-publisher-worker.js').read_text(encoding='utf-8')
SAMPLES = json.loads((ROOT / 'tests_gb17_samples.json').read_text(encoding='utf-8'))
LINK = 'https://link.amazon/B04gUneaA'


def block(src):
    return src[src.index('/*CAPTION-BUILDER-START*/'):src.index('/*CAPTION-BUILDER-END*/')]


def run_node(code):
    out = subprocess.run(['node', '-e', code], capture_output=True, text=True, timeout=30)
    if out.returncode:
        raise AssertionError(out.stderr)
    text = out.stdout.strip().splitlines()
    return json.loads(text[-1])


def sample(word):
    for d in SAMPLES:
        if word in d['title']:
            return dict(d)
    raise AssertionError('sample not found: ' + word)


@unittest.skipUnless(shutil.which('node'), 'node not installed')
class DealNotesInCaption(unittest.TestCase):
    def captions(self, cases):
        code = HELPER + '\nconsole.log(JSON.stringify(' + json.dumps(cases) + '.map(([d,l])=>buildDealCaption(d,l))))'
        return run_node(code)

    def notes(self, deals):
        code = HELPER + '\nconsole.log(JSON.stringify(' + json.dumps(deals) + '.map(d=>captionDealNotes(d,d.couponCode||""))))'
        return run_node(code)

    def test_builder_copies_match(self):
        self.assertEqual(block(HELPER), block(WORKER))

    def test_real_kraft_clip_and_subscribe_save(self):
        [c] = self.captions([[sample('Kraft Mac'), LINK]])
        self.assertEqual(c.split('\n'), [
            '🔥 Only $2.72 on Amazon Kraft Mac & Cheese 4-Pack',
            '✂️ Clip the 25% coupon on the page',
            '🔁 Subscribe & Save',
            '',
            '👉 ' + LINK + ' #ad',
            '',
            '#AmazonDeals #DealFinds #SaveMoney',
        ])

    def test_real_club_snack_order_follows_description(self):
        [c] = self.captions([[sample('Club Snack'), LINK]])
        lines = c.split('\n')
        self.assertEqual(lines[1:3], ['🔁 Subscribe & Save', '✂️ Clip the 10% coupon on the page'])

    def test_real_core_power_quoted_clip_with_percent_before(self):
        [n] = self.notes([sample('Core Power')])
        self.assertEqual(n, ['✂️ Clip the 40% coupon on the page', '🔁 Subscribe & Save'])

    def test_real_walmart_clip_dollar_coupon(self):
        [c] = self.captions([[sample('Yexmas'), 'https://walmrt.us/4Ao8BSb']])
        self.assertIn('\n✂️ Clip the $6 coupon on the page\n', c)
        self.assertNotIn('MoveEase', c)
        self.assertNotIn('via Walmart', c)

    def test_real_code_then_prime_note(self):
        caps = self.captions([[sample('SEHMUA'), LINK], [sample('Nazano'), LINK]])
        for c in caps:
            lines = c.split('\n')
            self.assertTrue(lines[1].startswith('🏷 USE CODE: '), c)
            self.assertEqual(lines[2], '⭐ Prime members only', c)
        # Slickdeals forum note about codes not applying is never a note
        self.assertNotIn('refreshing', caps[1])

    def test_real_sheepskin_prime_member_price_no_duplicate_stack_code(self):
        [c] = self.captions([[sample('Sheepskin'), LINK]])
        self.assertIn('🏷 USE CODE: 659UA7YK\n⭐ Prime member price\n', c)
        self.assertNotIn('Stack with code', c)

    def test_real_code_only_in_description_fills_use_code(self):
        d = sample('Htcuto')
        self.assertFalse(d.get('couponCode'))
        [c] = self.captions([[d, LINK]])
        self.assertIn('\n🏷 USE CODE: 1Y356ZNN\n', c)
        self.assertIn('#CouponCode', c)

    def test_real_starbucks_buy_3_bottles(self):
        [c] = self.captions([[sample('Starbucks Refreshers'), LINK]])
        self.assertEqual(c.split('\n')[:2], ['🔥 Only $5.00 on Amazon Starbucks Refreshers Concentrate', '🛒 Buy 3 bottles'])

    def test_filler_never_in_notes(self):
        caps = self.captions([[d, LINK] for d in SAMPLES])
        for c in caps:
            for bad in ('Spotted on', 'Hip2Save', 'Slickdeals', ' via ', 'Prices change fast', 'Shipped', 'shipped', 'http://', 'Thumb Score', 'Amazon Associate'):
                self.assertNotIn(bad, c)
            tags = c.split('\n')[-1].split()
            self.assertLessEqual(len(tags), 5)
            self.assertNotIn('#DailyDropsWithHeather', tags)

    def test_max_two_note_lines(self):
        d = {'title': 'Test', 'price': 5, 'retailer': 'Amazon', 'description':
             'Clip the 20% coupon on the page, Subscribe & Save, price drops in cart, Prime members only, BOGO free'}
        [n] = self.notes([d])
        self.assertEqual(len(n), 2)
        self.assertEqual(len(set(n)), 2)

    def test_other_instruction_phrases(self):
        cases = [
            {'description': 'Buy 1, Get 2 FREE Walgreens Acrylic Photo Blocks'},
            {'description': 'We also spotted extra savings in cart on select colors'},
            {'description': 'Be sure to select the 20oz size for this price'},
            {'description': 'stack it with code SAVE10 at checkout'},
            {'title': 'Free Shipping for Prime Members on Hunter Boots'},
            {'description': 'While you shop, keep an eye out for BOGO offers, coupons, and ExtraBucks Rewards!'},
        ]
        n = self.notes(cases)
        self.assertEqual(n[0], ['🛒 Buy 1, get 2 free'])
        self.assertEqual(n[1], ['🛒 Price drops in cart'])
        self.assertEqual(n[2], ['✅ Select the 20oz size'])
        self.assertEqual(n[3], ['➕ Stack with code SAVE10'])
        self.assertEqual(n[4], [])  # free shipping for Prime is not a price condition
        self.assertEqual(n[5], [])  # generic "BOGO offers" roundup mention

    def test_placeholder_notes_field_ignored(self):
        [n] = self.notes([{'title': 'Plain lead', 'notes': 'Deal lead only. Verify retailer price and coupon terms.'}])
        self.assertEqual(n, [])

    def test_hand_edited_caption_kept(self):
        code = HELPER + '\nconsole.log(JSON.stringify([readyCaption(' + json.dumps('My own caption for Kraft 💛') + ',' + json.dumps(sample('Kraft Mac')) + ',' + json.dumps(LINK) + ')]))'
        [c] = run_node(code)
        self.assertEqual(c, 'My own caption for Kraft 💛')

    def test_leads_card_shows_extracted_note(self):
        self.assertIn('leadDealNoteHtml(d)', INDEX)
        self.assertIn('function leadDealNoteHtml(d)', INDEX)


class ScannerSavesDescriptions(unittest.TestCase):
    RSS = b'''<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item><title>Boean Smart Under Pillow Speaker  $18 at Amazon</title>
<link>https://bensbargains.com/bargain/boean-1/</link>
<description>&lt;img src="https://cdn.bensbargains.com/x.webp" /&gt;&lt;p&gt;Amazon with Xinhai Tech has the Boean Smart Under Pillow Speaker on sale for &lt;b&gt;$30 &lt;/b&gt;- $12 off with coupon code &lt;b&gt;UQT2A7ZE&lt;/b&gt; at checkout = &lt;b&gt;$18&lt;/b&gt;&lt;/p&gt;</description>
</item>
<item><title>Kraft Mac &amp; Cheese 4-Pack Only $2.72 Shipped on Amazon</title>
<link>https://slickdeals.net/f/19900001-kraft</link>
<description>Hurry over to Amazon where you can score this Kraft Mac &amp; Cheese 4-Pack for just $2.72 shipped.</description>
<content:encoded><![CDATA[<p>Thumb Score: +4</p><p>Hurry over to Amazon where you can score this Kraft Mac &amp; Cheese 4-Pack for just $2.72 shipped or less when you clip the digital coupon and opt to Subscribe &amp; Save!</p><p>Clip the 25% off digital coupon</p><script>bad()</script>]]></content:encoded>
</item>
</channel></rss>'''

    def leads(self):
        return scan.parse_feed_items(self.RSS, 'Test Feed')

    def test_description_saved_from_feed_item(self):
        leads = self.leads()
        by = {l['title'].split()[0]: l for l in leads}
        self.assertIn('description', by['Boean'])
        self.assertNotIn('<b>', by['Boean']['description'])
        self.assertIn('coupon code UQT2A7ZE', by['Boean']['description'])

    def test_bold_code_in_feed_is_read(self):
        by = {l['title'].split()[0]: l for l in self.leads()}
        self.assertEqual(by['Boean'].get('couponCode'), 'UQT2A7ZE')

    def test_longest_text_encoded_preferred_and_noise_trimmed(self):
        by = {l['title'].split()[0]: l for l in self.leads()}
        desc = by['Kraft']['description']
        self.assertIn('Clip the 25% off digital coupon', desc)
        self.assertNotIn('Thumb Score', desc)
        self.assertNotIn('bad()', desc)

    def test_description_length_capped(self):
        long = b'<rss><channel><item><title>Long Amazon deal $5</title><link>https://slickdeals.net/f/1</link><description>' + (b'word ' * 600) + b'</description></item></channel></rss>'
        [lead] = scan.parse_feed_items(long, 'Test Feed')
        self.assertLessEqual(len(lead['description']), scan.DESCRIPTION_LIMIT + 1)

    def test_merge_keeps_description_for_existing_lead(self):
        old = {'title': 'Kraft Mac', 'url': 'https://slickdeals.net/f/1', 'retailer': 'Amazon', 'price': 2.72}
        new = dict(old, description='Clip the 25% off digital coupon')
        merged = scan.merge_leads([old], [new])
        self.assertEqual(merged[0].get('description'), 'Clip the 25% off digital coupon')


if __name__ == '__main__':
    unittest.main()
