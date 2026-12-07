"""A community lead with a saved link ALWAYS appears in Ready to Post.

Regression for the Starbucks "Just Buy 3 Bottles" lead: it left the Leads tab after Save link but never
showed in Ready to Post, because Ready to Post dropped community leads that matched an already-posted
item (/api/posted) or a scanner deal, while the Leads tab hid them as "sent".
"""
import json, pathlib, shutil, subprocess, unittest

ROOT = pathlib.Path(__file__).parent
INDEX = (ROOT / 'index.html').read_text(encoding='utf-8')
AFF = (ROOT / 'affiliate-links.js').read_text(encoding='utf-8')

STARBUCKS = {'title': 'Starbucks Refreshers Concentrate Only $5 Each on Amazon – Just Buy 3 Bottles!',
             'url': 'https://hip2save.com/deals/starbucks-refreshers/', 'source': 'Hip2Save', 'retailer': 'Amazon', 'price': 5.0}
OTHER = {'title': 'Kraft Mac & Cheese 4-Pack Only $2.72 Shipped on Amazon', 'url': 'https://hip2save.com/deals/kraft-mac-cheese/',
         'source': 'Hip2Save', 'retailer': 'Amazon', 'price': 2.72}
POSTED_STARBUCKS = {'id': 'u:link.amazon/b09fz9imn', 'asin': None, 'url': 'https://link.amazon/B09fZ9imN',
                    'title': STARBUCKS['title'], 'price': 5, 'postedAt': '2026-12-07T20:10:15.437Z', 'retailer': 'Amazon'}


def extract(start, end):
    i = INDEX.index(start)
    return INDEX[i:INDEX.index(end, i)]


@unittest.skipUnless(shutil.which('node'), 'node not installed')
class SavedLeadAlwaysInReady(unittest.TestCase):
    def run_js(self, body):
        helpers = extract('function walmartIdFrom(', '\nfunction readCommunityMap(')
        draft = extract('const COMMUNITY_PASSED_KEY=', '\nfunction isExactProductLink(')
        ready = extract('function readyDedupeNotice(', '\nfunction renderPostingQueue()')
        stubs = r'''
const store={};const localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
function communityKey(t){return String(t||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()}
function isSavableProductLink(v){return isSavableRetailerLink(v)}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));
const date=s=>{const d=new Date(s);return Number.isFinite(d.getTime())?d.toISOString():'Unknown'};
let leads=[],data=null,allScannedProducts=[],postedCloud=new Map(),picks=[];
function readJudgments(){return {}}
function renderPostingQueue(){}function renderLeads(){}
function leadAsin(d){const a=String(d&&d.asin||'').toUpperCase();if(/^[A-Z0-9]{10}$/.test(a))return a;for(const raw of [d&&d.productUrl,d&&d.url]){const m=String(raw||'').match(/amazon\.com\/(?:[^\/]+\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})/i);if(m)return m[1].toUpperCase()}return ''}
function saveLink(d){saveCommunityDraft(communityLeadKey(d),{customLink:'https://www.amazon.com/dp/B0ABCDEF12',identityKeys:leadIdentityList(d),leadSnapshot:communityLeadSnapshot(d)})}
function status(){const ready=communityPostingItems();const sent=sentToReadyKeys();
 return {ready:ready.map(d=>d.title),hiddenInLeads:leads.filter(d=>isLeadSentToReady(d,sent)).map(d=>d.title),
         notices:ready.map(d=>readyDedupeNotice(d))}}
'''
        code = ("const vm=require('vm');const ctx=vm.createContext({console,URL,JSON,String,Number,Array,Object,Set,Map,Date});"
                "vm.runInContext(" + json.dumps(AFF) + ",ctx);"
                "vm.runInContext(" + json.dumps(stubs + helpers + draft + ready) + ",ctx);"
                "console.log(JSON.stringify(vm.runInContext(" + json.dumps(body) + ",ctx)));")
        out = subprocess.run(['node', '-e', code], capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        lines = [l for l in out.stdout.split('\n') if l.startswith('{')]
        return json.loads(lines[-1])

    def test_saved_lead_matching_already_posted_item_still_shows(self):
        body = r'''
leads=[STARBUCKS,OTHER];
for(const k of identityKeys(POSTED))postedCloud.set(k,POSTED);
saveLink(STARBUCKS);
console.log(JSON.stringify(status()))
'''.replace('STARBUCKS', json.dumps(STARBUCKS)).replace('OTHER', json.dumps(OTHER)).replace('POSTED', json.dumps(POSTED_STARBUCKS))
        r = self.run_js(body)
        self.assertEqual(r['ready'], [STARBUCKS['title']])
        self.assertEqual(r['hiddenInLeads'], [STARBUCKS['title']])
        self.assertIn('Already posted', r['notices'][0])

    def test_saved_lead_matching_scanner_deal_still_shows(self):
        body = r'''
const lead={title:'Apple Watch SE 3 GPS 40mm Smartwatch W/ Heart Rate Monitor $199.99',url:'https://slickdeals.net/f/1',asin:'B0HJ9ZNRKT',retailer:'Amazon',price:199.99};
leads=[lead,OTHER];
allScannedProducts=[{asin:'B0HJ9ZNRKT',title:'Apple Watch SE 3',price:199.99}];
saveLink(lead);
console.log(JSON.stringify(status()))
'''.replace('OTHER', json.dumps(OTHER))
        r = self.run_js(body)
        self.assertEqual(len(r['ready']), 1)
        self.assertEqual(r['hiddenInLeads'], [r['ready'][0]])

    def test_unsaved_lead_is_not_in_ready(self):
        body = r'''
leads=[STARBUCKS,OTHER];
console.log(JSON.stringify(status()))
'''.replace('STARBUCKS', json.dumps(STARBUCKS)).replace('OTHER', json.dumps(OTHER))
        r = self.run_js(body)
        self.assertEqual(r['ready'], [])
        self.assertEqual(r['hiddenInLeads'], [])

    def test_rescan_changes_lead_key_saved_lead_still_in_ready(self):
        body = r'''
leads=[STARBUCKS];
saveLink(STARBUCKS);
// Hourly rescan resolves the Amazon ASIN, so the lead key changes from product:<hip2save url> to asin:...
leads=[{...STARBUCKS,asin:'B0STARBUCK',productUrl:'https://www.amazon.com/dp/B0STARBUCK'}];
console.log(JSON.stringify({...status(),newKey:communityLeadKey(leads[0])}))
'''.replace('STARBUCKS', json.dumps(STARBUCKS))
        r = self.run_js(body)
        self.assertTrue(r['newKey'].startswith('asin:'))
        self.assertEqual(r['ready'], [STARBUCKS['title']])
        self.assertEqual(r['hiddenInLeads'], [STARBUCKS['title']])

    def test_lead_rolled_off_feed_still_in_ready_from_snapshot(self):
        body = r'''
leads=[STARBUCKS,OTHER];
saveLink(STARBUCKS);
leads=[OTHER];
console.log(JSON.stringify(status()))
'''.replace('STARBUCKS', json.dumps(STARBUCKS)).replace('OTHER', json.dumps(OTHER))
        r = self.run_js(body)
        self.assertEqual(r['ready'], [STARBUCKS['title']])

    def test_pass_remove_still_hides_saved_lead(self):
        body = r'''
leads=[STARBUCKS];
saveLink(STARBUCKS);
passCommunityLead(communityLeadKey(STARBUCKS),STARBUCKS.title);
console.log(JSON.stringify(status()))
'''.replace('STARBUCKS', json.dumps(STARBUCKS))
        r = self.run_js(body)
        self.assertEqual(r['ready'], [])

    def test_all_saved_leads_land_in_ready(self):
        body = r'''
leads=[STARBUCKS,OTHER,{title:'Apple Watch SE 3 GPS 40mm Smartwatch W/ Heart Rate Monitor $199.99',asin:'B0HJ9ZNRKT',url:'https://slickdeals.net/f/1',retailer:'Amazon',price:199.99}];
for(const k of identityKeys(POSTED))postedCloud.set(k,POSTED);
allScannedProducts=[{asin:'B0HJ9ZNRKT',title:'Apple Watch SE 3',price:199.99}];
for(const d of leads)saveLink(d);
const s=status();
console.log(JSON.stringify({...s,total:leads.length}))
'''.replace('STARBUCKS', json.dumps(STARBUCKS)).replace('OTHER', json.dumps(OTHER)).replace('POSTED', json.dumps(POSTED_STARBUCKS))
        r = self.run_js(body)
        self.assertEqual(len(r['ready']), r['total'])
        self.assertEqual(len(r['hiddenInLeads']), r['total'])


class Wiring(unittest.TestCase):
    def test_save_link_stores_snapshot(self):
        apply = extract('function applyCardProductLink(', 'function communityDealLink(')
        self.assertIn('patch.leadSnapshot=communityLeadSnapshot(leadForKey)', apply)

    def test_leads_hidden_only_when_in_ready(self):
        sent = extract('function sentToReadyKeys()', 'function isLeadSentToReady(')
        self.assertIn('communityPostingItems()', sent)


if __name__ == '__main__':
    unittest.main()
