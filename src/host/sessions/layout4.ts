/**
 * One-time move of a DSH x LayerFS home from layout 3 to layout 4.
 *
 * Layout 4 drops this plugin's binding-event copy: LayerFS now records the
 * caller on mounts and the Workspace/Sandbox on call-log lines. The migration
 * deletes each session's `bindings.jsonl`, drops the archive mirror's
 * `streams.bindings`, makes `binding.json` the one keeper of checkpoints, and
 * removes layout-2 rollback files only after DSH's own persistence is found to
 * hold each old log. It is idempotent; `dsh.json` moves to layout 4 last.
 */
import type { Context } from '@deepseek-ai/cordis'
import * as jsonl from '@deepseek-ai/dsh-session-persistence-jsonl'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dshRecordPath, readDshRecord, writeJson } from '../folder.ts'
import { INDEX_FILE, withFileLock } from './record-store.ts'

/** The layout this build writes (`dsh.json` `layout`). */
export const LAYOUT_4 = 4

export interface Layout4Report {
  /** Nothing to do: already layout 4 (or newer). */
  skipped?: boolean
  /** Sessions whose `bindings.jsonl` was removed. */
  bindingsRemoved: string[]
  /** Mirrors whose archive progress no longer names a bindings stream. */
  mirrorsUpdated: string[]
  /** Sessions whose `binding.json` now holds the checkpoints state.json held. */
  checkpointsMoved: string[]
  /** Sessions whose duplicate state.json checkpoint list was dropped. */
  checkpointsDropped: string[]
  /** Layout-2 session logs removed after DSH's own store was found to hold them. */
  leftoversRemoved: string[]
  /** Layout-2 session logs kept because DSH's own store does not hold them. */
  leftoversKept: { id: string, reason: string }[]
  /** Layout-2 rollback files removed (`owners.json`, `deleted.json`, `backups/`). */
  rollbackRemoved: string[]
  failed: { id?: string, error: string }[]
  /** Whether `dsh.json` now says layout 4. */
  done: boolean
}

const readJson = (path: string): any => {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return undefined }
}

function writeState(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(tmp, path)
}

function sessionDirs(home: string): string[] {
  try {
    return readdirSync(home, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== 'store' && entry.name !== 'backups')
      .map((entry) => entry.name)
  } catch { return [] }
}

/** Remove empty parent directories inside `root` after a session log directory goes. */
function pruneEmptyDirs(path: string, root: string): void {
  let current = path
  while (current.startsWith(root) && current !== root) {
    try {
      if (readdirSync(current).length) return
      rmSync(current, { recursive: true })
    } catch { return }
    current = dirname(current)
  }
}

/**
 * Migrate `state` to layout 4 when it is layout 3. Layout-2 homes must first
 * pass through layout 3 (the caller runs both migrations in order). Never
 * throws for one session: failures are reported and leave the layout at 3.
 */
export async function migrateToLayout4(ctx: Context, state: string): Promise<Layout4Report> {
  const report: Layout4Report = {
    bindingsRemoved: [], mirrorsUpdated: [], checkpointsMoved: [], checkpointsDropped: [],
    leftoversRemoved: [], leftoversKept: [], rollbackRemoved: [], failed: [], done: false,
  }
  const record = readDshRecord(state)
  if (record && (record.layout ?? 2) >= LAYOUT_4) return { ...report, skipped: true, done: true }
  if ((record?.layout ?? 2) < 3) return report
  const stock = (ctx as any).get('sessionPersistence')
  if (!stock || typeof stock.stat !== 'function') throw new Error('DSH session persistence is not available for the layout migration')

  const home = join(state, 'sessions')
  const indexPath = join(home, INDEX_FILE)
  mkdirSync(home, { recursive: true })

  // The durable state change is one synchronous critical section under the
  // same index lock the records service uses. A crash before `dsh.json` moves
  // simply runs every step again; each is idempotent.
  withFileLock(`${indexPath}.lock`, () => {
    const statePath = join(home, 'state.json')
    const sessionsState = readJson(statePath)
    for (const id of sessionDirs(home)) {
      const bindings = join(home, id, 'bindings.jsonl')
      if (!existsSync(bindings)) continue
      try {
        unlinkSync(bindings)
        report.bindingsRemoved.push(id)
      } catch (error: any) {
        report.failed.push({ id, error: `bindings.jsonl: ${error?.message ?? error}` })
      }
    }
    if (sessionsState && typeof sessionsState === 'object') {
      for (const [id, mirror] of Object.entries<any>(sessionsState.mirror ?? {})) {
        if (!mirror?.streams || !('bindings' in mirror.streams)) continue
        delete mirror.streams.bindings
        report.mirrorsUpdated.push(id)
      }
      for (const [id, checkpoints] of Object.entries<any>(sessionsState.checkpoints ?? {})) {
        const list = Array.isArray(checkpoints) ? checkpoints : []
        const sidecarPath = join(home, id, 'binding.json')
        try {
          if (existsSync(sidecarPath)) {
            const sidecar = readJson(sidecarPath) ?? {}
            if (!Array.isArray(sidecar.checkpoints) || sidecar.checkpoints.length === 0) {
              if (list.length) {
                sidecar.checkpoints = list
                writeJson(sidecarPath, sidecar)
                report.checkpointsMoved.push(id)
              }
            }
            delete sessionsState.checkpoints[id]
            report.checkpointsDropped.push(id)
          } else if (!list.length) {
            delete sessionsState.checkpoints[id]
            report.checkpointsDropped.push(id)
          } else {
            report.failed.push({ id, error: 'binding.json is missing; state.json checkpoints were kept' })
          }
        } catch (error: any) {
          report.failed.push({ id, error: `checkpoints: ${error?.message ?? error}` })
        }
      }
      writeState(statePath, sessionsState)
    }
  })

  // Layout-2 rollback data: delete a session's old log only when DSH's own
  // persistence already has a log under that id. Unmatched sessions stay on
  // disk and are reported; they do not make the migration non-idempotent.
  const storeRoot = join(home, 'store')
  if (existsSync(storeRoot)) {
    const inner = (ctx as any).isolate('sessionPersistence')
    const fork = inner.plugin(jsonl as any, { root: storeRoot, compression: 'none' })
    await fork.await()
    const source = inner.get('sessionPersistence')
    try {
      const snapshots = await source.list().catch((error: any) => {
        report.failed.push({ error: `layout-2 store list: ${error?.message ?? error}` })
        return []
      })
      for (const snapshot of snapshots) {
        const id = String(snapshot?.header?.id ?? '')
        if (!id) continue
        try {
          if (!(await stock.stat(id))) {
            report.leftoversKept.push({ id, reason: 'DSH session persistence has no log under this id' })
            continue
          }
          const path = snapshot?.location?.path
          if (typeof path !== 'string' || !path.startsWith(storeRoot)) throw new Error('the old log path is outside sessions/store')
          const dir = dirname(path)
          rmSync(dir, { recursive: true, force: true })
          pruneEmptyDirs(dirname(dir), storeRoot)
          report.leftoversRemoved.push(id)
        } catch (error: any) {
          report.leftoversKept.push({ id, reason: String(error?.message ?? error) })
        }
      }
    } finally {
      await fork.dispose()
    }
  }

  if (!report.leftoversKept.length && !report.failed.length) {
    if (existsSync(storeRoot)) {
      rmSync(storeRoot, { recursive: true, force: true })
      report.rollbackRemoved.push('store')
    }
    for (const name of ['owners.json', 'deleted.json', 'backups']) {
      const path = join(home, name)
      if (!existsSync(path)) continue
      try {
        rmSync(path, { recursive: true, force: true })
        report.rollbackRemoved.push(name)
      } catch (error: any) {
        report.failed.push({ error: `${name}: ${error?.message ?? error}` })
      }
    }
  }

  if (!report.failed.length) {
    const current = readDshRecord(state)
    if (current) writeJson(dshRecordPath(state), { ...current, layout: LAYOUT_4 })
    report.done = !!current
  }
  return report
}
