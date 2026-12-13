// A conversation's Workspaces tab (views/SandboxView.tsx): each mounted
// Workspace drawn with the Sandbox page's pane (machines/WorkspacePane.tsx,
// TerminalPane: terminal, Changes, Files, Commit), and a + that mounts one of
// the conversation's project (machines/MountForProject.tsx, the Mount form with
// the project fixed). The Machines context reaches the views through the slot.
//   node --test test/chat-workspaces.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = (path) => readFileSync(join(root, path), 'utf8')
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-chat-workspaces-'))
await build({ absWorkingDir: root, entryPoints: ['src/client/views/model.ts'], outfile: join(out, 'm.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error' })
const M = await import(pathToFileURL(join(out, 'm.mjs')).href)
test.after(() => rmSync(out, { recursive: true, force: true }))

test('a tool result is split: output, stderr, the exit code as the pill, the sandbox refusal as one note', () => {
  const r = M.toolResult('partial\n[stderr]\nerror: Operation not permitted\n[sandbox: file access denied under workspace-write mode]\n[sandbox: escalation available — retry]\n[exit code: 125]')
  assert.deepEqual(r, { stdout: 'partial', stderr: 'error: Operation not permitted', exit: 125, sandbox: 'file access denied under workspace-write mode' })
  assert.deepEqual(M.toolResult('hello'), { stdout: 'hello', stderr: '', exit: undefined, sandbox: null })
})

test('the tab draws each Workspace with the Sandbox page\'s pane; its own read-only log is gone', () => {
  const view = src('src/client/views/SandboxView.tsx')
  assert.match(view, /renderPane=\{\(\{ ws, place \}\) => <WorkspacePane key=\{ws\.id\} api=\{api\} ws=\{ws\} place=\{place\} agentName=\{agentName\} onChanged=\{all\.reload\} \/>\}/)
  assert.match(view, /renderPane: \(current: \{ ws: MountedWorkspace, place: MountPlace \}\) => ReactNode/, 'every page passes its pane')
  assert.doesNotMatch(view, /WorkspaceTerminal/)
  assert.equal(existsSync(join(root, 'src/client/views/WorkspaceTerminal.tsx')), false)
  // the project page draws the same pane
  assert.match(src('src/client/storage/ProjectSandboxes.tsx'), /import \{ WorkspacePane \} from '\.\.\/machines\/WorkspacePane\.tsx'/)
})

test('the Machines context reaches the views: the face through the inject, its sources as the slot\'s hooks', () => {
  const index = src('src/client/views/index.tsx')
  assert.match(index, /export function registerViews\(ctx: any, api: LayerfsApi, machinesShare: MachinesShare\)/)
  assert.match(index, /const \{ hooks: machineHooks, \.\.\.face \} = machinesShare\.face/)
  assert.match(index, /machines, hooks: machineHooks,/)
  assert.match(src('src/client/index.tsx'), /registerViews\(ctx, api, machines\)/)
  const view = src('src/client/views/SandboxView.tsx')
  assert.match(view, /return machines \? <MachinesProvider props=\{machines\}>\{body\}<\/MachinesProvider> : body/)
})

test('+ mounts a Workspace of the active project, forked from the session\'s newest Branch in it, and chooses it', () => {
  const view = src('src/client/views/SandboxView.tsx')
  assert.match(view, /<MountForProjectDialog project=\{activeProject\.project\} branch=\{openingBranch\(activeProject\)\}/)
  assert.match(view, /session=\{root\} onMounted=\{\(ws\) => \{ setMounting\(null\); setFocus\(ws\); all\.reload\(\) \}\}/)
  assert.match(view, /useEffect\(\(\) => \{ if \(focus\) setPick\(focus\) \}, \[focus\]\)/)
  // the + in the list's head, and the empty state's button
  assert.equal((view.match(/onClick=\{onMount\} data-mount-open/g) ?? []).length, 2)
  const dialog = src('src/client/machines/MountForProject.tsx')
  // machine first: every machine's fit for the project, its Sandboxes (never a session's own) under the chosen one
  assert.match(dialog, /machineFit\(m, fixed, pg, /)
  assert.match(dialog, /mountTargets\(fleet\?\.sandboxes \?\? \[\], null\)/)
  assert.match(dialog, /project=\{project\} branch=\{branch\}/)
  // the machines view is read while the dialog is open (outside Center nothing polls it)
  assert.match(dialog, /useEffect\(\(\) => activate\(\), \[activate\]\)/)
  // the Mount form: the project fixed, the Branch preferred and forked, no other project's Recent chips
  const form = src('src/client/machines/SandboxTerminals.tsx')
  assert.match(form, /const \[project, setProject\] = useState\(fixed \?\? ''\)/)
  assert.match(form, /const \[branch, setBranch\] = useState\(fixed && preferred \? preferred : ''\)/)
  assert.match(form, /const \[fork, setFork\] = useState\(!!\(fixed && preferred\)\)/)
  assert.match(form, /fixed \? \[\] : recentPicks\(/)
  assert.match(form, /disabled=\{busy \|\| !!fixed \|\| !projects\.groups\?\.length\}/)
  assert.match(form, /hint=\{fixed \? undefined :/, 'other machines\' Stores say nothing when the project is fixed')
})

test('Sandbox terminal: commands older than the mount (an earlier Workspace of the same name) are not shown', () => {
  const pane = src('src/client/machines/TerminalPane.tsx')
  assert.match(pane, /const since = mountedAt \?\? ws\.mountedAt \?\? null/)
  assert.match(pane, /filter\(\(e\) => e\.startedAt >= since - 1000\)/)
  assert.match(src('src/client/machines/model.ts'), /mountedAt\?: number \| null/)
})

test('a chat tab mounts for its conversation\'s agent (caller dsh_<root>); a machine or project page mounts as the app', async () => {
  await build({ absWorkingDir: root, entryPoints: ['src/client/views/mount-choice.ts'], outfile: join(out, 'mc.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error' })
  const C = await import(pathToFileURL(join(out, 'mc.mjs')).href)
  const ws = { id: 'node24:work-fork-3', name: 'work-fork-3', session: false, running: [], caller: 'dsh_session-abc' }
  const none = new Set()
  assert.equal(C.sessionMounted(ws, new Set(['session-abc']), none), true, 'mounted as the conversation: its own')
  assert.equal(C.sessionMounted({ ...ws, caller: 'dsh-admin' }, new Set(['session-abc']), none), false, 'the app\'s mount is no conversation\'s')
  assert.equal(C.sessionMounted({ ...ws, session: true }, new Set(['session-abc']), none), false, 'dsh\'s own session Workspace never is')
  // the request: only the conversation's dialog names a session
  const dialog = src('src/client/machines/MountForProject.tsx')
  assert.match(dialog, /branchName=\{branchName\} session=\{session\} onCancel=\{onClose\}/)
  const form = src('src/client/machines/SandboxTerminals.tsx')
  assert.match(form, /\.\.\.\(session \? \{ session \} : \{\}\),\n\s*\}\)/)
  assert.doesNotMatch(src('src/client/storage/MachineWorkspaces.tsx'), /session=\{/, 'a machine\'s tab mounts as the app')
  assert.doesNotMatch(src('src/client/views/SandboxView.tsx'), /chat-mounts|mountedHere/, 'no browser-kept list: LayerFS records the owner')
})

test('a chat tab shows the picker\'s project only; the filter is its one difference from a machine\'s tab', async () => {
  await build({ absWorkingDir: root, entryPoints: ['src/client/views/mount-choice.ts'], outfile: join(out, 'mc2.mjs'), bundle: true, format: 'esm', platform: 'node', target: 'node24', logLevel: 'error' })
  const C = await import(pathToFileURL(join(out, 'mc2.mjs')).href)
  const ws = (id, project) => ({ id, name: id, session: false, running: [], ...(project ? { project } : {}) })
  const places = [
    { sandbox: 'work', machine: 'docker', host: false, state: 'ready', workspaces: [ws('work:a', 'p/layerfs'), ws('work:b', 'p/dsh'), ws('work:c')] },
    { sandbox: 'dsh', machine: 'docker', host: false, state: 'ready', workspaces: [ws('dsh:d', 'p/dsh'), ws('dsh:e', 'p/dsh')] },
  ]
  const r = C.inProject(places, 'p/layerfs')
  assert.deepEqual(r.places.map((p) => [p.sandbox, p.workspaces.map((w) => w.id)]), [['work', ['work:a', 'work:c']]], 'the project\'s (and unknown ones) stay; a Sandbox left empty goes')
  assert.deepEqual(r.others, [['p/dsh', 3]])
  assert.deepEqual(C.inProject(places, 'p/none').others, [['p/layerfs', 1], ['p/dsh', 3]])
  const view = src('src/client/views/SandboxView.tsx')
  assert.match(view, /inProject\(all\.places\.map\(\(p\) => \(\{ \.\.\.p, workspaces: p\.workspaces\.filter\(\(ws\) => sessionMounted\(ws, mine, used, binding\?\.ws\)\) \}\)\), activeProject\.project\)/)
  assert.match(view, /<MountsView api=\{api\} t=\{t\} project=\{activeProject\.project\}/)
  assert.doesNotMatch(view, /onChoose=\{chose\}/, 'choosing a row no longer switches the project: the picker decides')
  // the Sandbox heading's ⋯ as on a machine's tab: Mount in it, Diagnose, Delete
  assert.match(view, /placeActions=\{placeActions\}/)
  assert.match(view, /machines\.t\('sbWorkspaceMount'\)[\s\S]*machines\.t\('actDiagnose'\)[\s\S]*machines\.t\('actDelete'\)/)
  assert.match(view, /<DeleteSandboxDialog name=\{deleting\} onClose=/)
  assert.match(view, /sandbox=\{mounting\.sandbox\}/)
})
