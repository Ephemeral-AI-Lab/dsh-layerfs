// Regression tests for PB-03 (P1-4 MachineDetail layout, P1-3 ProjectDialog Store conflict,
// P1-5 host typography, P1-1 e2e-crawl Doctor navigation).
// Fails on base 9db0c5e and passes after PB-03 changes.
//   node --test test/pb03-p1-polish.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as setupModel from '../src/client/projects/setup/model.ts'
import { locales as setupLocales } from '../src/client/projects/setup/locale.ts'

const PROJECT_NAME = /^[a-z0-9](?:[a-z0-9_.-]{0,61}[a-z0-9])?$/

const root = fileURLToPath(new URL('..', import.meta.url))
const src = (rel) => readFileSync(join(root, rel), 'utf8')

test('P1-4: MachineDetail opens on the tab bar for all machines (head in Overview, controls in the bar) and unifies factRow card styling', () => {
  const detail = src('src/client/machines/MachineDetail.tsx')
  assert.doesNotMatch(detail, /const docker = m\.platform === 'docker'/, 'must not bifurcate page layout on docker platform')
  assert.doesNotMatch(detail, /\{docker && machineHead\}/, 'PageHead must not be docker-only above TabBar')
  assert.doesNotMatch(detail, /m\.platform !== 'docker' && tab !== 'overview'/, 'persistent PageHead removes non-docker notice power fallback')
  assert.doesNotMatch(detail, /data-docker=/, 'factRow must not special-case docker')
  // a machine's head (name, state, Start/Stop and ⋯ next to the name) and its resources top every tab; the host keeps its Overview's head
  // and its controls at the tab bar's end (machine page redesign, 2026-12-11)
  assert.match(detail, /<Page label=\{name\}>\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?\{!host \? \(\s*<div className=\{css\.ovHead\} data-machine-head=\{m\.name\}>\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?\{machineHead\}\s*<\/div>\s*\)\s*: tab !== 'overview' && <h1 className=\{css\.srOnly\}>\{hostTitle\}<\/h1>\}\s*<TabWarnings/,
    'the head (with its resources line), then the tab bar, opens every machine page')
  assert.match(detail, /<\/TabWarnings>\s*\{banners\}/, 'machine status banners appear directly after the tab bar')
  assert.match(detail, /aria-labelledby=\{`\$\{ids\}-overview`\}>\s*<div className=\{css\.ovHead\}>\{machineHead\}<\/div>/, 'the Overview tab opens on the machine head')
  assert.match(detail, /badge=\{host \? undefined : headBadge\}\s*actions=\{host \? undefined : machineActions\}/, 'a machine\'s state, power and ⋯ sit next to its name')
  assert.match(detail, /data-machine-controls=\{m\.name\}>[\s\S]*?\{host \? headBadge : null\}\s*\{host \? machineActions : null\}/, 'the host\'s stay in the tab bar actions')

  const css = src('src/client/machines/machines.module.css')
  assert.doesNotMatch(css, /\.factRow\[data-docker\]/, 'factRow card styling must apply to all machines, not only [data-docker]')
  assert.match(css, /\.factRow\s*\{[^}]*display:\s*grid;[^}]*border:\s*0\.5px solid/s, 'shared .factRow uses the bordered card grid')
})

test('P1-3: resolveNewStoreName auto-renames on Store collision while keeping clean state untouched', () => {
  assert.equal(typeof setupModel.resolveNewStoreName, 'function', 'exports resolveNewStoreName helper')
  const view = { stores: [{ name: 'demo-store' }, { name: 'taken' }, { name: 'taken-2' }] }

  const clean = setupModel.resolveNewStoreName('my-app', null, view)
  assert.deepEqual(clean, {
    slugTaken: false,
    autoName: 'my-app',
    chosenName: 'my-app',
    showField: false,
    conflictNotice: false,
  })

  const clash = setupModel.resolveNewStoreName('demo-store', null, view)
  assert.deepEqual(clash, {
    slugTaken: true,
    autoName: 'demo-store-2',
    chosenName: 'demo-store-2',
    showField: true,
    conflictNotice: true,
  })

  const multiClash = setupModel.resolveNewStoreName('taken', null, view)
  assert.equal(multiClash.autoName, 'taken-3')
  assert.equal(multiClash.chosenName, 'taken-3')
  assert.equal(multiClash.conflictNotice, true)

  const edited = setupModel.resolveNewStoreName('demo-store', 'custom-store', view)
  assert.deepEqual(edited, {
    slugTaken: true,
    autoName: 'demo-store-2',
    chosenName: 'custom-store',
    showField: true,
    conflictNotice: false,
  })

  const emptySlug = setupModel.resolveNewStoreName('', null, view)
  assert.equal(emptySlug.showField, false)
  assert.equal(emptySlug.conflictNotice, false)
})

test('P1-3: ProjectDialog keeps Project Name valid on Store collision, shows editable Store name and prominent notice in EN/ZH', () => {
  const dialog = src('src/client/projects/setup/ProjectDialog.tsx')
  assert.doesNotMatch(dialog, /nameError\s*=[^\n]*storeTaken/, 'Project Name must not error when an existing Store shares the slug')
  assert.match(dialog, /resolveNewStoreName\(/, 'ProjectDialog delegates Store collision resolution to resolveNewStoreName')
  assert.match(dialog, /className=\{css\.storeConflictNotice\}[^>]*role="status"/, 'renders prominent status notice when auto-renaming a colliding Store')
  assert.match(dialog, /storeNameAutoHint/, 'uses localized auto-rename conflict copy')

  const css = src('src/client/projects/setup/dialog.module.css')
  assert.match(css, /\.storeConflictNotice\s*\{[^}]*--lf-tone-warning-fg/s, 'conflict notice uses the semantic warning tone')
  assert.doesNotMatch(css, /\.storeConflictNotice\s*\{[^}]*background/s, 'conflict notice is words in the tone, not a tinted box (design spec 1)')

  for (const lang of ['en', 'zh']) {
    const dict = setupLocales[lang]
    assert.ok(dict.storeNameAutoHint, `${lang} defines storeNameAutoHint`)
    assert.match(dict.storeNameAutoHint, /\{taken\}/, `${lang} storeNameAutoHint names the occupied Store`)
    assert.match(dict.storeNameAutoHint, /\{store\}/, `${lang} storeNameAutoHint names the auto-assigned Store`)
    assert.ok(dict.storeNameHint, `${lang} defines storeNameHint`)
  }
})

test('LayerFS text and technical values use the DSH interface typeface', () => {
  const root = join(fileURLToPath(new URL('..', import.meta.url)), 'src/client')
  const files = readdirSync(root, { recursive: true }).filter(file => file.endsWith('.css'))
  for (const file of files) {
    const styles = readFileSync(join(root, file), 'utf8')
    assert.doesNotMatch(styles, /var\(--(?:ds-font-family-code|dsw-font-mono)\b/, file)
    for (const [, family] of styles.matchAll(/font-family:\s*([^;}]+)/g)) {
      assert.ok(['inherit', 'var(--dsw-font-s-14-font-family, inherit)'].includes(family.trim()), file)
    }
  }
  assert.match(src('src/client/storage/Storage.module.css'), /\.shell\s*\{\s*font-family: var\(--dsw-font-s-14-font-family, inherit\)/)
})

test('P1-1: e2e-crawl navigates to Logs/Settings through the NavBar; the hidden Doctor page is not visited', () => {
  const crawl = src('test/e2e-crawl.mjs')
  assert.doesNotMatch(crawl, /Health, Logs and Settings/, 'must not target removed Health, Logs and Settings navigation')
  assert.doesNotMatch(crawl, /centerPage\('(Health|Doctor)'\)/, 'must not open the hidden Doctor page')
  assert.match(crawl, /centerPage\('Logs'\)/, 'opens Logs via NavBar')
})

test('P1-3 (FIX1): freeStoreName and resolveNewStoreName handle 62/63-char names and multi-suffix collisions validly without hanging', () => {
  const name62 = 'a'.repeat(62)
  const res62 = setupModel.resolveNewStoreName(name62, null, { stores: [{ name: name62 }] })
  assert.equal(res62.slugTaken, true)
  assert.equal(res62.conflictNotice, true)
  assert.ok(res62.chosenName.length <= 63, `62-char candidate <= 63 chars: ${res62.chosenName}`)
  assert.match(res62.chosenName, PROJECT_NAME, `62-char candidate must satisfy NAME regex: ${res62.chosenName}`)
  assert.notEqual(res62.chosenName, name62)

  // Guard 63-char collision in a short-timeout subprocess so an infinite loop fails fast instead of hanging the test runner.
  const modelUrl = pathToFileURL(join(root, 'src/client/projects/setup/model.ts')).href
  const script = `
    import { freeStoreName, resolveNewStoreName } from ${JSON.stringify(modelUrl)};
    const name63 = 'a'.repeat(63);
    const r63 = resolveNewStoreName(name63, null, { stores: [{ name: name63 }] });
    const takenSingleDigit = [
      name63,
      ...Array.from({ length: 8 }, (_, i) => 'a'.repeat(61) + '-' + (i + 2)),
    ].map((name) => ({ name }));
    const multi10 = freeStoreName(name63, { stores: takenSingleDigit });
    const multi11 = freeStoreName(name63, { stores: [...takenSingleDigit, { name: 'a'.repeat(60) + '-10' }] });
    const sepBase = 'a'.repeat(60) + '-b';
    const sepRes = freeStoreName(sepBase, { stores: [{ name: sepBase }] });
    console.log(JSON.stringify({ r63, multi10, multi11, sepRes }));
  `
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 3000 })
  const { r63, multi10, multi11, sepRes } = JSON.parse(out.trim())
  assert.equal(r63.slugTaken, true)
  assert.equal(r63.conflictNotice, true)
  assert.equal(r63.chosenName, `${'a'.repeat(61)}-2`)
  assert.match(r63.chosenName, PROJECT_NAME)
  assert.equal(multi10, `${'a'.repeat(60)}-10`)
  assert.match(multi10, PROJECT_NAME)
  assert.equal(multi11, `${'a'.repeat(60)}-11`)
  assert.match(multi11, PROJECT_NAME)
  assert.equal(sepRes, `${'a'.repeat(60)}-2`)
  assert.match(sepRes, PROJECT_NAME)
})

test('P1-4 (FIX1): MachineDetail keeps one PowerButton in PageHead and omits duplicate power actions in LogPane and InspectFiles', () => {
  const detail = src('src/client/machines/MachineDetail.tsx')
  assert.doesNotMatch(detail, /unavailableAction\s*=/, 'InspectFiles must not render a second power button when PageHead already stays on top')
  assert.doesNotMatch(detail, /unavailable=\{state\.state === 'stopped' \? \{[^}]*action:\s*power/, 'LogPane unavailable banner must not render a second power button')
  assert.match(detail, /unavailable=\{state\.state === 'stopped' \? \{ message: t\('logMachineStopped'\) \} : null\}/, 'LogPane keeps the stopped explanation banner without duplicating power')
})
