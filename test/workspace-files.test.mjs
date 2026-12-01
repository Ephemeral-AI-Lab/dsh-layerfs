// A Workspace's Files panel: the folder route (src/host/routes/workspace-files.ts),
// which lays the Workspace's changes over the committed folder, and the panel's
// wiring (TerminalPane.tsx, WorkspaceFiles.tsx).
//   node --test test/workspace-files.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = mkdtempSync(join(root, 'lib', '.test-ws-files-'))
await build({ absWorkingDir: root, entryPoints: ['src/host/routes/workspace-files.ts'], outfile: join(out, 'wf.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'warning' })
const W = await import(pathToFileURL(join(out, 'wf.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))
const src = (p) => readFileSync(join(root, p), 'utf8')
const brief = (items) => items.map((e) => `${e.type === 'dir' ? 'd' : 'f'} ${e.name}${e.change ? ' ' + e.change : ''}${e.inside ? ' +' + e.inside : ''}`)

test('folder: changes over the committed entries; new folders added; changes below a folder counted; folders first', () => {
  const committed = [{ path: '/src/index.ts', type: 'file' }, { path: '/src/login.ts', type: 'file' }, { path: '/src/old.js', type: 'file' }, { path: '/src/auth', type: 'dir' }]
  const changes = [
    { path: '/src/login.ts', change: 'modified' }, { path: '/src/old.js', change: 'removed' }, { path: '/src/login.test.ts', change: 'added' },
    { path: '/src/auth/token.ts', change: 'modified' }, { path: '/src/new', change: 'added', type: 'dir' }, { path: '/src/new/a.ts', change: 'added' },
    // a folder whose own entry was on no page read: still new
    { path: '/src/gen/x.js', change: 'added' },
    // outside the folder, and the folder itself: not entries
    { path: '/README.md', change: 'modified' }, { path: '/src', change: 'modified', type: 'dir' }, { path: '/srcs/x', change: 'added' },
  ]
  assert.deepEqual(brief(W.folderOf('/src', committed, changes)), [
    'd auth +1', 'd gen added +1', 'd new added +1', 'f index.ts', 'f login.test.ts added', 'f login.ts modified', 'f old.js removed',
  ])
  assert.equal(W.folderOf('/', [{ path: '/src', type: 'dir' }], changes).find((e) => e.name === 'src').inside, 7)
})

const hostWith = (paged) => ({ discover: async () => ({ calls: paged ? [{ family: 'workspace', call: 'changes', options: [] }] : [], identity: { features: [] } }) })

test('folder route: every page of both reads, at the Commit given; a Layer `at` falls back to the Branch head; a new folder has no committed side', async () => {
  const sent = []
  const lfs = {
    file: { list: async (project, branch, path, o) => {
      sent.push(['file.list', path, o.at ?? null, o.cursor ?? null])
      if (path === '/made') throw Object.assign(new Error('no folder'), { code: 'NotFound' })
      if (o.at === 'layer1') throw Object.assign(new Error('no Commit'), { code: 'NotFound' })
      return o.cursor ? { items: [{ path: '/b.txt', type: 'file' }], next_cursor: null } : { items: [{ path: '/a.txt', type: 'file' }], next_cursor: 'P2' }
    } },
    workspace: { changes: async (ws, o) => {
      sent.push(['workspace.changes', o.path, o.cursor ?? null])
      return o.cursor ? { items: [{ path: '/made', change: 'added', type: 'dir' }], next_cursor: null, partial: false } : { items: [{ path: '/a.txt', change: 'modified' }], next_cursor: 'C2', partial: false }
    }, status: async () => ({ commit: 'layer1' }) },
  }
  const q = (s) => new URLSearchParams(s)
  const root = await W.workspaceFolder(hostWith(true), lfs, 'host:w', q('path=/&project=s/p&branch=agent&at=c0ffee12'))
  assert.deepEqual(brief(root.items), ['d made added', 'f a.txt modified', 'f b.txt'])
  assert.equal(root.at, 'c0ffee12')
  assert.deepEqual(sent.filter((s) => s[0] === 'workspace.changes').map((s) => s[2]), [null, 'C2'])
  sent.length = 0
  // no `at`: the status names the base; it is a Layer, so the Branch head is read
  const fresh = await W.workspaceFolder(hostWith(true), lfs, 'host:w', q('path=/&project=s/p&branch=agent'))
  assert.equal(fresh.at, null)
  assert.deepEqual(sent.filter((s) => s[0] === 'file.list').map((s) => s[2]), ['layer1', null, null])
  const made = await W.workspaceFolder(hostWith(true), lfs, 'host:w', q('path=/made/&project=s/p&branch=agent&at=c0ffee12'))
  assert.equal(made.path, '/made')
  assert.deepEqual(made.items, [])
})

test('folder route: refusals before any read; 501 without workspace.changes', async () => {
  const lfs = { file: { list: async () => assert.fail('read') }, workspace: { changes: async () => assert.fail('read'), status: async () => assert.fail('read') } }
  const q = (s) => new URLSearchParams(s)
  await assert.rejects(W.workspaceFolder(hostWith(true), lfs, 'host:w', q('path=/../etc&project=s/p&branch=a')), (e) => e.status === 400)
  await assert.rejects(W.workspaceFolder(hostWith(true), lfs, 'host:w', q('path=/')), (e) => e.status === 400)
  await assert.rejects(W.workspaceFolder(hostWith(false), lfs, 'host:w', q('path=/&project=s/p&branch=a')), (e) => e.status === 501 && e.code === 'Unsupported')
})

test('wiring: Terminal, Changes and Files are tabs of the IDE view; the folder is a GET, the file the change POST', () => {
  const pane = src('src/client/machines/TerminalPane.tsx')
  assert.match(pane, /WORKSPACE_VIEWS = \['terminal', 'changes', 'files'\] as const/)
  assert.match(pane, /role="tab"[^\n]*aria-selected=\{on\}[^\n]*aria-controls=/)
  assert.match(pane, /role="tabpanel"/)
  assert.match(pane, /<div className=\{css\.ideTerm\} hidden=\{view !== 'terminal'\}>\{terminal\}<\/div>/, 'the terminal stays mounted behind the other tabs')
  assert.match(pane, /view === 'files' && <WorkspaceFiles ws=\{ws\} tick=\{changesTick\} \/>/)
  assert.doesNotMatch(pane, /data-chip="(changes|files)"/, 'no chips open side panels any more')
  const panel = src('src/client/machines/WorkspaceFiles.tsx')
  assert.match(panel, /'GET', `\/api\/workspaces\/\$\{enc\(ws\.ws\)\}\/files\?path=/)
  assert.match(panel, /'POST', `\/api\/workspaces\/\$\{enc\(ws\.ws\)\}\/change`/)
  assert.match(panel, /refresh: \[tick\], cache: `ws-files:/)
  assert.match(src('src/host/routes/router.ts'), /sub === 'files' && method === 'GET'\) return workspaceFolder\(/)
})

test('wiring: another page can open a Workspace on a tab once (openWorkspaceAt: the pick, then a one-shot ask the pane clears)', () => {
  const terms = src('src/client/machines/SandboxTerminals.tsx')
  assert.match(terms, /export function openWorkspaceAt\(sandbox: string, ws: string, view: WorkspaceView = 'terminal'\): void \{\n\s*savePick\(sandbox, ws\)\n\s*askWorkspaceView\(sandbox, ws, view\)/)
  const pane = src('src/client/machines/TerminalPane.tsx')
  assert.match(pane, /useState<WorkspaceView>\(\(\) => \(layout === 'ide' \? askedWorkspaceView\(sandbox, ws\.ws\) \?\? 'terminal' : 'terminal'\)\)/, 'read without side effects')
  assert.match(pane, /sessionStorage\.removeItem\(VIEW_ASK_KEY \+ sandbox\)/, 'answered once')
})

test('wiring: a machine Files tab reads its Sandboxes\' Workspaces, pins them (a click opens the folders down to one), tints and counts them, opens their files as now/diff', () => {
  const files = src('src/client/machines/InspectFiles.tsx')
  assert.match(files, /readSandbox\(sb\)\.then\(\(info\) => \(info\.workspaces \?\? \[\]\)/)
  assert.match(files, /if \(live\) return readWorkspaceNow\(api, queue, live, ask, signal\)/)
  assert.match(files, /onClick=\{\(\) => reveal\(w\)\} data-files-mounted-ws/, 'a pinned Workspace opens the folders down to it')
  assert.match(files, /patch\(shown, \{ base: revealing\[revealing\.length - 1\]!, file: null \}\)/, 'a folder on the way that cannot be entered: the Workspace becomes the top')
  assert.match(files, /tone: 'workspace'/)
  assert.match(files, /mountsUnder\(entry\.path, mountRoots\)/)
  assert.match(files, /<FilePreview key=\{`\$\{file\}:\$\{fileTick\}`\} ws=\{liveFile\.info\}/)
  assert.match(files, /data-files-mounted\b/, 'the pinned list above the tree')
  const machine = src('src/client/machines/MachineDetail.tsx')
  assert.match(machine, /openWorkspaceAt\(sandbox, ws, 'files'\)/)
  assert.match(machine, /if \(sandbox === HOST_ENVIRONMENT\) setTab\('terminals'\)/)
  assert.match(src('src/client/files/FileTree.tsx'), /data-tree-tone=\{tone\}/)
})
