/**
 * Connect's host HTTP API (Machines, Storage, projects) served as the
 * `http` operation: `{ method, path, body }` -> `{ status, body }`.
 *
 * The answers are Connect's (`host/server.js` and the managers behind it):
 * the same paths, bodies, refusal shape `{ code, transport?, message,
 * detail?, conversion? }` and refusal code -> HTTP status mapping (router.ts
 * STATUS). Integers outside JavaScript's safe range are sent as Connect sent
 * them, `{ $layerfs: 'i64-v1', decimal }` (renderer `exact-count.ts`).
 *
 *   router.ts               route table, status map, error answers
 *   machines.ts             /api/machines…, /api/platforms
 *   metrics.ts              the metrics sampler (one machine.stats at a time, an hour in memory) behind /api/metrics
 *   inspect.ts              monitoring reads: /api/machines/:id/log and /files, /api/sandboxes/:name/log and /files (one read per key, last good answer kept)
 *   storage.ts, jobs.ts     /api/storage…, /api/stores…, /api/storage-jobs… /api/buckets…, backups and restores
 *   host-calls.ts           /api/host-calls…: synchronous calls a page can stop while they wait their turn
 *   doctor.ts               /api/doctor/… (the Doctor page: tree, runs, fixes)
 *   projects.ts             /api/status, /api/projects…, /api/sandboxes…, /api/workspaces…, /api/project-inits…
 *   storage-observations.ts Store statistics journals
 *
 * Storage state lives in the LayerFS home, in client-neutral folders
 * (docs/specs/homes.md §5): buckets are LayerFS's records (`<home>/backup/`, kept, not shown),
 * storage-jobs.json and doctor-jobs.json are in `<home>/job`, and
 * storage-observations/ and project-storage/ in `<home>/stat`. Entered keys and passwords go to `ctx.layerfs.secrets`
 * (default `<home>/secret`). `ctx.layerfs.state` keeps tmp/sources/.
 *
 * Events, published with `ctx.layerfs.emit(type, data)`; `data` is Connect's
 * whole HostEvent object (its `type` included), so a client handler written
 * for Connect's event stream takes `event.data` unchanged:
 *   storage-job  { type: 'storage-job', job: StorageJob }  a push/pull/move/compact/upgrade job moved
 *   storage      { type: 'storage' }                       the Storage view changed (read it again)
 *   host-call    { type: 'host-call', call: HostCall }     a stoppable synchronous call moved (host-calls.ts: waiting, running, done of chosen, stopping, its end)
 *   doctor       { type: 'doctor', id, state }             a Doctor job changed
 *   doctor-run    a DoctorRun (shared/doctor.ts)           a doctor call of the Doctor page moved (progress, answer, failure)
 *   doctor-remedy a RemedyRun                              a remedy of the Doctor page moved (step, refusal, its check)
 *   doctor-verify a VerifyRun                              a Verify data moved (progress, answer, failure)
 * (Connect's projects and machines emitted no events; their pages poll.)
 *
 * Not ported: agents/chat, demos, runs, preset homes and
 * environment switching, demo-runtime, cli-activity, layerfs-runtime (ops `runtime.status` /
 * `runtime.save`), terminal CLI install, and the HTTP server, bearer token,
 * CORS and `/api/events` stream (the `layerfs/events` Remote replaces it).
 */
import type { Context } from '@deepseek-ai/cordis'
import type { CallLabel, CallLine } from '../../shared/logs.ts'
import { label } from '../logs/index.ts'
import { createGroups, handle } from './router.ts'
import { pageRead } from '../layerfs/cli.ts'
import { hasCall, touches } from '../layerfs/changes.ts'
import { sessionOfSandbox } from './projects.ts'
import { ledgerWrites } from './project-storage.ts'
import type { RouteHost } from './util.ts'
import { SessionRecords } from '../sessions/records.ts'

export const name = 'dsh-layerfs-routes'
export const inject = ['layerfs', 'layerfsRemote']

export function apply(ctx: Context): void {
  const logger = ctx.logger('layerfs-routes')
  const host: RouteHost = {
    lfs: () => ctx.layerfs.lfs,
    home: ctx.layerfs.home,
    root: ctx.layerfs.state,
    folder: ctx.layerfs.folder,
    secrets: ctx.layerfs.secrets,
    jobs: ctx.layerfs.jobDir,
    stats: ctx.layerfs.statDir,
    cli: () => ctx.layerfs.cli,
    daemon: () => ctx.layerfs.daemon,
    bundle: () => ctx.layerfs.bundle,
    discover: () => ctx.layerfs.discovery(),
    emit: (type, data) => ctx.layerfs.emit(type, data),
    assertProjectIdentity: async (project, projectId) => {
      const catalog = new SessionRecords(ctx).catalog
      if (!catalog) throw new Error('Project identity service is unavailable')
      // A read or project action checks the identity; it never claims an unclaimed project.
      return catalog.assert(project, projectId)
    },
    projectRemoving: async (project) => { await (ctx.get('layerfsSessions' as never) as any)?.closeProject(project) },
    projectRemoved: async (project) => { await (ctx.get('layerfsSessions' as never) as any)?.forgetProject(project) },
    forSession: (session, project, kind, run) => {
      const sessions = ctx.get('layerfsSessions' as never) as any
      if (!sessions?.forSession) throw new Error('The conversation service is unavailable')
      return sessions.forSession(session, project, kind, run)
    },
    // A Sandbox an earlier build made for a conversation (`dsh-<id>`) still names it; its close retires it.
    sessionOf: (name) => sessionOfSandbox(name, (ctx.get('layerfsSessions' as never) as any)?.state?.read?.()?.sessions),
    closeSessionSandbox: async (name) => !!await (ctx.get('layerfsSessions' as never) as any)?.closeSessionSandbox?.(name),
    labelTags: async (commands) => {
      const out: Record<string, CallLabel> = {}
      for (const line of await label(ctx, commands.map(({ tag, caller }) => ({ tag, ...(caller ? { caller } : {}) }) as CallLine))) if (line.tag && line.dsh) out[line.tag] = line.dsh
      return out
    },
    log: (line) => logger.warn(line),
  }
  const groups = createGroups(host, () => ctx.layerfs.status())
  // the metrics sampler runs as long as dsh does, whether a page is open or not (layerfs-project#182 D1)
  groups.machines.metrics.start()
  // LayerFS changed through any client (its call log, changes.ts): the views built from what
  // changed are read again, and the pages hear of it with the events they already follow
  ctx.effect(() => ctx.layerfs.changes.on((change) => {
    if (touches(change, ['machine'])) groups.machines.metrics.relist()
    if (touches(change, ['machine', 'sandbox', 'workspace', 'store'])) groups.machines.changed()
    if (touches(change, ['store', 'backup', 'project', 'machine'])) groups.storage.changed()
    // a project's saves (its Stats, the Store page's counts) are counted again on the next read, not after FRESH_MS
    const wrote = ledgerWrites(change)
    if (wrote) groups.projects.historyWritten(wrote)
    if (hasCall(change, ['workspace.mount', 'workspace.unmount'])) ctx.layerfs.emit('layerfs-workspaces-changed', change.projects.length === 1 ? { project: change.projects[0] } : {})
  }), 'dsh-layerfs: routes follow LayerFS changes')
  ctx.effect(() => () => {
    groups.machines.metrics.stop()
    groups.storage.close()
    groups.checks.close()
    groups.exports.close()
    void groups.projects.close()
  }, 'dsh-layerfs: routes state')
  ctx.layerfsRemote.operate(ctx, {
    // a page's read may be answered from what was read since the last change (cli.ts PAGE_KEEP_MS)
    http: (args: { method: string, path: string, body?: unknown }, signal: AbortSignal) => (String(args?.method ?? 'GET').toUpperCase() === 'GET' ? pageRead(() => handle(groups, args ?? {}, signal)) : handle(groups, args ?? {}, signal)),
    // The page stopped waiting for a monitoring read it named with `?rid=` (a left tab, a collapsed folder):
    // queued, the read leaves the inspect lane without a process; running, its process is ended.
    // Not a route: a POST would mark the machines view changed and drop its shared read.
    'inspect.cancel': (args: { rid?: unknown }) => ({ cancelled: groups.machines.reads.cancel(args?.rid) }),
  })
}
