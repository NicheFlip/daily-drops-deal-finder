"""GB-18: Wayfair open box & deal research buttons on the Leads tab, plus the empty Wayfair affiliate placeholder."""
import json, re, shutil, subprocess, unittest
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).parent
INDEX = (ROOT / 'index.html').read_text(encoding='utf-8')
HELPER = (ROOT / 'affiliate-links.js').read_text(encoding='utf-8')


class Section(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_section = False
        self.depth = 0
        self.links = []
        self.summary = ''
        self.in_summary = False
        self.found = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'details' and a.get('id') == 'wayfairResearch':
            self.in_section = True
            self.depth = 1
            self.found = True
            return
        if self.in_section:
            if tag == 'details':
                self.depth += 1
            if tag == 'summary':
                self.in_summary = True
            if tag == 'a':
                self.links.append(a)

    def handle_endtag(self, tag):
        if self.in_section:
            if tag == 'summary':
                self.in_summary = False
            if tag == 'details':
                self.depth -= 1
                if self.depth == 0:
                    self.in_section = False

    def handle_data(self, data):
        if self.in_section and self.in_summary:
            self.summary += data


def section():
    p = Section()
    p.feed(INDEX)
    return p


class WayfairResearchSection(unittest.TestCase):
    def test_section_is_on_leads_tab(self):
        p = section()
        self.assertTrue(p.found)
        self.assertIn('Wayfair open box', p.summary)
        leads = INDEX.index('<section id="panel-leads"')
        pos = INDEX.index('id="wayfairResearch"')
        nxt = INDEX.find('<section id="panel-', leads + 10)
        self.assertGreater(pos, leads)
        if nxt != -1:
            self.assertLess(pos, nxt)
        # Placed right after the community-site shortcut buttons.
        shortcuts = INDEX.index('Heavenly Steals ↗</a></div>')
        self.assertLess(shortcuts, pos)
        self.assertLess(pos - shortcuts, 400)

    def test_wayfair_buttons(self):
        hrefs = [a.get('href') for a in section().links]
        for url in (
            'https://www.wayfair.com/daily-sales/clearance',
            'https://www.wayfair.com/daily-sales/closeout',
            'https://www.wayfair.com/curated/surplus-sale-clearance~ev640713.html',
            'https://www.wayfair.com/daily-sales',
            'https://www.wayfair.com/daily-sales/way-day',
            'https://www.wayfair.com/curated/living-room-seating-clearance~ev640701.html',
            'https://www.wayfair.com/curated/bedroom-furniture-clearance~ev640691.html',
            'https://slickdeals.net/newsearch.php?q=wayfair&searcharea=deals&searchin=first',
            'https://hip2save.com/?s=wayfair',
            'https://www.amazon.com/amazonwarehouse',
            'https://www.walmart.com/shop/deals/clearance',
        ):
            self.assertIn(url, hrefs)
        self.assertTrue(any(h.startswith('https://www.walmart.com/search?q=open+box') for h in hrefs))
        self.assertEqual(len(hrefs), len(set(hrefs)), 'no duplicate buttons')

    def test_links_open_safely_in_new_tab(self):
        for a in section().links:
            self.assertEqual(a.get('target'), '_blank')
            self.assertIn('noopener', a.get('rel', ''))
            self.assertTrue(a.get('href', '').startswith('https://'))

    def test_research_only_note_and_mobile_grid(self):
        block = INDEX[INDEX.index('id="wayfairResearch"'):]
        block = block[:block.index('</details>')]
        self.assertIn('Research only', block)
        self.assertIn('not added to Leads, Ready to Post, the shop or Telegram', block)
        self.assertRegex(INDEX, r'\.wf-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)')
        self.assertIn(':root[data-theme="dark"] .wf-grid .wf-btn', INDEX)

    def test_no_wayfair_feed_in_scanner(self):
        feeds = json.loads((ROOT / 'feeds.json').read_text())
        self.assertNotIn('wayfair', json.dumps(feeds).lower())


@unittest.skipUnless(shutil.which('node'), 'node missing')
class WayfairAffiliatePlaceholder(unittest.TestCase):
    def run_js(self, body):
        out = subprocess.run(['node', '-e', "const h=require('./affiliate-links.js');\n" + body], cwd=ROOT, capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        return json.loads(out.stdout)

    def test_placeholder_is_empty_and_links_stay_plain(self):
        r = self.run_js("""
const {WAYFAIR_AFFILIATE,affiliateUrl,wayfairAffiliateUrl}=h;
console.log(JSON.stringify({cfg:WAYFAIR_AFFILIATE,
 a:affiliateUrl('https://www.wayfair.com/daily-sales/clearance'),
 b:wayfairAffiliateUrl('https://www.wayfair.com/daily-sales/closeout'),
 amz:affiliateUrl('https://www.amazon.com/dp/B0ABCDEF12'),
 wm:affiliateUrl('https://www.walmart.com/ip/123456')}));
""")
        self.assertEqual(r['cfg'], {'linkPrefix': ''})
        self.assertEqual(r['a'], 'https://www.wayfair.com/daily-sales/clearance')
        self.assertEqual(r['b'], 'https://www.wayfair.com/daily-sales/closeout')
        self.assertEqual(r['amz'], 'https://www.amazon.com/dp/B0ABCDEF12?tag=dealstoday0b3-20')
        self.assertEqual(r['wm'], 'https://www.walmart.com/ip/123456')

    def test_placeholder_wraps_only_when_filled(self):
        r = self.run_js("""
h.WAYFAIR_AFFILIATE.linkPrefix='https://track.example/c/1/2/3?u=';
console.log(JSON.stringify({
 w:h.affiliateUrl('https://www.wayfair.com/daily-sales/clearance'),
 other:h.affiliateUrl('https://slickdeals.net/x'),
 amz:h.affiliateUrl('https://www.amazon.com/dp/B0ABCDEF12')}));
""")
        self.assertEqual(r['w'], 'https://track.example/c/1/2/3?u=' + 'https%3A%2F%2Fwww.wayfair.com%2Fdaily-sales%2Fclearance')
        self.assertEqual(r['other'], 'https://slickdeals.net/x')
        self.assertEqual(r['amz'], 'https://www.amazon.com/dp/B0ABCDEF12?tag=dealstoday0b3-20')

    def test_wayfair_not_savable_for_ready_to_post(self):
        r = self.run_js("console.log(JSON.stringify({s:h.isSavableRetailerLink('https://www.wayfair.com/furniture/pdp/x-w123.html')}));")
        self.assertEqual(r['s'], '')


if __name__ == '__main__':
    unittest.main()
