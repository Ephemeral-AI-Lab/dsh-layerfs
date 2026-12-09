/**
 * A SQLite Store's Machines tab: the machine its database file lives on (its
 * state, platform and free disk, Start when it is stopped, Move to another
 * machine…), then the Sandboxes that hold the Store, each with its machine,
 * the Store's projects mounted in it and its state, opening its page. A
 * PostgreSQL Store's tab is the machines it is attached to (PgPanels.tsx).
 */
import type { ReactNode } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives'
import { gib } from '../machines/model.ts'
import { useMachinesMaybe } from '../machines/context.tsx'
import { MachineGlyph, SandboxGlyph } from '../machines/icons.tsx'
import { sandboxProjects, sandboxStores } from '../machines/model.ts'
import { Card } from '../ui/index.tsx'
import type { StorageT } from './locale.ts'
import { overviewMachineHealth } from './model.ts'
import type { StoreActions } from './StoreCard.tsx'
import type { MachinesView, StorageView, StoreRow } from './types.ts'
import css from './StorePage.module.css'

type FleetSandbox = Extract<MachinesView, { available: true }>['sandboxes'][number]

/** The built-in environment of this computer. */
const HOST_SANDBOX = 'host'

export function SqliteMachinesPanel({ s, view, t, on, machineState, sandboxes, freeDisk, onOpenSandbox }: {
  s: StoreRow
  view: StorageView
  t: StorageT
  on: StoreActions
  machineState: string | null | undefined
  /** Every Sandbox the machines list names (undefined while it is read). */
  sandboxes: readonly FleetSandbox[] | undefined
  /** Free disk on the Store's machine, when the machines list read it. */
  freeDisk: number | null
  onOpenSandbox?: ((name: string, machine: string) => void) | undefined
}): ReactNode {
  const mc = useMachinesMaybe()
  const home = s.machine ?? null
  const record = home ? view.machines.find((m) => m.name === home) : undefined
  const platform = record?.platform ?? ''
  const provider = mc?.kind(platform) ?? platform
  const mh = overviewMachineHealth(s, machineState)
  const stopped = machineState === 'stopped'
  const using = (sandboxes ?? []).filter((b) => b.state !== 'gone' && sandboxStores(b).includes(s.name))
    .sort((a, b) => Number(b.name === HOST_SANDBOX) - Number(a.name === HOST_SANDBOX) || a.name.localeCompare(b.name))
  const platformOf = (machine: string | null) => view.machines.find((m) => m.name === machine)?.platform ?? ''
  return (
    <div className={css.stack}>
      <Card className={css.panel} data-store-home={home ?? ''}>
        <header className={css.panelHead}>
          <h2 className={css.panelTitle}>{t('smLivesOn')}</h2>
          <button type="button" className={css.panelLink} onClick={on.move}>{`${t('moveTo')}…`}</button>
        </header>
        {home ? (
          <div className={css.homeRow}>
            <span className={css.homeMark}><MachineGlyph platform={platform} size={18} /></span>
            <span className={css.homeText}>
              <button type="button" className={css.homeName} onClick={() => on.openMachine(home)}>{home}</button>
              <span className={css.homeMeta}>{[provider, freeDisk != null ? t('smFree', { size: gib(freeDisk) }) : null].filter(Boolean).join(' · ')}</span>
            </span>
            <ul className={css.chips}>
              <li data-tone={mh.tone}><span className={css.chipBody}><i className={css.chipMark} aria-hidden="true" /><span className={css.chipText}>{t(mh.key, { machine: home })}</span></span></li>
            </ul>
            {stopped ? <Button variant="outline" size="sm" onClick={() => on.startMachine(home)}>{t('smStart', { machine: home })}</Button> : null}
          </div>
        ) : <p className={css.muted}>{t('smNoMachine')}</p>}
        <p className={css.homeNote}>{t('smLivesOnNote')}</p>
      </Card>

      <Card className={css.panel} data-store-sandboxes>
        <header className={css.panelHead}>
          <h2 className={css.panelTitle}>{t('smSandboxes')}</h2>
          {using.length ? <span className={css.panelCount}>{using.length}</span> : null}
        </header>
        {!sandboxes ? <p className={css.muted}>{t('spReading')}</p> : using.length ? (
          <ul className={css.smRows}>
            {using.map((b) => {
              const mine = sandboxProjects(b).filter((p) => p.startsWith(`${s.name}/`)).map((p) => p.slice(s.name.length + 1))
              const label = b.name === HOST_SANDBOX ? t('spThisComputer') : b.name
              const open = onOpenSandbox && b.machine ? () => onOpenSandbox(b.name, b.machine!) : undefined
              return (
                <li key={b.name} className={css.smRow} data-sandbox={b.name}>
                  <span className={css.sandboxMark}>{platformOf(b.machine) ? <MachineGlyph platform={platformOf(b.machine)} size={12} /> : <SandboxGlyph size={12} />}</span>
                  {open ? <button type="button" className={css.smName} title={b.name} onClick={open}>{label}</button> : <span className={css.smName} title={b.name}>{label}</span>}
                  <span className={css.smMeta}>{b.machine ?? '—'}</span>
                  <span className={css.smProjects} title={mine.join(', ')}>{mine.length ? mine.join(', ') : '—'}</span>
                  <span className={css.smState} data-state={b.state ?? ''}>{b.state === 'ready' || b.state === 'running' ? t('smRunning') : b.state ?? '—'}</span>
                </li>
              )
            })}
          </ul>
        ) : <p className={css.muted}>{t('spInUseNone')}</p>}
      </Card>
    </div>
  )
}
