/**
 * Which row's Peek is open, kept beyond the table's own life.
 *
 * An id names a table inside a group (`home/projects`, `home/stores`). A
 * group has at most one open Peek, owned by the table that opened it: when
 * Home switches tabs that Peek stays open over the new tab (Home keeps the
 * owner's table mounted, out of sight, so its Peek lives on), and the new
 * tab opens nothing by itself. Pressing a row in the new tab moves the Peek
 * there; Esc or × closes it. Leaving Home for a page and coming back finds
 * it as it was. Without an id a table keeps its Peek to itself, closed when
 * it unmounts.
 */
import { useCallback, useState, useSyncExternalStore } from 'react'

interface Group { owner: string | null, pick: string | null }

const groups = new Map<string, Group>()
const listeners = new Set<() => void>()
let version = 0

const groupName = (id: string) => id.split('/')[0]!

function groupOf(name: string): Group {
  let g = groups.get(name)
  if (!g) { g = { owner: null, pick: null }; groups.set(name, g) }
  return g
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

const snapshot = () => version

function changed(): void {
  version++
  for (const fn of listeners) fn()
}

export interface PeekMemory {
  /** The row whose Peek this table shows now, or null. */
  pick: string | null
  /** Show `key` (taking the group's Peek), or close it with null. */
  set: (key: string | null) => void
}

export function usePeekMemory(id?: string | undefined): PeekMemory {
  const [local, setLocal] = useState<string | null>(null)
  useSyncExternalStore(subscribe, snapshot, snapshot)
  const set = useCallback((key: string | null) => {
    if (!id) { setLocal(key); return }
    const g = groupOf(groupName(id))
    if (key === null) { if (g.owner === id) { g.owner = null; g.pick = null } } else { g.owner = id; g.pick = key }
    changed()
  }, [id])
  if (!id) return { pick: local, set }
  const g = groupOf(groupName(id))
  return { pick: g.owner === id ? g.pick : null, set }
}

/** The table (its id) whose Peek is open in `group`, or null. */
export function usePeekOwner(group: string): string | null {
  useSyncExternalStore(subscribe, snapshot, snapshot)
  return groups.get(group)?.owner ?? null
}

/** The row to show among `keys` (the table's rows): its pick while that row is there, else null. */
export function resolvePeek(mem: PeekMemory, keys: readonly string[]): string | null {
  return mem.pick !== null && keys.includes(mem.pick) ? mem.pick : null
}
