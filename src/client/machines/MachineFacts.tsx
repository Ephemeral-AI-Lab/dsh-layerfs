/**
 * A machine's resources under its head, on every tab (machine page redesign,
 * 2026-12-11): CPU, memory and disk on one quiet line with small meters, each
 * with what is used of what there is. Values are the sampler's observed ones
 * (machine.stats) when the pinned CLI has it, else the record's allocated
 * sizes; every size is decimal (GB), as disk sizes are everywhere else.
 */
import type { ReactNode } from 'react'
import { Meter } from '../ui/index.tsx'
import { useMachinesContext } from './context.tsx'
import type { MachineInfo } from './model.ts'
import { spaceSize } from './space.ts'
import type { StatsRead } from './stats.ts'
import css from './machines.module.css'

export interface FactsInput {
  m: MachineInfo
  read: StatsRead | undefined
  diskFree: number | null
  diskTotal: number | null
}

/** What the strip shows: null where neither the sampler nor the record has it. */
export function machineFacts({ m, read, diskFree, diskTotal }: FactsInput): {
  cpus: number | null, memUsed: number | null, memTotal: number | null, allocated: boolean, diskFree: number | null, diskTotal: number | null, scope: string | null
} {
  const r = read?.stats?.resources
  const observed = r != null && (r.cpus != null || r.memoryTotal != null)
  return {
    cpus: r?.cpus ?? m.cpus ?? null,
    memUsed: observed ? r?.memoryUsed ?? null : null,
    memTotal: observed ? r?.memoryTotal ?? null : m.memory ?? null,
    allocated: !observed,
    diskFree,
    diskTotal,
    scope: r?.scope ?? null,
  }
}

export function MachineFacts({ onDisk, ...input }: FactsInput & { /** The disk fact opens the space dialog. */ onDisk?: (() => void) | null | undefined }): ReactNode {
  const { t } = useMachinesContext()
  const f = machineFacts(input)
  const cores = f.cpus != null ? t(f.cpus === 1 ? 'coresOne' : 'cores', { n: String(f.cpus) }) : t('notReported')
  const memShare = f.memUsed != null && f.memTotal ? f.memUsed / f.memTotal : null
  const diskUsed = f.diskFree != null && f.diskTotal != null ? Math.max(0, f.diskTotal - f.diskFree) : null
  const diskShare = diskUsed != null && f.diskTotal ? diskUsed / f.diskTotal : null
  const diskWords = f.diskFree != null
    ? (f.diskTotal != null ? t('mFreeOf', { free: spaceSize(f.diskFree), total: spaceSize(f.diskTotal) }) : t('mFree', { free: spaceSize(f.diskFree) }))
    : t('notReported')
  return (
    <span className={css.factsLine} data-machine-facts aria-label={t('resources')}>
      <span>{cores}</span>
      <span>
        {t('memory')}
        {memShare != null ? <Meter share={memShare} label={t('memory')} className={css.factsMini} /> : null}
        <span className={css.factsDim}>{f.memUsed != null ? `${spaceSize(f.memUsed)} / ${spaceSize(f.memTotal)}` : f.memTotal != null ? t('mxAllocated', { size: spaceSize(f.memTotal) }) : t('notReported')}</span>
      </span>
      <span>
        {t('disk')}
        {diskShare != null ? <Meter share={diskShare} label={t('diskUse')} className={css.factsMini} /> : null}
        {onDisk ? <button type="button" className={css.factsLink} title={t('factsDiskOpen')} onClick={onDisk}>{diskWords}</button> : <span className={css.factsDim}>{diskWords}</span>}
      </span>
    </span>
  )
}
