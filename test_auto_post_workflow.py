import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SCAN = (ROOT / '.github/workflows/amazon-scan.yml').read_text()
DEPLOY = (ROOT / '.github/workflows/deploy-cloudflare-publisher.yml').read_text()
WORKER = (ROOT / 'cloudflare/daily-drops-publisher-worker.js').read_text()
INDEX = (ROOT / 'index.html').read_text()


class AutoPostWorkflowTests(unittest.TestCase):
    def test_scan_calls_worker_after_publishing_without_blocking(self):
        self.assertIn('Auto-post new scanner deals to Telegram', SCAN)
        step = SCAN.split('Auto-post new scanner deals to Telegram', 1)[1]
        self.assertIn('continue-on-error: true', step)
        self.assertIn("github.event_name != 'push'", step)
        self.assertIn('secrets.AUTO_POST_SECRET', step)
        self.assertIn('/api/auto-post', step)
        # the step runs after the scan data is published
        self.assertGreater(SCAN.index('Auto-post new scanner deals'), SCAN.index('Publish research data with retry'))

    def test_scanner_budget_and_cron_are_unchanged(self):
        self.assertIn("AMAZON_SCAN_REQUEST_BUDGET: '160'", SCAN)
        self.assertIn("cron: '11,41 * * * *'", SCAN)
        self.assertIn('11,41 * * * *', DEPLOY)

    def test_secret_is_never_written_into_files(self):
        for text in (SCAN, DEPLOY, WORKER, INDEX):
            self.assertIsNone(re.search(r'AUTO_POST_SECRET\s*[:=]\s*[\'"][A-Za-z0-9]{16,}', text))
        self.assertIn('AUTO_POST_SECRET', DEPLOY)
        self.assertIn('cloudflare/auto-post.test.mjs', DEPLOY)

    def test_worker_only_auto_posts_verified_scanner_deals(self):
        self.assertIn('function selectAutoDeals', WORKER)
        self.assertIn("'not_amazon_or_walmart'", WORKER)
        self.assertIn("'possible_glitch'", WORKER)
        self.assertIn('sendTelegramDeal(env,d)', WORKER)  # single caption path shared with the manual flow

    def test_dashboard_marks_auto_sent_deals(self):
        self.assertIn('matchTelegramAuto', INDEX)
        self.assertIn('telegramAuto', INDEX)


if __name__ == '__main__':
    unittest.main()
