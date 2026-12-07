/**
 * One-time move of a DSH x LayerFS home from layout 2 to layout 3
 * (docs/specs/stock-session-logs.md §7): project conversation logs leave the
 * plugin's own store (`<state>/sessions/store`) for DSH's persistence service,
 * their records move to `<state>/sessions/<id>/`, and `owners.json` with
 * `deleted.json` become `index.json`.
 *
 * Every log is copied through DSH's public persistence API (`create`,
 * `append`, `flush`) and read back before it counts. The old store, `owners.json`
 * and `deleted.json` are left in place (a rollback to a layout-2 build still
 * finds them); `dsh.json` moves to layout 3 only when every session verified, so
 * a failure is retried on the next start.
 */
import type { Context } from '@deepseek-ai/cordis'
import * as jsonl from '@deepseek-ai/dsh-session-persistence-jsonl'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dshRecordPath, readDshRecord, writeJson } from '../folder.ts'
import { assertOwner, INDEX_FILE, readIndex, withFileLock, type Owner, type SessionIndex } from './record-store.ts'

/** The layout this build writes (`dsh.json` `layout`). */
export const LAYOUT_3 = 3
/** The files of one session's records, as layout 2 kept them in `layerfs/` beside the log. */
const RECORD_FILES = ['binding.json', 'calls.jsonl', 'bindings.jsonl']

export interface Layout3Report {
  /** Nothing to do: already layout 3. */
  skipped?: boolean
  /** Logs copied into DSH's store and verified. */
  copied: string[]
  /** Logs DSH's store already held, identical to the old one. */
  present: string[]
  /** Owned sessions with no log in the old store (never-started drafts). */
  noLog: string[]
  failed: { id: string, error: string }[]
  /** Whether `dsh.json` now says layout 3. */
  done: boolean
}

function readJsonFile(path: string): any {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
}

/** Layout 2's owners (`owners.json`) and deletions (`deleted.json`), validated. */
function layout2Index(home: string): SessionIndex {
  const owners = readJsonFile(join(home, 'owners.json')) ?? { version: 1, sessions: {} }
  if (owners?.version !== 1 || !owners.sessions || typeof owners.sessions !== 'object') throw new Error('Invalid layout-2 owners.json')
  for (const owner of Object.values(owners.sessions)) assertOwner(owner)
  const deleted = readJsonFile(join(home, 'deleted.json'))
  return { version: 1, sessions: owners.sessions as Record<string, Owner>, deleted: deleted?.version === 1 && deleted.sessions && typeof deleted.sessions === 'object' ? deleted.sessions : {} }
}

/** Same events, in order, by value. */
const sameEvents = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && JSON.stringify(a) === JSON.stringify(b)

/**
 * Migrate `state` to layout 3 when it is older. `ctx` must reach DSH's stock
 * `sessionPersistence`. Never throws for one session: failures are reported
 * and leave the layout at 2.
 */
export async function migrateToLayout3(ctx: Context, state: string): Promise<Layout3Report> {
  const report: Layout3Report = { copied: [], present: [], noLog: [], failed: [], done: false }
  const record = readDshRecord(state)
  if (record && (record.layout ?? 2) >= LAYOUT_3) return { ...report, skipped: true, done: true }
  const home = join(state, 'sessions')
  const stock = (ctx as any).get('sessionPersistence')
  if (!stock || typeof stock.create !== 'function') throw new Error('DSH session persistence is not available for the layout migration')

  // The index first: ownership does not depend on where a log is.
  const old = layout2Index(home)
  const indexPath = join(home, INDEX_FILE)
  mkdirSync(home, { recursive: true })
  withFileLock(`${indexPath}.lock`, () => {
    const index = readIndex(indexPath)
    for (const [id, owner] of Object.entries(old.sessions)) index.sessions[id] ??= owner
    for (const [id, entry] of Object.entries(old.deleted)) if (!index.sessions[id]) index.deleted[id] ??= entry
    writeJson(indexPath, index)
  })

  const ids = Object.keys(old.sessions)
  const storeRoot = join(home, 'store')
  if (ids.length && existsSync(storeRoot)) {
    // The layout-2 store is the stock JSONL backend at its own root.
    const inner = (ctx as any).isolate('sessionPersistence')
    const fork = inner.plugin(jsonl as any, { root: storeRoot, compression: 'none' })
    await fork.await()
    const source = inner.get('sessionPersistence')
    try {
      const snapshots = new Map<string, any>()
      for (const id of ids) {
        const snapshot = await source.stat(id).catch((error: any) => { report.failed.push({ id, error: `read: ${error?.message ?? error}` }); return null })
        if (snapshot === null) continue
        if (!snapshot) { report.noLog.push(id); continue }
        snapshots.set(id, snapshot)
      }
      // Parents before their forks: a seeded log's header names its parent.
      const depth = (id: string, seen = new Set<string>()): number => {
        const parent = snapshots.get(id)?.header?.parentSession
        if (!parent || !snapshots.has(String(parent)) || seen.has(id)) return 0
        seen.add(id)
        return 1 + depth(String(parent), seen)
      }
      const order = [...snapshots.keys()].sort((a, b) => depth(a) - depth(b))
      for (const id of order) {
        try {
          const snapshot = snapshots.get(id)
          const reader = await source.open(id, 'read')
          let events: any[], inherited: number
          try { events = (await reader.read()).events; inherited = reader.inheritedEventCount ?? 0 } finally { await reader.close() }
          if (await stock.stat(id)) {
            const existing = await stock.open(id, 'read')
            try {
              const same = JSON.stringify(existing.header) === JSON.stringify(snapshot.header) && existing.inheritedEventCount === inherited && sameEvents((await existing.read()).events, events)
              if (!same) throw new Error('DSH already stores a different history under this id; left both in place')
            } finally { await existing.close() }
            report.present.push(id)
          } else {
            const created = await stock.create(snapshot.header, inherited ? { inheritedEventCount: inherited } : undefined)
            try { if (events.length) await created.append(events); await created.flush() } finally { await created.close() }
            const verify = await stock.open(id, 'read')
            try { if (!sameEvents((await verify.read()).events, events)) throw new Error('the copy read back differently') } finally { await verify.close() }
            report.copied.push(id)
          }
          // Records: from `layerfs/` beside the old log, never over newer ones.
          const from = snapshot.location?.path ? join(dirname(snapshot.location.path), 'layerfs') : undefined
          const to = join(home, id)
          for (const name of RECORD_FILES) {
            if (!from || !existsSync(join(from, name)) || existsSync(join(to, name))) continue
            mkdirSync(to, { recursive: true })
            copyFileSync(join(from, name), join(to, name))
          }
        } catch (error: any) {
          report.failed.push({ id, error: String(error?.message ?? error) })
        }
      }
    } finally {
      await fork.dispose()
    }
  }

  if (!report.failed.length) {
    const current = readDshRecord(state)
    if (current) writeJson(dshRecordPath(state), { ...current, layout: LAYOUT_3 })
    report.done = !!current
  }
  return report
}
