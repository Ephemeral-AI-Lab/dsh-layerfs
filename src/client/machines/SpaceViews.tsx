/**
 * Where a machine's data disk goes, on the Machines pages (`machine stats --with space`;
 * space.ts): a warning when the disk is getting full (from `machine.stats`,
 * which the page already polls), a bar that splits the used space into
 * LayerFS's data and what is not LayerFS's, and each Sandbox's run folder on
 * disk. The breakdown by part is the "Where it goes" dialog (SpaceDialog.tsx).
 *
 * Shown only when the pinned CLI has machine.stats --with space (the warning only needs
 * machine.stats). A machine that is not running is not asked. A refused read
 * keeps the last answer on screen with the refusal; a part LayerFS did not
 * read shows as not read, never as zero. What is not LayerFS's is only ever
 * explained, with the command a user may run: nothing here offers to remove it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import { Notice } from '../ui/index.tsx'
import { useQuery, type Query } from '../ui/use-query.ts'
import { useMachinesContext } from './context.tsx'
import { useMachineStats } from './MachineStats.tsx'
import { diskSize, gib, type MachineInfo } from './model.ts'
import { statsAskable } from './stats.ts'
import {
  LOW_SPACE_SHARE, diskLevel, diskSpans, spaceSize, outsideWords, sandboxSpaceReason,
  type DiskLevel, type MachineSpace, type SpaceView,
} from './space.ts'
import css from './machines.module.css'

/** How often a page showing a machine's space reads it again (the host keeps an answer a minute). */
const REFRESH_MS = 60_000

const enc = encodeURIComponent

/** A size in the disk views (space.ts `spaceSize`); also what the Center cards import. */
export const size = spaceSize

/** The pinned CLI has machine.stats --with space. */
export function useSpaceOffered(): boolean {
  const { useMachines } = useMachinesContext()
  return useMachines((s) => (s.data?.available ? s.data.features?.machineSpace === true : false))
}

/**
 * One machine's `machine stats --with space` while this component is mounted: read at
 * once, again every minute while the page is visible, and now on `refresh`.
 * @returns `offered`: the CLI has the call; `askable`: the machine runs; `read`: the host's answer so far; `refresh`: read now, past the host's minute.
 */
export function useMachineSpace(m: Pick<MachineInfo, 'name' | 'state'>): { offered: boolean, askable: boolean, read: Query<SpaceView | null>, refresh: () => void } {
  const { api } = useMachinesContext()
  const offered = useSpaceOffered()
  const askable = offered && statsAskable(m)
  const [tick, setTick] = useState(0)
  const fresh = useRef(false)
  useEffect(() => {
    if (!askable) return undefined
    const id = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1) }, REFRESH_MS)
    return () => clearInterval(id)
  }, [askable])
  const read = useQuery<SpaceView | null>(async () => {
    if (!askable) return null
    const now = fresh.current
    fresh.current = false
    return api.call('GET', `/api/machines/${enc(m.name)}/space${now ? '?fresh=1' : ''}`, undefined, { share: true })
  }, [m.name, askable], { refresh: [tick], cache: `space:${m.name}` })
  return { offered, askable, read, refresh: () => { fresh.current = true; read.reload() } }
}

/** How full the machine's data disk is, from `machine.stats` (no read of its own); null when not observed. */
export function useDiskLevel(m: MachineInfo): { level: DiskLevel | null, free: number | null, total: number | null } {
  const { read } = useMachineStats(m)
  const r = read?.stats?.resources
  const free = r?.diskFree ?? null, total = r?.diskTotal ?? null
  return { level: diskLevel(free, total), free, total }
}

/** Whether a machine's free disk is below the redesign's 8% banner/warning threshold. */
export const isLowSpace = (free: number | null | undefined, total: number | null | undefined): boolean =>
  free != null && total != null && total > 0 && free / total < LOW_SPACE_SHARE

export type MachineSpacePartKey = 'sandboxes' | 'stores' | 'images' | 'other' | 'free'

export interface MachineSpacePart {
  key: MachineSpacePartKey
  bytes: number | null
}

/**
 * Split `machine stats --with space` into the 5 Overview Space parts
 * (Sandboxes, Stores, Images, Other, Free). `other` combines non-LayerFS
 * space (`outside`) with LayerFS's own non-Sandbox/Store/Image folders
 * (`otherRuns`, `logs`, `other`), and stays `null` whenever `outside` was not
 * measured so unsplit/unread parts are never drawn as a measured segment.
 */
export function machineSpaceParts(space: MachineSpace): { total: number, free: number | null, parts: MachineSpacePart[] } | null {
  const { total, free } = space.disk
  if (total == null || total <= 0) return null
  const p = space.parts
  const addKnown = (...vals: (number | null | undefined)[]): number | null => {
    const known = vals.filter((v): v is number => v != null)
    return known.length ? known.reduce((a, b) => a + b, 0) : null
  }
  const sandboxes = p.sandboxes
  const stores = p.stores
  const images = p.images
  const extra = addKnown(p.otherRuns, p.logs, p.other)
  const other = space.outside != null ? space.outside + (extra ?? 0) : null
  return {
    total,
    free,
    parts: [
      { key: 'sandboxes', bytes: sandboxes },
      { key: 'stores', bytes: stores },
      { key: 'images', bytes: images },
      { key: 'other', bytes: other },
      { key: 'free', bytes: free },
    ],
  }
}

/** "6 GiB free" in the warning or danger tone when the disk is getting full; nothing while it is not. */
export function DiskWarning({ m }: { m: MachineInfo }): ReactNode {
  const { t, useMachines } = useMachinesContext()
  const live = useMachines((s) => (s.data?.available ? s.data.live[m.name] : undefined))
  const { read } = useMachineStats(m)
  const r = read?.stats?.resources
  const free = r?.diskFree ?? live?.freeDisk ?? null
  const total = r?.diskTotal ?? m.disk ?? live?.totalDisk ?? null
  if (m.state !== 'ready' || !isLowSpace(free, total)) return null
  return (
    <span className={css.spaceChip} data-tone="warning" data-disk-level="low" role="status"
      title={t('diskLowTitle', { free: diskSize(free), total: diskSize(total) })}>
      {t('diskLowChip', { free: diskSize(free) })}
    </span>
  )
}

/** The disk as one bar: LayerFS's data, what is not LayerFS's (or used space the walk did not split), and free. */
export function SpaceBar({ space, className }: { space: MachineSpace, className?: string }): ReactNode {
  const { t } = useMachinesContext()
  const spans = diskSpans(space)
  if (!spans) return null
  const pct = (share: number) => `${(share * 100).toFixed(2)}%`
  const label = space.outside != null
    ? t('spaceBarLabel', { layerfs: size(space.layerfs), outside: size(space.outside), free: size(space.disk.free) })
    : t('spaceBarLabelPartial', { layerfs: size(space.layerfs), free: size(space.disk.free) })
  return (
    <span className={clsx(css.spaceBar, className)} role="img" aria-label={label} title={label} data-space-bar>
      <span className={css.spaceSeg} data-part="layerfs" style={{ width: pct(spans.layerfs) }} />
      {spans.outside > 0 && <span className={css.spaceSeg} data-part="outside" style={{ width: pct(spans.outside) }} />}
      {spans.unsplit > 0 && <span className={css.spaceSeg} data-part="unsplit" style={{ width: pct(spans.unsplit) }} />}
    </span>
  )
}

/** "LayerFS 3.3 GiB · not LayerFS 48 GiB · 180 GiB free" (or the partial form). */
function legend(space: MachineSpace, t: ReturnType<typeof useMachinesContext>['t']): string {
  return space.outside != null
    ? t('spaceLegend', { layerfs: size(space.layerfs), outside: size(space.outside), free: size(space.disk.free) })
    : t('spaceLegendPartial', { layerfs: size(space.layerfs), free: size(space.disk.free) })
}

/**
 * A machine card's space line: the bar and its legend, and the warning chip
 * when the disk is getting full. Without machine.stats --with space only the chip (from
 * machine.stats) shows; without either, nothing.
 */
export function CardSpace({ m }: { m: MachineInfo }): ReactNode {
  const { t, useMachines } = useMachinesContext()
  const { offered, read } = useMachineSpace(m)
  const live = useMachines((s) => (s.data?.available ? s.data.live[m.name] : undefined))
  const stats = useMachineStats(m).read
  const space = offered ? read.data?.space ?? null : null
  const free = space?.disk.free ?? stats?.stats?.resources.diskFree ?? live?.freeDisk ?? null
  const total = space?.disk.total ?? stats?.stats?.resources.diskTotal ?? m.disk ?? live?.totalDisk ?? null
  const warn = m.state === 'ready' && isLowSpace(free, total)
  if (!space && !warn) return null
  const mostlyOutside = space?.outside != null && space.layerfs != null && space.outside > space.layerfs
  return (
    <div className={css.spaceLine} data-card-space={m.name}>
      <DiskWarning m={m} />
      {space && <SpaceBar space={space} />}
      {space && <span className={css.muted} data-space-legend>{legend(space, t)}</span>}
      {warn && mostlyOutside && <span className={css.spaceHint} data-space-mostly-outside>{t('spaceMostlyOutside')}</span>}
    </div>
  )
}

/**
 * A machine row's disk: the space bar and "4.6 GiB LayerFS · 292 GiB free",
 * in the warning tone when free disk is below 8%, matching MachineStrip and
 * MachineDetail. `fallback` when machine.stats --with space has no answer.
 */
export function SpaceCell({ m, fallback }: { m: MachineInfo, fallback: ReactNode }): ReactNode {
  const { t, useMachines } = useMachinesContext()
  const { offered, read } = useMachineSpace(m)
  const live = useMachines((s) => (s.data?.available ? s.data.live[m.name] : undefined))
  const stats = useMachineStats(m).read
  const space = offered ? read.data?.space ?? null : null
  if (!space || !diskSpans(space)) return fallback
  const free = space.disk.free ?? stats?.stats?.resources.diskFree ?? live?.freeDisk ?? null
  const total = space.disk.total ?? stats?.stats?.resources.diskTotal ?? m.disk ?? live?.totalDisk ?? null
  const warn = m.state === 'ready' && isLowSpace(free, total)
  const mostlyOutside = space.outside != null && space.layerfs != null && space.outside > space.layerfs
  const title = [
    legend(space, t),
    warn ? t('diskLowTitle', { free: diskSize(free), total: diskSize(total) }) : null,
    warn && mostlyOutside ? t('spaceMostlyOutside') : null,
  ].filter(Boolean).join('\n')
  return (
    <span className={css.cellStack} data-card-space={m.name}>
      <SpaceBar space={space} className={css.cellBar} />
      <span className={css.cellText} data-tone={warn ? 'warning' : undefined} data-disk-level={warn ? 'low' : 'ok'} title={title} data-space-legend>
        <span className={css.diskFull}>{t('spaceShort', { layerfs: size(space.layerfs), free: size(space.disk.free) })}</span>
        <span className={css.diskFree}>{t('mFree', { free: size(space.disk.free) })}</span>
      </span>
    </span>
  )
}

/** A notice on the machine's page while its disk is getting full: how much is free and, when known, how much is not LayerFS's. */
export function DiskNotice({ m, action }: { m: MachineInfo, action?: ReactNode }): ReactNode {
  const { t, tw, useMachines } = useMachinesContext()
  const live = useMachines((s) => (s.data?.available ? s.data.live[m.name] : undefined))
  const stats = useMachineStats(m).read
  const { offered, read } = useMachineSpace(m)
  const space = offered ? read.data?.space ?? null : null
  const free = space?.disk.free ?? stats?.stats?.resources.diskFree ?? live?.freeDisk ?? null
  const total = space?.disk.total ?? stats?.stats?.resources.diskTotal ?? m.disk ?? live?.totalDisk ?? null
  if (m.state !== 'ready' || !isLowSpace(free, total)) return null
  return (
    <Notice tone="warning" role="status">
      <p data-disk-notice="low">{t('diskNoticeLow', { free: diskSize(free), total: diskSize(total) })}</p>
      {space?.outside != null && space.layerfs != null && (
        <p>{t('diskNoticeSplit', { layerfs: size(space.layerfs), outside: size(space.outside) })} {tw(outsideWords(space.disk.scope))}</p>
      )}
      {action && <p>{action}</p>}
    </Notice>
  )
}

/**
 * A Sandbox page's disk line from its machine's `machine stats --with space` row: its run
 * folder in all, and by part. Nothing without machine.stats --with space or before the
 * machine's space was read; why, when its row was not measured.
 */
export function SandboxDisk({ name, machine }: { name: string, machine: string }): ReactNode {
  const { t, tw, useMachines } = useMachinesContext()
  const m = useMachines((s) => (s.data?.available ? s.data.machines.find((x) => x.name === machine) ?? null : null))
  const { offered, read } = useMachineSpace(m ?? { name: machine, state: 'unknown' })
  if (!offered || !m) return null
  const space = read.data?.space
  const row = space?.sandboxes.find((r) => r.name === name)
  if (!row) return null
  const why = row.bytes == null ? sandboxSpaceReason(row.reason) : null
  const add = (...v: (number | null)[]) => v.reduce<number>((a, b) => a + (b ?? 0), 0)
  const atLeast = row.reason === 'deadline'
  return (
    <p className={css.spaceSandbox} data-sandbox-disk={name}>
      <span className={css.spaceRowLabel}>{t('spaceSandboxFigure')}</span>{' '}
      {why
        ? <span className={css.muted}>{t('spaceNotReadBecause', { reason: tw(why) })}</span>
        : (
          <>
            <span data-sandbox-disk-total>{atLeast ? t('spaceAtLeast', { size: size(row.bytes) }) : size(row.bytes)}</span>
            <span className={css.muted}> · {t('spaceSandboxParts', { overlays: size(row.overlays), files: size(add(row.writes, row.home)), runtime: size(add(row.runtime, row.log)) })}</span>
          </>
        )}
    </p>
  )
}
