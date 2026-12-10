/**
 * Page bookkeeping for the history view: joining a Branch's new first page to
 * what was read at its old head, and counting its Commits without a read.
 * The tree itself is laid out in `tree-model.ts`.
 */
import type { TreeBranch } from './tree-model.ts'
import type { HistoryBranch, HistoryPage } from './types.ts'

/**
 * A Branch's new first page joined to what was loaded at its old head: the new Commits above
 * the old head, then the old pages (or the new page's own tail when it reads deeper). Undefined
 * when the new page does not reach the old head (the caller reads on, or keeps the new page).
 */
export function extendPage(fresh: HistoryPage, old: HistoryPage): HistoryPage | undefined {
  const oldHead = old.items[0]?.id ?? old.head
  if (!oldHead || fresh.head === old.head) return old.items.length >= fresh.items.length ? old : fresh
  const at = fresh.items.findIndex((c) => c.id === oldHead)
  if (at < 0) return undefined
  const deeper = old.items.length >= fresh.items.length - at
  return { items: [...fresh.items.slice(0, at), ...(deeper ? old.items : fresh.items.slice(at))], next: deeper ? old.next : fresh.next, head: fresh.head }
}

/**
 * A side Branch's Commit count without a read, when the loaded page tells it: unchanged head,
 * nothing since the fork, a complete page, or a new page that reaches the last counted head.
 * Null when only the host can count it.
 */
export function movedCount(known: { head: string | null, count: number } | undefined, page: HistoryPage | undefined, branch: HistoryBranch): number | null {
  if (known && known.head === (branch.head ?? null)) return known.count
  if (branch.head && branch.head === branch.forkedFrom) return 0
  if (!page || page.head !== branch.head) return null
  if (page.next === null) return page.items.length
  if (!known?.head) return null
  const at = page.items.findIndex((c) => c.id === known.head)
  return at < 0 ? null : known.count + at
}

/**
 * The Commit total of `branches` once each has a count at its current head, else null. A
 * Branch without a head yet (a new session Branch) is not counted until its count arrives.
 */
export function countedTotal(branches: HistoryBranch[], counts: Readonly<Record<string, { head: string | null, count: number } | undefined>>): number | null {
  let total = 0
  for (const b of branches) {
    const known = counts[b.name]
    if (!known || known.head !== (b.head ?? null)) return null
    total += known.count
  }
  return branches.length ? total : null
}

/** A Branch's name tag on the tree: its left edge and width in px, and its words. */
export interface PlacedTag { b: TreeBranch, x: number, w: number, text: string }

/** The width of a tag's pill: 12px code lettering is a little over 7px a character, plus the side inset. */
export const tagWidth = (text: string): number => text.length * 7.3 + 14

/**
 * Where the Branches' name tags go, at `k` px a step from `left`: the biggest Branches
 * first, each just past its line's end, only where it covers no line and no other tag
 * (the Branch in focus, `selected`, always shows).
 *
 * A Branch forked from another's last checkpoint carries on along its lane, so its line
 * runs over the place where the parent's tag would go. That parent's tag is never dropped:
 * it sits right after the tag at the end of the lane (its carrying child's, or that one's
 * child's), so both Branches stay named and selectable.
 */
export function placeTags(branches: readonly TreeBranch[], k: number, left: number, label: (name: string) => string, selected?: string): PlacedTag[] {
  if (!k) return []
  const spans = branches.map((b) => ({ b, xs: left + Math.max(b.fork, b.first - 3) * k, xe: Math.max(left + b.last * k, left + b.first * k + 3) }))
  const byLane = new Map<number, typeof spans>()
  for (const s of spans) { const list = byLane.get(s.b.lane); if (list) list.push(s); else byLane.set(s.b.lane, [s]) }
  // the child that carries each Branch's line on along the same lane
  const carrier = new Map<string, TreeBranch>()
  for (const b of branches) if (b.lane && b.lane === b.parentLane && b.parent !== 'main') {
    const kept = carrier.get(b.parent)
    if (!kept || b.first < kept.first) carrier.set(b.parent, b)
  }
  const taken = new Map<number, { x: number, w: number }[]>()
  const take = (lane: number, x: number, w: number) => { const list = taken.get(lane); if (list) list.push({ x, w }); else taken.set(lane, [{ x, w }]) }
  const placed = new Map<string, PlacedTag>()
  const carried: TreeBranch[] = []
  for (const s of [...spans].sort((p, q) => q.b.rows.length - p.b.rows.length)) {
    const text = label(s.b.name)
    const w = tagWidth(text)
    const x = s.xe + 8
    const blockers = byLane.get(s.b.lane)!.filter((o) => o !== s && o.xs < x + w + 4 && x < o.xe)
    const covered = taken.get(s.b.lane)?.some((o) => o.x < x + w + 6 && x < o.x + o.w + 6)
    if (blockers.length && carrier.has(s.b.name)) { carried.push(s.b); continue }
    if ((blockers.length || covered) && s.b.name !== selected) continue
    take(s.b.lane, x, w)
    placed.set(s.b.name, { b: s.b, x, w, text })
  }
  // Carried-on parents last, nearest the lane's end first, each after the group already there.
  const groupEnd = new Map<string, number>()
  const depth = (b: TreeBranch): number => { let n = 0; for (let c = carrier.get(b.name); c; c = carrier.get(c.name)) n++; return n }
  for (const b of carried.sort((p, q) => depth(p) - depth(q))) {
    let end: TreeBranch | undefined = carrier.get(b.name)
    while (end && !placed.has(end.name) && carrier.get(end.name)) end = carrier.get(end.name)
    const anchor = end ? placed.get(end.name) : undefined
    if (!anchor) continue
    const text = label(b.name)
    const w = tagWidth(text)
    const x = groupEnd.get(anchor.b.name) ?? anchor.x + anchor.w + 4
    groupEnd.set(anchor.b.name, x + w + 4)
    take(b.lane, x, w)
    placed.set(b.name, { b, x, w, text })
  }
  return [...placed.values()]
}

/** The fewest px between two labelled steps on the axis (a "#n · 12:34 AM" label is about 90px wide). */
const TICK_PX = 104

/**
 * The steps the axis labels (`#n · time`) between `first` and `last` in view, at `k` px a step:
 * every round `tick` steps once the run is longer than one tick (a short history would show a
 * lone "#0"), and the newest step whenever it is in view (a round step too close to it gives
 * way), so the axis always reaches the newest Commit's time.
 */
export function axisSteps(first: number, last: number, count: number, k: number): number[] {
  if (!k || count < 2) return []
  const tick = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000].find((n) => n * k >= TICK_PX) ?? 25000
  const steps: number[] = []
  if (count > tick) for (let n = Math.ceil(first / tick) * tick; n <= last; n += tick) steps.push(n)
  const newest = count - 1
  if (newest < first || newest > last || steps.includes(newest)) return steps
  // a round step too close to the newest gives way to it
  const before = steps.at(-1)
  if (before !== undefined && (newest - before) * k < TICK_PX) steps.pop()
  steps.push(newest)
  return steps
}
