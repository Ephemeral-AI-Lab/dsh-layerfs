#!/usr/bin/env node
// Check the UI guide (docs/guide): every image a page names exists, every
// relative link and #anchor resolves, no image is unused, no failed shot is
// left, every page's component and modal tables have a "LayerFS call" column,
// and no page shows a token-looking string.
// Covers the English pages (docs/guide/*.md), their Chinese twins
// (docs/guide/zh/*.md: images as ../img/..., links to zh pages beside them or
// to English pages one folder up; a zh heading takes the slug of the English
// heading in the same place, as tools/guide/site.mjs renders it) and the
// tutorials (docs/guide/tutorials/*.md: images in tutorials/img, videos in
// tutorials/video, links to guide pages and their anchors). Images in
// docs/guide/img and docs/guide/tutorials/img that nothing names are reported.
//   node tools/guide/check.mjs        (exit 1 and a list of problems when any)
import { fileURLToPath } from 'node:url'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve, relative } from 'node:path'

const dir = fileURLToPath(new URL('../../docs/guide/', import.meta.url))
const zhDir = join(dir, 'zh')
const tutDir = join(dir, 'tutorials')
const mdIn = (d) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.md')).map((f) => join(d, f)) : [])
const enPages = mdIn(dir)
const zhPages = mdIn(zhDir)
const tutPages = mdIn(tutDir)
const allPages = [...enPages, ...zhPages, ...tutPages]
const problems = []
const rel = (f) => relative(dir, f)
const say = (file, what) => problems.push(`${rel(file)}: ${what}`)
const IMG = /\.(png|jpe?g|gif|webp|svg)$/i

/** GitHub-style slug, the same as tools/guide/site.mjs. */
const slugify = (t) => t.trim().toLowerCase().replace(/`/g, '').replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')
/** Heading anchors of a markdown file (with -1, -2 for repeats), in order. */
function headingSlugs(text) {
  const seen = new Map()
  const out = []
  for (const line of text.replace(/```[\s\S]*?```/g, '').split('\n')) {
    const m = /^#{1,6}\s+(.*)$/.exec(line)
    if (!m) continue
    const slug = slugify(m[1])
    const n = seen.get(slug) ?? 0
    seen.set(slug, n + 1)
    out.push(n ? `${slug}-${n}` : slug)
  }
  return out
}
const ids = (text) => [...text.matchAll(/<a (?:id|name)="([^"]+)"/g)].map((m) => m[1])

const texts = new Map(allPages.map((f) => [f, readFileSync(f, 'utf8')]))
const anchors = new Map()
for (const f of allPages) {
  const text = texts.get(f)
  // a zh page with an English twin uses the English slugs (zhcheck keeps the headings in step)
  const twin = f.startsWith(zhDir + '/') ? join(dir, f.slice(zhDir.length + 1)) : null
  const slugs = twin && texts.has(twin) ? headingSlugs(texts.get(twin)) : headingSlugs(text)
  anchors.set(f, new Set([...slugs, ...ids(text)]))
}

const usedImages = new Set()
const GENERATED = new Set(['cli-routes.md'])
const NO_TABLE_RULE = new Set(['README.md', 'CONTRIBUTING.md', 'cli-map.md', 'cli-routes.md', 'components.md'])

for (const page of allPages) {
  const text = texts.get(page)
  const here = page.slice(0, page.lastIndexOf('/'))
  const isZh = here === zhDir
  const isTut = here === tutDir
  // strip fenced code: links inside are examples
  const body = text.replace(/```[\s\S]*?```/g, '')
  for (const m of body.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = resolve(here, m[1])
    usedImages.add(target)
    if (!existsSync(target)) say(page, `missing image ${m[1]}`)
    if (isZh && !m[1].startsWith('../img/')) say(page, `zh image not under ../img/: ${m[1]}`)
    if (isTut && !m[1].startsWith('img/')) say(page, `tutorial image not under img/: ${m[1]}`)
  }
  for (const m of body.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const href = m[1]
    if (/^(https?:|mailto:)/.test(href)) continue
    const [path, hash] = href.split('#')
    const file = path ? resolve(here, path) : page
    if (!existsSync(file)) { say(page, `broken link ${href}`); continue }
    // a screenshot linked from a table cell ("[menu](img/x.png)") counts as used
    if (IMG.test(file)) usedImages.add(file)
    if (isTut && /\.(mp4|webm)$/.test(file) && !path.startsWith('video/')) say(page, `tutorial video not under video/: ${href}`)
    if (hash && anchors.has(file) && !anchors.get(file).has(hash)) say(page, `missing anchor ${href}`)
  }
  if (here === dir.replace(/\/$/, '') && !NO_TABLE_RULE.has(rel(page)) && !GENERATED.has(rel(page))) {
    const headers = body.split('\n').filter((l) => /^\|\s*(Component|Modal)\s*\|/.test(l))
    if (!headers.length) say(page, 'no component table')
    for (const h of headers) if (!/LayerFS call/.test(h)) say(page, `table without a LayerFS call column: ${h.slice(0, 80)}`)
  }
  if (/token=[A-Za-z0-9_-]{12,}|\b[A-Za-z0-9]{40,}\b(?<![0-9a-f]{40,})/.test(body)) say(page, 'a token-looking string')
}

for (const img of [join(dir, 'img'), join(tutDir, 'img')]) {
  if (!existsSync(img)) continue
  for (const f of readdirSync(img)) {
    const full = join(img, f)
    if (f.startsWith('_failed-')) say(img, `failed shot left: ${f}`)
    else if (IMG.test(f) && !usedImages.has(full)) say(img, `unused image: ${f}`)
  }
}

if (problems.length) { console.log(problems.join('\n')); console.log(`\n${problems.length} problem(s)`); process.exit(1) }
console.log(`guide ok: ${enPages.length} pages, ${zhPages.length} zh pages, ${tutPages.length} tutorials, ${usedImages.size} images`)
