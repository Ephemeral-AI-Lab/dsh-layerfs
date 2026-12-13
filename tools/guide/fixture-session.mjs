#!/usr/bin/env node
// Guide fixture: one ordinary DSH session that binds LayerFS projects by use
// (docs/specs/sessions-bind-by-use.md), on a dev server started with the fake-llm
// overlay (the keyless scripted model). Its turns run `"$DSH_LAYERFS_CLI"` calls:
// fork a task Branch in <store>/<project> and write files there; (with a second
// project) fork and write that one too; write the first again; mount the task
// Branch on this host as Workspace host:gn-notes, run a command there and commit
// it, then make one refused call (`sandbox get notes-box`: NotFound); last, one
// turn that writes both projects (a checkpoint with two entries), the first last,
// so the session is bound to both and the first is its newest call.
//   DSH_LAYERFS_DEV_DIR=<dev dir> node tools/guide/fixture-session.mjs <store>/<project> [<store>/<project2>] [--branch <name>]
// Prints the session id. The projects must exist on that dev server.
import { openDev, runTurn } from '../e2e-lib.mjs'

const args = process.argv.slice(2)
const flag = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : fallback }
const branch = flag('--branch', 'guide-notes')
const [project, second] = args
if (!project?.includes('/')) { console.error('usage: fixture-session.mjs <store>/<project> [<store>/<project2>] [--branch <name>]'); process.exit(2) }
const L = '"$DSH_LAYERFS_CLI"'
const write = (p, path, text, message) => `printf '%s\\n' ${JSON.stringify(text)} | ${L} file write ${p} ${branch} ${path} -m ${JSON.stringify(message)} >/dev/null`
const bash = (command) => `bash: ${command}`

const { browser, page, logs } = await openDev()
try {
  const turns = [
    bash(`${L} branch fork ${project} ${branch} main >/dev/null && ${write(project, '/notes/guide.md', '# Guide notes\n\nWritten by the guide fixture.', 'Add guide notes')}`),
    bash(`${write(project, '/notes/draft.txt', 'first draft', 'Start a draft')} && ${L} file list ${project} ${branch} /notes`),
    ...(second ? [bash(`${L} branch fork ${second} ${branch} main >/dev/null && ${write(second, '/NOTES.md', 'Read by the guide session.', 'Add NOTES.md')}`)] : []),
    bash(`${write(project, '/notes/draft.txt', 'first draft\nsecond draft', 'Extend the draft')} && ${L} file read ${project} ${branch} /notes/draft.txt`),
    bash(`${L} workspace mount ${project} ${branch} --host --name gn-notes`),
    bash(`${L} workspace exec host:gn-notes 'printf "third draft\\n" >> notes/draft.txt && cat notes/draft.txt' && ${L} workspace commit host:gn-notes -m 'Third draft, from the Workspace' && ${L} sandbox get notes-box`),
    ...(second ? [bash(`${write(second, '/SHELF.md', 'Shelved by the guide.', 'Add SHELF.md')} && ${write(project, '/notes/index.md', '# Index', 'Add an index')}`)] : []),
  ]
  let sessionId
  for (const [i, message] of turns.entries()) {
    const turn = await runTurn(page, { message, newSession: i === 0, timeoutMs: 120000 })
    if (!turn.ok) throw new Error(`turn failed: ${turn.error}`)
    sessionId ??= turn.sessionId
    await page.waitForTimeout(1500)
  }
  console.log(JSON.stringify({ sessionId }))
  // Rename it "Handbook notes" with DSH's row menu (Rename): the guide's shots name it so.
} catch (error) {
  console.error(String(error?.stack ?? error), logs.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
