"""GB-20: Telegram-only short caption (no hashtags, no long disclosure). Facebook captions unchanged."""
import json, pathlib, re, shutil, subprocess, unittest

ROOT = pathlib.Path(__file__).parent
HELPER = (ROOT / 'affiliate-links.js').read_text()
WORKER = (ROOT / 'cloudflare' / 'daily-drops-publisher-worker.js').read_text()

def block(src):
    i = src.index('/*TELEGRAM-POST-START*/'); return src[i:src.index('/*TELEGRAM-POST-END*/', i)]

SAMPLES = {
    'blink': {'asin': 'B0DHLSWJXL', 'title': 'Blink Outdoor 4 – Wireless smart security camera, two-year battery life, 1080p HD day and infrared night live view, two-way talk. Sync Module Core included – 2 camera system', 'price': 29.99, 'referencePrice': 129.99, 'discountPercent': 77},
    'code': {'title': 'Women’s Denim Overalls from $21.99 Shipped on Amazon (Reg. $40)', 'price': 21.99, 'couponCode': 'AT33WEAZ', 'url': 'https://www.amazon.com/dp/B0EXAMPLE1'},
    'under': {'asin': 'B0FDT1WVVK', 'title': 'Shark FlexStyle, Air Multi-Styler & Drying System, Black Cherry', 'price': 269.99, 'referencePrice': 385},
}

@unittest.skipUnless(shutil.which('node'), 'node not installed')
class TelegramPost(unittest.TestCase):
    def posts(self, src_is_helper=True):
        code = ("const h=require('./affiliate-links.js');const f=h.buildTelegramPost;" if src_is_helper else
                "const src=require('fs').readFileSync('./cloudflare/daily-drops-publisher-worker.js','utf8');"
                "const b=src.slice(src.indexOf('/*CAPTION-BUILDER-START*/'),src.indexOf('/*TELEGRAM-POST-END*/'));"
                "const pre=src.slice(src.indexOf('const AFFILIATE_TAG'),src.indexOf('const AFFILIATE_TAG')+60).split('\\n')[0];"
                "const f=new Function(pre+'\\n'+src.slice(src.indexOf('function captionLink'),src.indexOf('function captionLink')+10)+'\\nreturn 0');")
        code += "console.log(JSON.stringify(Object.values(" + json.dumps(SAMPLES) + ").map(d=>f(d))))"
        out = subprocess.run(['node', '-e', code], cwd=ROOT, capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        return json.loads(out.stdout)

    def test_helper_copy_matches_worker(self):
        self.assertEqual(block(HELPER), block(WORKER))

    def test_samples(self):
        blink, code, under = self.posts()
        self.assertEqual(blink, '🚨 77% OFF 🔥 PRICE DROP\nBlink Outdoor 4 Wireless smart security camera\n$29.99 (Reg. $129.99)\n\nhttps://www.amazon.com/dp/B0DHLSWJXL?tag=dealstoday0b3-20 #ad')
        self.assertEqual(code, '🔥 45% OFF\nWomen’s Denim Overalls\n$21.99 (Reg. $40)\n🏷 USE CODE: AT33WEAZ\n\nhttps://www.amazon.com/dp/B0EXAMPLE1?tag=dealstoday0b3-20 #ad')
        self.assertEqual(under, 'Shark FlexStyle\n$269.99 (Reg. $385)\n\nhttps://www.amazon.com/dp/B0FDT1WVVK?tag=dealstoday0b3-20 #ad')
        for p in (blink, code, under):
            self.assertNotRegex(p, r'#[A-Za-z]+Deals|#DealFinds|#SaveMoney')
            self.assertNotIn('As an Amazon Associate', p)
            self.assertNotIn('earn a commission', p)

class TelegramUsesNewBuilder(unittest.TestCase):
    def test_worker_telegram_caption_calls_new_builder(self):
        i = WORKER.index('function buildTelegramCaption(')
        body = WORKER[i:WORKER.index('async function telegramCall(', i)]
        self.assertIn('buildTelegramPost(base,link)', body)
        self.assertNotIn('buildDealCaption(', body)
        self.assertNotIn('DISCLOSE', body)

    def test_facebook_builder_untouched(self):
        self.assertIn('function buildDealCaption(d,link){', HELPER)
        self.assertIn("captionHashtags(d,store,code).join(' ')", HELPER)

if __name__ == '__main__':
    unittest.main()
