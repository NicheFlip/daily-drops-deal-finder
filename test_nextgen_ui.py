"""GB-16 next-gen UI: shop palette on the dashboard, dark-mode toggle, tab badges, daily goal, phone dock, skeletons, keyboard."""
import re,unittest
from pathlib import Path
ROOT=Path(__file__).parent
INDEX=(ROOT/'index.html').read_text(encoding='utf-8')
SHOP=(ROOT/'shop.html').read_text(encoding='utf-8')

def lum(h):
    h=h.lstrip('#');rgb=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    f=lambda c:c/12.92 if c<=.03928 else ((c+.055)/1.055)**2.4
    return .2126*f(rgb[0])+.7152*f(rgb[1])+.0722*f(rgb[2])
def contrast(a,b):
    la,lb=lum(a),lum(b);return (max(la,lb)+.05)/(min(la,lb)+.05)
def block(text,selector):
    i=text.index(selector);return text[i:text.index('}',i)]

class NextGenDashboard(unittest.TestCase):
    def test_palette_and_theme_toggle(self):
        for c in ('#FFF8F2','#1F2340','#820D31','#D7263D','#FFC83D'):
            self.assertIn(c,INDEX)
        self.assertIn(':root[data-theme="dark"]',INDEX)
        self.assertIn("dailyDropsThemeV1",INDEX)
        self.assertIn("id='themeToggle'",INDEX.replace('"','\''))
        self.assertIn('prefers-reduced-motion:reduce',INDEX)
    def test_theme_applied_before_paint(self):
        body=INDEX.index('<body>')
        self.assertLess(INDEX.index('apply saved theme before first paint'),INDEX.index('<header>'))
        self.assertGreater(INDEX.index('apply saved theme before first paint'),body-200)
    def test_goal_dock_badges_skeleton_keys(self):
        for s in ('dd-goal','dailyDropsPostGoalV1','dailyDropsPostedLocalV1','dd-dock','data-dock="','ng-skel','tab-badge','Keyboard: <kbd>1</kbd>'):
            self.assertIn(s,INDEX)
    def test_dock_not_stretched_by_generic_nav_rules(self):
        self.assertIn('.dd-dock{top:auto!important;height:auto!important',INDEX)
    def test_gb15_leads_hide_after_save_preserved(self):
        self.assertIn('function isLeadSentToReady(',INDEX)
        self.assertIn('!isLeadSentToReady(d,sentReady)',INDEX)
    def test_dark_mode_contrast(self):
        dark=block(INDEX,':root[data-theme="dark"]{')
        v=dict(re.findall(r'--ng-([a-z0-9-]+):(#[0-9A-Fa-f]{6})',dark))
        pairs=[('ink','bg'),('ink','surface'),('muted','bg'),('muted','surface'),('price','surface'),('coral-text','surface'),('sun','surface'),('sun-ink','sun-soft'),('good','good-soft')]
        for fg,bg in pairs:
            self.assertGreaterEqual(contrast(v[fg],v[bg]),4.5,(fg,bg))
        self.assertGreaterEqual(contrast('#FFFFFF',v['coral']),4.5)

class NextGenShop(unittest.TestCase):
    def test_shop_dark_mode_toggle(self):
        self.assertIn(':root[data-theme="dark"]',SHOP)
        self.assertIn('dailyDropsThemeV1',SHOP)
        self.assertIn('themeToggle',SHOP)
        self.assertIn('prefers-reduced-motion:reduce',SHOP)
    def test_shop_dark_contrast(self):
        dark=block(SHOP,':root[data-theme="dark"]{')
        v=dict(re.findall(r'--([a-z-]+):(#[0-9A-Fa-f]{6})',dark))
        for fg,bg in [('ink','bg'),('ink','surface'),('muted','bg'),('muted','surface'),('price','surface'),('sun-ink','sun-soft'),('good','good-soft'),('bad','bad-soft')]:
            self.assertGreaterEqual(contrast(v[fg],v[bg]),4.5,(fg,bg))
        self.assertGreaterEqual(contrast('#FFFFFF',v['primary']),4.5)

if __name__=='__main__':unittest.main()
