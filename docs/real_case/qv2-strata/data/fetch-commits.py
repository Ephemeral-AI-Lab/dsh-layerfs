"""Save every Commit record of a LayerFS project, deduplicated by id.

Usage: LAYERFS_CLI=<pinned layerfs> LAYERFS_BUNDLE=<pinned linux bundle> \
       python3 fetch-commits.py <store/project> [out.json]

Run with the same pinned runtime the project was built with (here
2.0.0-8134bc02b50f); a bare `layerfs` from another build is refused.
Run summarize.py on that build's records. Newer builds keep their own
record fields and may also require LAYERFS_CALLER.
"""
import json, os, subprocess, sys

cli = os.environ['LAYERFS_CLI']
project = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else 'commits.json'


def call(*args):
    return json.loads(subprocess.check_output([cli, *args], timeout=120))


# The case-study build supports help --json, but its list calls always
# return JSON and reject that switch. Current builds also page by cursor.
explicit_json = any(s['name'] == '--json' for s in call('help', '--json')['switches'])


def pages(family, *args):
    if explicit_json:
        cursor = []
        while True:
            page = call(family, 'list', '--json', '--detail', '--limit', '1000',
                        *cursor, '--', project, *args)
            yield from page['items']
            if not page.get('next_cursor'):
                return
            cursor = ['--cursor', page['next_cursor']]

    pos = 0
    while True:
        d = call(family, 'list', '--page-size', '1000', '--page-pos', str(pos),
                 '--', project, *args)
        yield from d['items']
        nxt = d.get('next') or d.get('next_page_pos') or d.get('page', {}).get('next')
        if not nxt or not d['items']:
            return
        pos = nxt if isinstance(nxt, int) else pos + len(d['items'])


branches = [b['branch'] if explicit_json else b['name'] for b in pages('branch')]
seen = {}
for b in branches:
    for c in pages('commit', b):
        seen.setdefault(c['commit'] if explicit_json else c['id'], c)
with open(out, 'w') as dest:
    json.dump(list(seen.values()), dest)
print(f'{len(branches)} Branches, {len(seen)} distinct Commits -> {out}')
