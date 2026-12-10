// WorkspacePane (machines/WorkspacePane.tsx), review 2026-12-11:
// - on the machine page it offers no "Open on machine page" (it only chose the same Workspace again); elsewhere it does
// - Unmount asks first for a Workspace someone else mounted (its pane hands TerminalPane who, in words)
// - a Workspace LayerFS still lists but its Sandbox does not hold ("Not mounted now") can be unmounted from its pane
//   node --test test/workspace-pane-place.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, 'lib'), { recursive: true })
const out = mkdtempSync(join(root, 'lib', '.test-ws-pane-'))
test.after(() => rmSync(out, { recursive: true, force: true }))

// the pane's neighbours, stubbed: the Sandbox read answers `globalThis.__info`, TerminalPane draws its ⋯ items
const STUBS = {
  './Sandboxes.tsx': `export const useSandboxRead = () => ({ data: globalThis.__info, error: null, loading: false, reload: () => {} })`,
  './SandboxTerminals.tsx': `export const openWorkspaceAt = () => {}; export const useUsageTracks = () => new Map()`,
  './TerminalPane.tsx': `import { createElement } from 'react'
    export const TerminalPane = ({ moreItems, mountedBy }) => createElement('div', { 'data-terminal': '1', 'data-mounted-by': mountedBy ?? 'own' }, moreItems ? moreItems(() => {}) : null)`,
  './context.tsx': `export const useMachinesContext = () => ({ t: (k) => k, refusal: {} })`,
  '../projects/navigation.ts': `export const openStorage = () => {}`,
  '../ui/index.tsx': `import { createElement } from 'react'
    export const LoadError = () => null; export const Loading = () => null; export const uiCss = {}
    export const ConfirmDialog = ({ title }) => createElement('div', { role: 'dialog' }, title)`,
  './states.tsx': `import { createElement } from 'react'
    export const MachineEmpty = ({ title, action, ...rest }) => createElement('div', rest, title, action)`,
  '@deepseek-ai/dsh-client-ui-primitives': `import { createElement } from 'react'
    export const Button = ({ children, ...rest }) => createElement('button', rest, children)
    export const MenuItemButton = ({ children }) => createElement('div', { role: 'menuitem' }, children)`,
}
const stubs = {
  name: 'stubs',
  setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => (a.path in STUBS && a.importer.endsWith('WorkspacePane.tsx') ? { path: a.path, namespace: 'stub' } : null))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: STUBS[a.path], loader: 'js', resolveDir: root }))
  },
}
await build({
  absWorkingDir: root, entryPoints: ['src/client/machines/WorkspacePane.tsx'], outfile: join(out, 'pane.mjs'),
  bundle: true, format: 'esm', platform: 'node', target: 'node24', external: ['react', 'react-dom', 'react/jsx-runtime'],
  jsx: 'automatic', loader: { '.module.css': 'local-css', '.css': 'css' }, logLevel: 'error', plugins: [stubs],
})
const P = await import(pathToFileURL(join(out, 'pane.mjs')).href)

const ws = { id: 'box:work', name: 'work', branch: 'work', session: false, running: [] }
const place = { sandbox: 'box', machine: 'docker', host: false, state: 'ready', workspaces: [ws] }
const held = { name: 'box', state: 'ready', workspaces: [{ ws: 'box:work', name: 'work', path: '/w' }] }
const draw = (onMachinePage) => renderToStaticMarkup(createElement(P.WorkspacePane, { api: {}, ws, place, agentName: (x) => x, onChanged: () => {}, onMachinePage }))

test('the ⋯ menu offers Open on machine page away from it, never on the machine page itself', () => {
  globalThis.__info = held
  assert.match(draw(false), /termOpenOnMachine/)
  assert.doesNotMatch(draw(true), /termOpenOnMachine/, 'it was offered on the machine page (review 2026-12-11)')
})

test('a Workspace its Sandbox does not hold: the pane says so and offers Unmount (and Open on machine page only away from it)', () => {
  globalThis.__info = { ...held, workspaces: [] }
  const away = draw(false)
  assert.match(away, /data-ws-not-held="box:work"/)
  assert.match(away, /data-ws-not-held-unmount="box:work"/, 'it could only be retried, never cleared')
  assert.match(away, /termOpenOnMachine/)
  assert.doesNotMatch(draw(true), /termOpenOnMachine/)
})

test('who mounted it: the app or this conversation\'s agents are own; an agent, another client or an unnamed caller is not', () => {
  const by = (caller, mine) => {
    globalThis.__info = { ...held, workspaces: [{ ...held.workspaces[0], caller }] }
    const pane = createElement(P.WorkspacePane, { api: {}, ws, place, agentName: (id) => `name:${id}`, onChanged: () => {} })
    const html = renderToStaticMarkup(createElement(P.PaneShareContext.Provider, { value: { mine } }, pane))
    return /data-mounted-by="([^"]*)"/.exec(html)[1]
  }
  assert.equal(by('dsh-admin'), 'own')
  assert.equal(by('dsh_abc', new Set(['abc'])), 'own', 'this conversation\'s agent')
  assert.equal(by('dsh_abc_agent_sub', new Set(['abc'])), 'own', 'its subagent')
  assert.equal(by('dsh_abc'), 'name:abc', 'an agent of another conversation, by name')
  assert.equal(by('user_x'), 'user_x')
  assert.equal(by(null), 'alsoByOther', 'a caller LayerFS did not name is someone else\'s')
})
