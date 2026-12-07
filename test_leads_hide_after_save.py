"""Leads tab: a lead whose product link was saved (sent to Ready to Post) disappears from Leads and stays gone."""
import json, pathlib, shutil, subprocess, unittest

ROOT = pathlib.Path(__file__).parent
INDEX = (ROOT / 'index.html').read_text(encoding='utf-8')
AFF = (ROOT / 'affiliate-links.js').read_text(encoding='utf-8')

LEAD_A = {'title': 'Snow Brush & Ice Scraper Only $4.99 on Amazon (Reg. $14)', 'url': 'https://hip2save.com/deals/snow-brush/',
          'source': 'Hip2Save', 'retailer': 'Amazon', 'price': 4.99}
LEAD_B = {'title': 'Viral Mystery Squishy Dumpling Only $4.97 on Walmart.com!', 'url': 'https://hip2save.com/deals/walmart-mystery-squishy-dumpling/',
          'source': 'Hip2Save', 'retailer': 'Walmart', 'price': 4.97}


def extract(start, end):
    i = INDEX.index(start)
    return INDEX[i:INDEX.index(end, i)]


@unittest.skipUnless(shutil.which('node'), 'node not installed')
class LeadsHideAfterSave(unittest.TestCase):
    def run_js(self, body):
        helpers = extract('function walmartIdFrom(', '\nfunction readCommunityMap(')
        draft = extract('const COMMUNITY_DRAFTS_KEY=', '\n// Leads whose product link was saved')
        sent = extract('// Leads whose product link was saved', '\nfunction isExactProductLink(')
        ready = extract('function readyDedupeNotice(', '\nfunction renderPostingQueue()')
        stubs = r'''
const store={};const localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
function communityKey(t){return String(t||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()}
function isSavableProductLink(v){return isSavableRetailerLink(v)}
function leadAsin(d){const a=String(d&&d.asin||'').toUpperCase();if(/^[A-Z0-9]{10}$/.test(a))return a;for(const raw of [d&&d.productUrl,d&&d.url]){const m=String(raw||'').match(/amazon\.com\/(?:[^\/]+\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})/i);if(m)return m[1].toUpperCase()}return ''}
const COMMUNITY_PASSED_KEY='dailyDropsCommunityPassedV1';
let leads=[];let data=null,allScannedProducts=[];const postedCloud=new Map();
function postingPickEntries(){return []}
'''
        code = ("const vm=require('vm');const ctx=vm.createContext({console,URL,JSON,String,Number,Array,Object,Set});"
                "vm.runInContext(" + json.dumps(AFF) + ",ctx);"
                "vm.runInContext(" + json.dumps(stubs + helpers + draft + sent + ready) + ",ctx);"
                "console.log(JSON.stringify(vm.runInContext(" + json.dumps(body) + ",ctx)));")
        out = subprocess.run(['node', '-e', code], capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        
        lines=[l for l in out.stdout.split('\n') if l.startswith('{')]
        return json.loads(lines[-1])

    def test_saved_lead_is_hidden_and_stays_hidden_after_rescan(self):
        body = r'''
leads=[LEAD_A,LEAD_B];
const keyA=communityLeadKey(LEAD_A);
const before=leads.filter(d=>!isLeadSentToReady(d));
// Save link on lead A (same patch the Save link button writes)
saveCommunityDraft(keyA,{customLink:affiliateUrl('https://link.amazon/B04gUneaA'),identityKeys:leadIdentityList(LEAD_A)});
const after=leads.filter(d=>!isLeadSentToReady(d)).map(d=>d.title);
// Hourly rescan: same deal comes back with a resolved ASIN (different key) and slightly new title casing
const rescanned=[{...LEAD_A,asin:'B0SNOWBRU1',productUrl:'https://www.amazon.com/dp/B0SNOWBRU1'},
                 {...LEAD_A,title:'HOT! Snow Brush & Ice Scraper Only $4.99 on Amazon (Reg. $14)'},
                 LEAD_B];
const afterRescan=rescanned.filter(d=>!isLeadSentToReady(d)).map(d=>d.title);
// "Reload": storage persists
const persisted=JSON.parse(localStorage.getItem('dailyDropsCommunityDraftsV1'));
// Undo / reset removes the saved link -> lead can show again
const all=readCommunityMap('dailyDropsCommunityDraftsV1');delete all[keyA].customLink;writeCommunityMap('dailyDropsCommunityDraftsV1',all);
const afterUndo=leads.filter(d=>!isLeadSentToReady(d)).length;
console.log(JSON.stringify({before:before.length,after,afterRescan,persistedKeys:Object.keys(persisted),afterUndo}))
'''.replace('LEAD_A', json.dumps(LEAD_A)).replace('LEAD_B', json.dumps(LEAD_B))
        r = self.run_js(body)
        self.assertEqual(r['before'], 2)
        self.assertEqual(r['after'], [LEAD_B['title']])
        # Same source URL -> still hidden even when the rescan adds an ASIN.
        self.assertNotIn(LEAD_A['title'], r['afterRescan'])
        self.assertIn(LEAD_B['title'], r['afterRescan'])
        self.assertEqual(r['afterUndo'], 2)


class LeadsHideWiring(unittest.TestCase):
    def test_render_leads_hides_saved_leads(self):
        render = extract('function renderLeads(', '// Community lead photo fallback')
        self.assertIn('const sentReady=sentToReadyKeys();', render)
        self.assertIn('!isLeadSentToReady(d,sentReady)', render)
        # Existing Leads filters stay.
        self.assertIn('!isCommunityPassed(communityLeadKey(d))', render)

    def test_save_records_identity_keys_and_toast(self):
        apply = extract('function applyCardProductLink(', 'function communityDealLink(')
        self.assertIn('identityKeys:leadForKey?leadIdentityList(leadForKey)', apply)
        self.assertIn("message:'Moved to Ready to Post ✓'", apply)

    def test_ready_to_post_still_requires_saved_link(self):
        posting = extract('function communityDraftIndex()', 'function renderPostingQueue()')
        self.assertIn("if(!draft||!isSavableProductLink(String(draft.customLink||'').trim()))continue", posting)


if __name__ == '__main__':
    unittest.main()
