/**
 * A Store page's Machines tab (Store page, 2026-12-11): every machine the
 * Store runs on (a SQLite Store's one machine; a PostgreSQL Store's attached
 * machines), each with the Sandboxes using the Store there. A machine opens
 * its page; a Sandbox opens the machine's Workspaces with it chosen. New
 * Sandbox starts one on that machine with the Store's first project, and a
 * Sandbox's menu removes it (the Sandbox delete dialog, which commits or
 * discards its Workspaces' changes first). A PostgreSQL Store also attaches
 * and detaches machines here.
 */
import { useState, type ReactNode } from 'react'
import { IconChevronRightOutlineRegular, IconCloseOutlineRegular, IconPlusOutlineRegular, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import { bytes } from '../files/format.ts'
import { DeleteSandboxDialog } from '../machines/DeleteSandbox.tsx'
import { MachineGlyph, SandboxGlyph } from '../machines/icons.tsx'
import { sandboxStores, type AvailableView } from '../machines/model.ts'
import { NewSandboxDialog } from '../machines/Sandboxes.tsx'
import { MoreMenu } from '../ui/index.tsx'
import type { ProjectMount } from './HomeCards.tsx'
import type { StorageT } from './locale.ts'
import { storeStateWords } from './model.ts'
import { reachStatus } from './store-rows.ts'
import { ReachWord } from './StoreRows.tsx'
import type { StoreActions } from './StoreCard.tsx'
import type { TabId } from './tabs.ts'
import type { StorageView, StoreRow } from './types.ts'
import ptCss from './ProjectTable.module.css'
import css from './Storage.module.css'

export function StoreMachinesPanel({ s, view, fleet, mounts, t, on, checking, onOpen }: {
  s: StoreRow, view: StorageView, fleet: AvailableView | null, mounts: Map<string, ProjectMount[]>, t: StorageT
  on: StoreActions, checking: boolean, onOpen: (id: TabId) => void
}): ReactNode {
  const [creating, setCreating] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const pg = s.kind === 'postgresql'
  const attached = s.attached ?? []
  const names = pg ? attached.map((a) => a.machine) : s.machine ? [s.machine] : []
  const holders = (fleet?.sandboxes ?? []).filter((b) => sandboxStores(b).includes(s.name) && b.state !== 'gone')
  const wsOf = new Map<string, ProjectMount[]>()
  for (const list of mounts.values()) for (const m of list) wsOf.set(m.sandbox.name, [...(wsOf.get(m.sandbox.name) ?? []), m])
  const machineOf = (name: string) => fleet?.machines.find((m) => m.name === name) ?? null
  const openSandbox = (machine: string, name: string) => onOpen(`sandbox:${machine}/${name}` as TabId)
  return (
    <div data-store-machines={s.name}>
      {pg ? (
        <div className={css.stPanelHead}>
          <span className={css.ssSub}>{t('rowRunsOn')}</span>
          <button type="button" className={css.stTabLink} onClick={on.attach} data-store-attach><IconPlusOutlineRegular size={10} /> {t('rowAttachMachine')}</button>
        </div>
      ) : null}
      {names.length ? names.map((name) => {
        const record = view.machines.find((m) => m.name === name)
        const live = machineOf(name)
        const free = fleet?.live?.[name]?.freeDisk ?? null
        const boxes = holders.filter((b) => b.machine === name)
        const a = attached.find((x) => x.machine === name)
        const busy = boxes.length ? t('rowDetachBusy', { n: boxes.length, machine: name }) : null
        return (
          <section key={name} className={css.smGroup} data-store-machine={name}>
            <div className={css.smMachine}>
              <span className={css.smMark} aria-hidden="true"><MachineGlyph platform={record?.platform ?? live?.platform ?? ''} size={16} /></span>
              <span className={css.stRowMain}>
                <button type="button" className={css.ssLink} onClick={() => on.openMachine(name)}>{name}</button>
                <span className={css.ssSub}>{[record?.platform ?? live?.platform, storeStateWords(record?.state ?? live?.state ?? 'unknown', t), free != null ? t('ssFree', { size: bytes(free) }) : null].filter(Boolean).join(' · ')}</span>
              </span>
              {pg && a ? ((status) => status.key === 'reachable' ? null : (
                // a reachable database says nothing: only a machine that can't reach it (or is being checked) is named
                <ReachWord status={status} t={t} machine={name}
                  onEdit={on.editConnection} onStart={() => on.startMachine(name)} onUpdate={() => on.openMachine(name)} />
              ))(reachStatus(a.reach, { checking: checking, machine: record ? { state: record.state, reason: record.reason ?? null } : null })) : null}
              <button type="button" className={css.stTabLink} disabled={!live} onClick={() => setCreating(name)} data-store-new-sandbox={name}>
                <IconPlusOutlineRegular size={10} /> {t('newSandbox')}
              </button>
              {pg ? (
                <button type="button" className={css.spGo} disabled={!!busy} aria-label={t('rowDetach', { machine: name })} title={busy ?? t('rowDetach', { machine: name })} onClick={() => on.detach(name)}>
                  <IconCloseOutlineRegular size={11} />
                </button>
              ) : null}
            </div>
            {boxes.length ? (
              <ul className={css.stList}>
                {boxes.map((b) => {
                  const ws = wsOf.get(b.name) ?? []
                  return (
                    <li key={b.name} className={`${css.stRow} ${css.smSandbox}`} data-store-used-by={b.name}>
                      <span className={css.smMark} aria-hidden="true"><SandboxGlyph size={14} /></span>
                      <span className={css.stRowMain}>
                        <button type="button" className={css.ssLink} onClick={() => openSandbox(name, b.name)}>{b.name}</button>
                        <span className={css.ssSub}>{[storeStateWords(b.state ?? 'unknown', t), t(ws.length === 1 ? 'ssWorkspacesOne' : 'ssWorkspacesN', { n: String(ws.length) })].join(' · ')}</span>
                      </span>
                      <span className={css.stChips}>
                        {ws.map((w) => <span key={w.name} className={ptCss.runningPill}><i aria-hidden="true" />{[w.name, w.branch].filter(Boolean).join(' · ')}</span>)}
                      </span>
                      <MoreMenu label={t('smSandboxActions', { name: b.name })}>
                        {(close) => (
                          <>
                            <MenuItemButton onSelect={() => { close(); openSandbox(name, b.name) }}>{t('smOpenWorkspaces')}</MenuItemButton>
                            <MenuItemButton onSelect={() => { close(); setRemoving(b.name) }}>{t('smRemoveSandbox')}</MenuItemButton>
                          </>
                        )}
                      </MoreMenu>
                      <button type="button" className={css.spGo} aria-label={t('ssOpenSandbox', { name: b.name })} onClick={() => openSandbox(name, b.name)}>
                        <IconChevronRightOutlineRegular size={14} />
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : <p className={css.smNone}>{fleet ? t('smNoSandbox') : '…'}</p>}
          </section>
        )
      }) : <p className={css.stEmpty}>{pg ? t('rowNoMachinesBody') : '—'}</p>}
      {creating ? (
        <NewSandboxDialog machine={machineOf(creating)} taken={(fleet?.sandboxes ?? []).map((b) => b.name)}
          project={s.projects[0] ? `${s.name}/${s.projects[0]}` : undefined} onClose={() => setCreating(null)} />
      ) : null}
      {removing ? <DeleteSandboxDialog name={removing} onClose={() => setRemoving(null)} onDeleted={() => setRemoving(null)} /> : null}
    </div>
  )
}
