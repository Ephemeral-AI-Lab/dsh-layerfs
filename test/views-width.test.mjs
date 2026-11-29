// Issue #56 T7: the conversation views fill their pane. Source assertions on
// the CSS Modules (no DOM), each one block-scoped: the declarations are parsed
// out of their own rule and comments are stripped first, so a comment or a
// neighbouring rule can never satisfy an assertion.
//
// At a8db35e (before T1/T3/T4) these fail: `.frame` measured `width: min(...)`
// from `--lfs-read-column`, a `.dataFrame` rule capped the data surfaces, the
// Sandbox `.page` centred itself at >=1024px, and the timeline lanes were 28px
// tall with the bar/tick at `top: 7px`.
//   node --test test/views-width.test.mjs test/trajectory-timeline-fold.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const view = (name) => readFileSync(join(root, 'src/client/views', name), 'utf8')
const stripped = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')

/* Every rule of a stylesheet, with the at-rule that encloses it (`''` is the
 * base layer), so a test can tell a base declaration from a media/container
 * override instead of matching text that happens to look right. */
function parseRules(css) {
  const text = stripped(css)
  const rules = []
  const walk = (chunk, at) => {
    let i = 0
    let start = 0
    while (i < chunk.length) {
      if (chunk[i] === '{') {
        const selector = chunk.slice(start, i).trim().replace(/\s+/g, ' ')
        let end = i + 1
        let depth = 1
        while (end < chunk.length && depth > 0) {
          if (chunk[end] === '{') depth += 1
          else if (chunk[end] === '}') depth -= 1
          end += 1
        }
        const body = chunk.slice(i + 1, end - 1)
        if (/^@(media|container|supports)\b/.test(selector)) walk(body, at ? `${at} ${selector}` : selector)
        else if (!selector.startsWith('@')) rules.push({ selector, body, at })
        i = end
        start = end
        continue
      }
      i += 1
    }
  }
  walk(text, '')
  return rules
}

const selectors = (rule) => rule.selector.split(',').map((s) => s.trim())
const matches = (rule, selector) => selectors(rule).includes(selector)
const baseRules = (css, selector) => parseRules(css).filter((r) => r.at === '' && matches(r, selector))

function declarations(body) {
  const map = new Map()
  for (const part of body.split(';')) {
    const colon = part.indexOf(':')
    if (colon < 0) continue
    map.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim().replace(/\s+/g, ' '))
  }
  return map
}

/* The declarations a selector ends up with in the base layer (last wins), so
 * an earlier or media-only rule cannot hide the effective value. */
function effective(css, selector) {
  const rules = baseRules(css, selector)
  assert.ok(rules.length > 0, `${selector} has a base rule`)
  const merged = new Map()
  for (const rule of rules) for (const [property, value] of declarations(rule.body)) merged.set(property, value)
  return merged
}

test('views frame: fills the pane, capped at 1600px, with no reading-column measure', () => {
  const css = view('views.module.css')
  const frame = effective(css, '.frame')
  assert.equal(frame.get('width'), '100%', '.frame fills its pane')
  assert.equal(frame.get('max-width'), '1600px', '.frame keeps one 1600px cap')

  const block = baseRules(css, '.frame').at(-1).body
  assert.doesNotMatch(block, /--lfs-read-column/, 'the frame block no longer reads a column token')
  assert.doesNotMatch(block, /--dsh-chat-content-width/, 'the frame block no longer measures the chat column')
})

test('views: no .dataFrame rule and no --lfs-read-column anywhere', () => {
  const css = view('views.module.css')
  const dataFrames = parseRules(css).filter((r) => selectors(r).some((s) => /\.dataFrame\b/.test(s)))
  assert.deepEqual(dataFrames.map((r) => r.selector), [], 'the data surfaces share the plain .frame')
  assert.doesNotMatch(stripped(css), /--lfs-read-column/, 'views.module.css has no read-column token')

  const trajectory = stripped(view('trajectory.module.css'))
  assert.doesNotMatch(trajectory, /--lfs-read-column/, 'trajectory.module.css has no read-column token')
})

test('sandbox: the map page fills its pane at every width', () => {
  const css = view('sandbox.module.css')
  const text = stripped(css)
  assert.doesNotMatch(text, /--lfs-read-column/, 'no read-column token')
  assert.doesNotMatch(text, /--dsh-chat-content-width/, 'no chat-column measure')
  assert.equal(effective(css, '.page').get('width'), '100%', '.page fills its pane')

  const wide = parseRules(css).filter(
    (r) => r.at.startsWith('@media') && /min-width:\s*1024px/.test(r.at) && matches(r, '.page'),
  )
  assert.deepEqual(wide.map((r) => r.at), [], 'no @media (min-width: 1024px) rule centres .page')
})

test('trajectory: 18px lanes carry 14px marks at top 2px', () => {
  const css = view('trajectory.module.css')
  assert.equal(effective(css, '.laneLabel').get('height'), '18px', '.laneLabel is one 18px pitch')
  assert.equal(effective(css, '.track').get('height'), '18px', '.track is the same 18px pitch')
  const bar = effective(css, '.bar')
  assert.equal(bar.get('top'), '2px', '.bar centres in the 18px lane')
  assert.equal(bar.get('height'), '14px', '.bar keeps its 14px body')
  assert.equal(effective(css, '.tick').get('top'), '2px', '.tick shares the bar baseline')
})

test('trajectory: the toggle shows and the block follows [data-open]', () => {
  const css = view('trajectory.module.css')
  assert.equal(effective(css, '.timelineToggle').get('display'), 'inline-flex', 'the toggle is base-layer, not a 640px rule')
  assert.equal(effective(css, '.timelineBlock').get('display'), 'none', 'the block starts folded')
  assert.equal(effective(css, '.timelineBlock[data-open]').get('display'), 'block', '[data-open] unfolds the block')
})

test('trajectory: the toggle owns the counts; the old head never shows and 720px never restyles every .counts', () => {
  const css = view('trajectory.module.css')
  const counts = effective(css, '.timelineToggle .counts')
  assert.equal(counts.get('white-space'), 'nowrap', 'the toggle counts never wrap')
  assert.equal(counts.get('margin-left'), 'auto', 'the counts sit at the toggle\'s right edge')
  assert.equal(counts.get('text-overflow'), 'ellipsis', 'overflowing counts end in an ellipsis')

  // The toggle replaced the head row. While its rules are still in the file
  // they must end hidden; when the dead rules go, no width-gated rule may
  // display the row either.
  const head = baseRules(css, '.timelineHead')
  if (head.length > 0) assert.equal(effective(css, '.timelineHead').get('display'), 'none', 'the old head row stays hidden')
  const shown = parseRules(css).filter(
    (r) => r.at !== '' && matches(r, '.timelineHead') && declarations(r.body).has('display') && declarations(r.body).get('display') !== 'none',
  )
  assert.deepEqual(shown.map((r) => r.selector), [], 'no media/container rule re-shows the head row')

  const narrow = parseRules(css).filter(
    (r) =>
      r.at.startsWith('@container') &&
      r.at.includes('trajectory-controls') &&
      /max-width:\s*720px/.test(r.at),
  )
  assert.deepEqual(
    narrow.filter((r) => matches(r, '.counts')).map((r) => r.selector),
    [],
    'the 720px container must not restyle every .counts (that would undo the toggle counts)',
  )
})
