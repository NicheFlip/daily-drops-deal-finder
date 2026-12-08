"""GB-19: Pages publish is split into build (upload) and deploy jobs, never cancelled midway, and retries the deploy."""
import unittest
from pathlib import Path
import yaml

ROOT = Path(__file__).parent
WF = yaml.safe_load((ROOT / '.github/workflows/publish-site.yml').read_text(encoding='utf-8'))


def triggers(wf):
    return wf.get('on', wf.get(True))


class PagesPublishWorkflow(unittest.TestCase):
    def test_concurrency_never_cancels_a_running_publish(self):
        self.assertEqual(WF['concurrency']['group'], 'pages')
        self.assertIs(WF['concurrency']['cancel-in-progress'], False)

    def test_upload_and_deploy_are_separate_jobs_with_needs(self):
        jobs = WF['jobs']
        self.assertIn('build', jobs)
        self.assertIn('deploy', jobs)
        needs = jobs['deploy'].get('needs')
        self.assertIn('build', needs if isinstance(needs, list) else [needs])
        build_uses = [s.get('uses', '') for s in jobs['build']['steps']]
        deploy_uses = [s.get('uses', '') for s in jobs['deploy']['steps']]
        self.assertTrue(any(u.startswith('actions/upload-pages-artifact@') for u in build_uses))
        self.assertFalse(any(u.startswith('actions/deploy-pages@') for u in build_uses))
        self.assertTrue(any(u.startswith('actions/deploy-pages@') for u in deploy_uses))
        self.assertFalse(any(u.startswith('actions/upload-pages-artifact@') for u in deploy_uses))
        self.assertEqual(jobs['deploy']['environment']['name'], 'github-pages')

    def test_artifact_name_matches(self):
        jobs = WF['jobs']
        upload = next(s for s in jobs['build']['steps'] if s.get('uses', '').startswith('actions/upload-pages-artifact@'))
        self.assertEqual(upload.get('with', {}).get('name', 'github-pages'), 'github-pages')
        for s in jobs['deploy']['steps']:
            if s.get('uses', '').startswith('actions/deploy-pages@'):
                self.assertEqual(s.get('with', {}).get('artifact_name', 'github-pages'), 'github-pages')

    def test_deploy_retries_after_waiting(self):
        steps = WF['jobs']['deploy']['steps']
        deploys = [s for s in steps if s.get('uses', '').startswith('actions/deploy-pages@')]
        self.assertGreaterEqual(len(deploys), 2)
        self.assertTrue(deploys[0].get('continue-on-error'))
        retries = deploys[1:]
        for r in retries:
            self.assertIn("steps.deployment.outcome == 'failure'", str(r.get('if', '')))
        waits = [s for s in steps if str(s.get('run', '')).startswith('sleep')]
        self.assertTrue(waits)

    def test_triggers_unchanged(self):
        on = triggers(WF)
        self.assertIn('workflow_dispatch', on)
        self.assertIn('main', on['push']['branches'])
        self.assertIn('data/**', on['push']['paths'])
        self.assertIn('Hourly deal lead scan', on['workflow_run']['workflows'])
        self.assertEqual(WF['jobs']['build']['if'], "github.event_name != 'workflow_run' || github.event.workflow_run.conclusion == 'success'")

    def test_only_one_pages_publisher(self):
        publishers = [p.name for p in (ROOT / '.github/workflows').glob('*.yml') if 'deploy-pages' in p.read_text(encoding='utf-8')]
        self.assertEqual(publishers, ['publish-site.yml'])


if __name__ == '__main__':
    unittest.main()
