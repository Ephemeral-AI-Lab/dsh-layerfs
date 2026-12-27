"""Run with python3 -m unittest discover -s test -p test_fetch_commits.py."""
import json
import os
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / 'docs/real_case/qv2-strata/data/fetch-commits.py'


class FetchCommits(unittest.TestCase):
    def fetch(self, responses):
        with TemporaryDirectory() as tmp:
            out = Path(tmp) / 'commits.json'
            with patch.dict(os.environ, LAYERFS_CLI='layerfs'), \
                    patch.object(sys, 'argv', [str(SCRIPT), 's/p', str(out)]), \
                    patch('subprocess.check_output', side_effect=map(json.dumps, responses)) as run:
                runpy.run_path(str(SCRIPT))
            calls = [call.args[0][1:] for call in run.call_args_list]
            self.assertEqual(calls[0], ['help', '--json'])
            return calls[1:], json.loads(out.read_text())

    def test_json_before_positionals_and_cursor(self):
        calls, records = self.fetch([
            {'switches': [{'name': '--json'}]},
            {'items': [{'branch': 'a'}], 'next_cursor': 'opaque=='},
            {'items': [{'branch': 'b'}]},
            {'items': [{'commit': 'shared'}]},
            {'items': [{'commit': 'shared'}, {'commit': 'other'}]},
        ])
        opts = ['list', '--json', '--detail', '--limit', '1000']
        self.assertEqual(calls, [
            ['branch', *opts, '--', 's/p'],
            ['branch', *opts, '--cursor', 'opaque==', '--', 's/p'],
            ['commit', *opts, '--', 's/p', 'a'],
            ['commit', *opts, '--', 's/p', 'b'],
        ])
        self.assertEqual(records, [{'commit': 'shared'}, {'commit': 'other'}])

    def test_case_study_build_only_accepts_json_on_discovery(self):
        calls, records = self.fetch([
            {'switches': [{'name': '--text'}]},
            {'items': [{'name': 'main'}]},
            {'items': [{'id': 'first'}], 'next_page_pos': 1},
            {'items': [{'id': 'last'}]},
        ])
        for words in calls:
            self.assertNotIn('--json', words)
        self.assertEqual(calls[-1], ['commit', 'list', '--page-size', '1000', '--page-pos', '1', '--', 's/p', 'main'])
        self.assertEqual(records, [{'id': 'first'}, {'id': 'last'}])
