/**
 * The agents' commands in one Workspace, for its terminal: LayerFS's call log
 * filtered by LayerFS itself (`logs.list` → `home log --call … --since`), the
 * Workspace's `workspace exec` calls since it was last mounted (its handle is
 * reused across mounts; views/command-items.ts `workspaceExecs`). The mount
 * time comes from the page when it knows it, else from the newest
 * `workspace mount` of the handle. Read again a moment after the log grows
 * (coalesced, only while the page is visible).
 */
import { useEffect, useMemo, useState } from 'react'
import { LOGS_EVENT, type LabeledLine, type LogsListAnswer } from '../../shared/logs.ts'
import type { LayerfsApi } from '../api.ts'
import { useQuery } from '../ui/use-query.ts'
import { workspaceExecs } from '../views/command-items.ts'
import { targetsOf, type MapEvent } from '../views/model.ts'

/** Exec lines read per refresh (every Workspace's, newest first). */
const LIMIT = 1000
/** Mount lines searched for the Workspace's own. */
const MOUNTS = 200
/** Wait after the log grows before reading it again (a team run appends every second). */
const REFRESH_MS = 3000

const names = (line: LabeledLine, ws: string) => (targetsOf(line.argv).ws ?? line.workspace) === ws

export function useWorkspaceCalls(api: LayerfsApi, sandbox: string, ws: string, since?: number | null): { events: readonly MapEvent[], titles: ReadonlyMap<string, string> } {
  const [grew, setGrew] = useState(0)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const later = () => { if (!timer) timer = setTimeout(() => { timer = undefined; if (document.visibilityState === 'visible') setGrew((n) => n + 1) }, REFRESH_MS) }
    const off = api.onEvent(LOGS_EVENT, later)
    return () => { clearTimeout(timer); off() }
  }, [api])
  const mount = useQuery(async () => {
    if (since != null) return since
    const answer = await api.op<LogsListAnswer>('logs.list', { op: 'workspace.mount', limit: MOUNTS })
    return answer.lines.find((l) => l.outcome === 'ok' && names(l, ws))?.at ?? 0
  }, [api, ws, since], { cache: `ws-mount:${sandbox}:${ws}:${since ?? ''}` })
  const from = mount.data ?? null
  const read = useQuery(() => api.op<LogsListAnswer>('logs.list', { op: 'workspace.exec', ...(from ? { since: from } : {}), limit: LIMIT }),
    [api, from], { refresh: [grew], cache: `ws-calls:${from ?? ''}`, enabled: from !== null })
  const lines = read.data?.lines
  const events = useMemo(() => lines ? workspaceExecs(lines, ws, from) : [], [lines, ws, from])
  // a session's title as the log labels its lines
  const titles = useMemo(() => {
    const out = new Map<string, string>()
    for (const l of lines ?? []) if (l.dsh?.sessionId && l.dsh.title && !out.has(l.dsh.sessionId)) out.set(l.dsh.sessionId, l.dsh.title)
    return out
  }, [lines])
  return { events, titles }
}
