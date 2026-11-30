/**
 * A line diff of two texts for the Workspace Changes panel (pure): kept,
 * removed and added lines with their line numbers on each side, long runs of
 * kept lines folded to {@link CONTEXT} lines around each change. Common head
 * and tail are taken first; the rest is a longest-common-subsequence diff,
 * or, past {@link MAX_CELLS}, everything removed then everything added.
 */

export type DiffRow =
  | { op: ' ' | '-' | '+', text: string, left?: number, right?: number }
  | { op: 'skip', count: number }

/** Kept lines shown before and after each change. */
export const CONTEXT = 3
/** The largest middle (lines before × lines after) compared line by line. */
export const MAX_CELLS = 2_000_000

/** A text's lines; a final newline ends the last line instead of starting an empty one. */
export function linesOf(text: string | null | undefined): string[] {
  if (!text) return []
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** Every line of both sides, in order, numbered. */
export function diffLines(before: string | null | undefined, after: string | null | undefined): Extract<DiffRow, { op: ' ' | '-' | '+' }>[] {
  const a = linesOf(before), b = linesOf(after)
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const am = a.slice(head, a.length - tail), bm = b.slice(head, b.length - tail)
  const ops: (' ' | '-' | '+')[] = []
  if (am.length * bm.length > MAX_CELLS) {
    for (let i = 0; i < am.length; i++) ops.push('-')
    for (let j = 0; j < bm.length; j++) ops.push('+')
  } else {
    // lcs[i][j]: the longest common run of am[i..] and bm[j..]
    const n = am.length, m = bm.length, w = m + 1
    const lcs = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = am[i] === bm[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!)
    }
    let i = 0, j = 0
    while (i < n || j < m) {
      if (i < n && j < m && am[i] === bm[j]) { ops.push(' '); i++; j++ } else if (j < m && (i >= n || lcs[i * w + j + 1]! >= lcs[(i + 1) * w + j]!)) { ops.push('+'); j++ } else { ops.push('-'); i++ }
    }
    // removals read before additions in each changed run
    for (let k = 0; k < ops.length;) {
      if (ops[k] === ' ') { k++; continue }
      let end = k
      while (end < ops.length && ops[end] !== ' ') end++
      const run = ops.slice(k, end)
      const minus = run.filter((o) => o === '-').length
      for (let x = 0; x < run.length; x++) ops[k + x] = x < minus ? '-' : '+'
      k = end
    }
  }
  const rows: Extract<DiffRow, { op: ' ' | '-' | '+' }>[] = []
  let l = 0, r = 0
  for (let k = 0; k < head; k++) rows.push({ op: ' ', text: a[l]!, left: ++l, right: ++r })
  for (const op of ops) {
    if (op === ' ') rows.push({ op, text: a[l]!, left: ++l, right: ++r })
    else if (op === '-') rows.push({ op, text: a[l]!, left: ++l })
    else rows.push({ op, text: b[r]!, right: ++r })
  }
  for (let k = 0; k < tail; k++) rows.push({ op: ' ', text: a[l]!, left: ++l, right: ++r })
  return rows
}

/** {@link diffLines} with kept runs longer than twice {@link CONTEXT} folded to a `skip` row. */
export function foldedDiff(before: string | null | undefined, after: string | null | undefined, context = CONTEXT): { rows: DiffRow[], added: number, removed: number } {
  const all = diffLines(before, after)
  const added = all.filter((x) => x.op === '+').length, removed = all.filter((x) => x.op === '-').length
  const near = new Uint8Array(all.length)
  all.forEach((x, i) => { if (x.op !== ' ') for (let k = Math.max(0, i - context); k <= Math.min(all.length - 1, i + context); k++) near[k] = 1 })
  const rows: DiffRow[] = []
  for (let i = 0; i < all.length;) {
    if (near[i] || added + removed === 0) { rows.push(all[i]!); i++; continue }
    let end = i
    while (end < all.length && !near[end]) end++
    rows.push({ op: 'skip', count: end - i })
    i = end
  }
  return { rows, added, removed }
}
