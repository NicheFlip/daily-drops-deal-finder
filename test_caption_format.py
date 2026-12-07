"""One clean caption format everywhere (dashboard, shop Share this find, Worker/Telegram).

🔥 Only $13.99 on Amazon (Reg. $37) Women’s Oversized Hoodies
🏷 USE CODE: EFLZISPU

👉 https://link.amazon/B04gUneaA #ad

#AmazonDeals #CouponCode #DealFinds #SaveMoney
"""
import json, pathlib, shutil, subprocess, unittest

ROOT = pathlib.Path(__file__).parent
HELPER = (ROOT / 'affiliate-links.js').read_text(encoding='utf-8')
INDEX = (ROOT / 'index.html').read_text(encoding='utf-8')
SHOP = (ROOT / 'shop.html').read_text(encoding='utf-8')
WORKER = (ROOT / 'cloudflare' / 'daily-drops-publisher-worker.js').read_text(encoding='utf-8')


def block(src):
    return src[src.index('/*CAPTION-BUILDER-START*/'):src.index('/*CAPTION-BUILDER-END*/')]


def run_node(code):
    out = subprocess.run(['node', '-e', code], capture_output=True, text=True, timeout=30)
    if out.returncode:
        raise AssertionError(out.stderr)
    return json.loads(out.stdout)


HOODIE = {'title': 'Women’s Oversized Hoodies Only $13.99 on Amazon (Reg. $37)', 'price': 13.99, 'couponCode': 'EFLZISPU', 'retailer': 'Amazon', 'source': 'Hip2Save'}


@unittest.skipUnless(shutil.which('node'), 'node not installed')
class CaptionBuilder(unittest.TestCase):
    def build(self, cases, src=HELPER):
        code = src + '\nconsole.log(JSON.stringify(' + json.dumps(cases) + '.map(([d,l])=>buildDealCaption(d,l))))'
        return run_node(code)

    def test_heather_example_with_code_and_reg_price(self):
        [c] = self.build([[HOODIE, 'https://link.amazon/B04gUneaA']])
        lines = c.split('\n')
        self.assertEqual(lines[0], '🔥 Only $13.99 on Amazon (Reg. $37) Women’s Oversized Hoodies')
        self.assertEqual(lines[1], '🏷 USE CODE: EFLZISPU')
        self.assertEqual(lines[2], '')
        self.assertEqual(lines[3], '👉 https://link.amazon/B04gUneaA #ad')
        self.assertEqual(lines[4], '')
        self.assertEqual(lines[5].split()[:4], ['#AmazonDeals', '#CouponCode', '#DealFinds', '#SaveMoney'])
        self.assertEqual(len(lines), 6)

    def test_without_code_has_no_coupon_line_or_coupon_tag(self):
        [c] = self.build([[{'title': 'Viral Mystery Squishy Dumpling Only $4.97 on Walmart.com!', 'price': 4.97, 'retailer': 'Walmart'}, 'https://walmrt.us/4Ao8BSb']])
        self.assertEqual(c.split('\n'), ['🔥 Only $4.97 on Walmart Viral Mystery Squishy Dumpling', '', '👉 https://walmrt.us/4Ao8BSb #ad', '', '#WalmartDeals #DealFinds #SaveMoney'])

    def test_clip_coupon_without_code(self):
        [c] = self.build([[{'title': 'Kids Bike', 'price': 99, 'note': 'Clip the 20% coupon on the page', 'store': 'Walmart'}, 'https://www.walmart.com/ip/x/123456']])
        self.assertEqual(c.split('\n')[1], '✂️ Clip the 20% coupon on the page')
        self.assertNotIn('#CouponCode', c)

    def test_walmart_uses_walmart_store_and_keeps_short_link(self):
        [c] = self.build([[{'title': 'Huffy 20-Inch Kids Bike', 'price': 99, 'wasPrice': 129}, 'walmrt.us/4Ao8BSb']])
        self.assertTrue(c.startswith('🔥 Only $99.00 on Walmart (Reg. $129) Huffy 20-Inch Kids Bike\n'))
        self.assertIn('👉 https://walmrt.us/4Ao8BSb #ad', c)
        self.assertIn('#WalmartDeals', c)

    def test_no_was_price_and_reg_not_higher(self):
        a, b = self.build([
            [{'title': 'Ninja Air Fryer', 'price': 19.99, 'asin': 'B0ABCDEF12'}, ''],
            [{'title': 'Ninja Air Fryer', 'price': 19.99, 'referencePrice': 15, 'asin': 'B0ABCDEF12'}, ''],
        ])
        self.assertTrue(a.startswith('🔥 Only $19.99 on Amazon Ninja Air Fryer\n'))
        self.assertNotIn('Reg.', a); self.assertNotIn('Reg.', b)

    def test_price_formatting(self):
        a, b = self.build([
            [{'title': 'Mug', 'price': 27, 'referencePrice': 37.5, 'asin': 'B0ABCDEF12'}, ''],
            [{'title': 'Mug', 'price': 13.5, 'referencePrice': 40, 'asin': 'B0ABCDEF12'}, ''],
        ])
        self.assertTrue(a.startswith('🔥 Only $27.00 on Amazon (Reg. $37.50) Mug'))
        self.assertTrue(b.startswith('🔥 Only $13.50 on Amazon (Reg. $40) Mug'))

    def test_long_title_is_trimmed(self):
        long = 'BLUELAND 100% Plastic-Free Dishwasher Detergent Tablets, 60ct, Free & Clear | Eco-Friendly Dishwashing Pods, Cuts Grease & Stuck on Food, Rinses Clean'
        [c] = self.build([[{'title': long, 'price': 19.99, 'asin': 'B0ABCDEF12'}, '']])
        head = c.split('\n')[0]
        self.assertLessEqual(len(head), len('🔥 Only $19.99 on Amazon ') + 81)
        self.assertNotIn('Eco-Friendly Dishwashing', head)

    def test_short_links_kept_and_full_amazon_tagged(self):
        res = self.build([
            [{'title': 'A', 'price': 1}, 'https://link.amazon/B04gUneaA'],
            [{'title': 'A', 'price': 1}, 'https://amzn.to/3xyzABC'],
            [{'title': 'A', 'price': 1}, 'https://a.co/d/abc123'],
            [{'title': 'A', 'price': 1}, 'https://www.amazon.com/dp/B0ABCDEF12?tag=someoneelse-20&ref=x'],
            [{'title': 'A', 'price': 1, 'asin': 'B0ABCDEF12'}, ''],
        ])
        self.assertIn('👉 https://link.amazon/B04gUneaA #ad', res[0])
        self.assertIn('👉 https://amzn.to/3xyzABC #ad', res[1])
        self.assertIn('👉 https://a.co/d/abc123 #ad', res[2])
        self.assertIn('tag=dealstoday0b3-20', res[3]); self.assertNotIn('someoneelse-20', res[3])
        self.assertIn('👉 https://www.amazon.com/dp/B0ABCDEF12?tag=dealstoday0b3-20 #ad', res[4])

    def test_no_source_or_filler_text(self):
        [c] = self.build([[HOODIE, 'https://link.amazon/B04gUneaA']])
        for bad in ['Spotted', 'Hip2Save', 'via ', 'Unverified', 'Prices change fast', 'Price checked', 'Follow Daily Drops', 'closer look', 'Amazon Associate', 'commission']:
            self.assertNotIn(bad, c)

    def test_hashtags_max_five_and_never_brand_tag(self):
        cases = [[HOODIE, 'https://link.amazon/B04gUneaA'],
                 [{'title': 'LEGO Star Wars set', 'price': 10, 'couponCode': 'LEGO10', 'asin': 'B0ABCDEF12'}, ''],
                 [{'title': 'Random thing', 'price': 3}, 'https://example.com/x']]
        for c in self.build(cases):
            tags = c.split('\n')[-1].split()
            self.assertLessEqual(len(tags), 5)
            self.assertTrue(all(t.startswith('#') for t in tags))
            self.assertNotIn('#DailyDropsWithHeather', c)

    def test_saved_legacy_caption_is_replaced_but_hand_edits_kept(self):
        code = HELPER + r'''
const d={title:'Women’s Oversized Hoodies Only $13.99 on Amazon (Reg. $37)',price:13.99,couponCode:'EFLZISPU'};
const legacy='🔥 $13.99\n\nWomen’s Oversized Hoodies\n\n👉 https://link.amazon/B04gUneaA\n\nSpotted on Hip2Save. Prices change fast, so check before you buy.\n\n#AmazonDeals\nAs an Amazon Associate, I earn from qualifying purchases.';
const mine='🔥 My own caption for the hoodie\n\n👉 https://link.amazon/B04gUneaA #ad';
console.log(JSON.stringify([readyCaption(legacy,d,'https://link.amazon/B04gUneaA'),readyCaption(mine,d,'https://link.amazon/B04gUneaA'),readyCaption('',d,'https://link.amazon/B04gUneaA')]))'''
        legacy, mine, empty = run_node(code)
        self.assertNotIn('Spotted', legacy); self.assertIn('🏷 USE CODE: EFLZISPU', legacy)
        self.assertEqual(mine, '🔥 My own caption for the hoodie\n\n👉 https://link.amazon/B04gUneaA #ad')
        self.assertEqual(empty, legacy)

    def test_worker_copy_is_identical(self):
        self.assertEqual(block(HELPER), block(WORKER))


class CaptionWiring(unittest.TestCase):
    def test_dashboard_uses_shared_builder(self):
        self.assertIn('src="./affiliate-links.js"', INDEX)
        for fn in ['function postingCaption(d,link){return buildDealCaption(d,link)}',
                   'function shareCaption(d,link){return buildDealCaption(d,link||postingLink(d.asin))}',
                   'function communityCaption(d,link)']:
            self.assertIn(fn, INDEX)
        self.assertIn('readyCaption(x.customCaption,d,link)', INDEX)
        self.assertIn('readyCaption(draft.customCaption,d,link)', INDEX)
        for bad in ['Spotted on ', 'Found one worth a closer look', 'Follow Daily Drops with Heather for more', 'Prices change fast, so check before you buy']:
            self.assertNotIn(bad, INDEX)

    def test_shop_share_uses_shared_builder(self):
        self.assertIn('src="./affiliate-links.js"', SHOP)
        self.assertIn('shopShareCaption(b,url,title)', SHOP)
        self.assertNotIn("(found by Daily Drops with Heather)", SHOP)
        self.assertIn('As an Amazon Associate', SHOP)  # footer disclosure stays

    def test_worker_telegram_uses_clean_format_with_disclosure(self):
        self.assertIn('buildDealCaption(base,link)', WORKER)
        self.assertIn("+' #ad'", WORKER)


if __name__ == '__main__':
    unittest.main()
