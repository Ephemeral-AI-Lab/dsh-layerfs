/**
 * The Storage page: one page at a time under a navigation bar (`Nav.tsx`).
 * The Overview is home; every machine, Sandbox, Store or project it links to
 * opens in its place, Back and Forward walk the pages
 * visited, the breadcrumb leads back up (and sideways through its switchers),
 * and Jump to opens anything by name. There is no sidebar: what the tree did
 * lives on the pages (Store menus push, pull and move; machine cards power and
 * add Sandboxes) and in the bar (running transfers, Refresh, Add).
 * The view is read again on the host's `storage` events, after each action
 * and on a poll; jobs move on `storage-job` events. Doctor and Logs open from
 * the bar (and Jump to). Settings opens the setup modal. Machines and
 * Sandboxes come from the Machines controller, polled while the page shows.
 * A link from another page (`openStorage`) opens its page here.
 */
import { SkeletonRows, SkeletonTable } from '../ui/Skeleton.tsx'
import { PageSearchTarget } from '../ui/PageSearch.tsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, IconArchiveOutlineRegular, IconFolderOpenOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives'
import { MachinesGlyph, SandboxGlyph, StoreGlyph, StoreKindGlyph } from '../machines/icons.tsx'
import { LayerfsGlyph } from '../overview/glyph.tsx'
import { bytes } from '../files/format.ts'
import { enc, type LayerfsApi } from '../api.ts'
import type { DoctorT } from '../doctor/locale.ts'
import { DoctorOutcomeBar, useStartDoctor } from '../doctor/Doctor.tsx'
import { useQuery } from '../files/use-query.ts'
import { LogsPage, type LogsT } from '../logs/index.tsx'
import { AddMachineDialog } from '../machines/AddMachineDialog.tsx'
import { MachinesProvider, useMachinesContext, type MachinesPageProps, type Translate as MachinesT } from '../machines/context.tsx'
import { MachineDetail } from '../machines/MachineDetail.tsx'
import { MachineWorkspaces, pickSandbox } from './MachineWorkspaces.tsx'
import { NewSandboxDialog, machineSupportsNewSandbox, projectSupportsMachine } from '../machines/Sandboxes.tsx'
import { canAddMachine, sandboxPlace, sandboxStores, type AvailableView, type MachineInfo } from '../machines/model.ts'
import { projectDialog } from '../projects/dialog.ts'
import { takeStorageRequest, useStorageRequest } from '../projects/navigation.ts'
import type { SetupModalT } from '../setup/locale.ts'
import { Card, FixContext, Loading, Page, Refusal, type FixRunner } from '../ui/index.tsx'
import { fleetFix, type RunnableFix } from '../../shared/doctor.ts'
import { fixCall } from './fix-call.ts'
import { StorageDialogs, type StorageDialog } from './dialogs.tsx'
import { HomeOverview } from './HomeOverview.tsx'
import { openWorkspaceAt } from '../machines/SandboxTerminals.tsx'
import { useHostEvents, useNow, useStorageJobs } from './hooks.ts'
import type { StorageT } from './locale.ts'
import { MachineStores } from './MachineStores.tsx'
import { bucketJobs, cardJob, inHome, movePushFailed, orderStores, upgradeLine } from './model.ts'
import { BucketPage } from './BucketPage.tsx'
import { stopInit, useInits, withAdding } from './inits.ts'
import { machineJobPercent, machineStopBlocked, runMachineJob, stopMachineJob, useMachineJobs } from '../machines/machine-jobs.ts'
import { jobTitleWords, jobWaitWords } from '../machines/job-words.ts'
import type { NavJob } from './Nav.tsx'
import { creationBar, creationStopKey, waitWords as sandboxWaitWords } from '../machines/SandboxJobs.tsx'
import { removalPercent, removalStopBlocked, stopSandboxRemove, useSandboxRemoves } from '../machines/sandbox-removes.ts'
import { stopExport, useExports } from '../exports/model.ts'
import { NavBar, useNavHistory, type AddItem, type Crumb, type JumpItem, type NavHistory, type NavPage, type Sibling } from './Nav.tsx'
import { arrivePage, leavePage } from './page-motion.ts'
import { callWords, refusalLabels } from './parts.tsx'
import { CallProgress } from '../ui/CallProgress.tsx'
import { ProjectPage } from './ProjectPage.tsx'
import type { ProjectMapShare } from './ProjectSandboxes.tsx'
import type { StoreActions } from './StoreCard.tsx'
import { PageReading } from './PaneBar.tsx'
import { StorePage } from './StorePage.tsx'
import { isTabId, underPage, writeDetailTab, type OverviewTab, type TabId } from './tabs.ts'
import type { PgCheck, ProjectSummary, StorageJob, StorageView, StoreRow } from './types.ts'
import { useDoctorCount } from '../doctor/use-doctor-count.ts'
import css from './Storage.module.css'
import { isHostName } from '../../shared/host-machine.ts'

const POLL_MS = 15_000

/** Mirror NewSandboxDialog's project filter. A stopped machine can start as part of creation. */
function sandboxMachines(view: AvailableView, projects: readonly ProjectSummary[]): MachineInfo[] {
  return view.machines.filter((m) => machineSupportsNewSandbox(m, view) && projects.some((p) => projectSupportsMachine(p, m)))
}

/** The props the DSH `main` slot renderer gives the Storage page: Storage's `t`, and the Machines controller's face with its `t`. */
export interface StorageMainProps extends Omit<MachinesPageProps, 't'> {
  t: StorageT
  /** The Machines namespace's `t`, for machine and Sandbox pages. */
  tm: MachinesT
  /** What a project's Sandboxes map needs of the conversation views. */
  map: ProjectMapShare
  /** The copy of the pages Center hosts from other areas (Logs, the setup modal). */
  more: MoreT
}

/** The `t`s of the pages Center hosts from other areas. */
export interface MoreT {
  logs: LogsT
  setup: SetupModalT
}

export function StoragePage(props: StorageMainProps): ReactNode {
  const { t, tm, api, doctorT, map, more, ...rest } = props
  // Machine pages open their links here; the ref reaches the page's latest `open`.
  const openRef = useRef<(id: TabId) => void>(() => {})
  // the page's toast, for a machine action that leaves its page (StorageIde sets it)
  const sayRef = useRef<(text: string) => void>(() => {})
  const machines = useMemo<MachinesPageProps>(() => ({
    ...rest, api, doctorT, logsT: more.logs, storageT: t, t: tm, openTab: (id: string) => { if (isTabId(id)) openRef.current(id) },
    notify: (text: string) => sayRef.current(text),
  }), [props])
  // The connection fix opens the page's own Edit connection dialog; the ref reaches the page's latest `setDialog`.
  const loginRef = useRef<(store: string) => void>(() => {})
  // a fix chain that removes data asks the Store Remove's typed-name confirm (review FAIL-1); StorageIde owns the dialog
  const confirmRef = useRef<(dialog: StorageDialog) => void>(() => {})
  return (
    <MachinesProvider props={machines}>
      <CenterFixes api={api} t={t} loginRef={loginRef} confirmRef={confirmRef}>
        <StorageIde api={api} doctorT={doctorT} t={t} openRef={openRef} sayRef={sayRef} loginRef={loginRef} confirmRef={confirmRef} map={map} more={more} />
      </CenterFixes>
    </MachinesProvider>
  )
}

/**
 * A fix chain's steps for its confirm, numbered in order (review FAIL-1): a step
 * that removes data says so (`Remove Store S and its data`), the rest by their button words.
 */
export function chainSteps(fix: Extract<RunnableFix, { kind: 'chain' }>, label: (fix: RunnableFix) => string, t: (key: 'fixStepRemoveStore' | 'fixStepDelete', vars: Record<string, string>) => string): string[] {
  return fix.steps.map((s, i) => `${i + 1}. ${s.kind === 'removeStore' ? t('fixStepRemoveStore', { name: s.store }) : s.kind === 'delete' ? t('fixStepDelete', { name: s.project }) : label(s)}`)
}

/**
 * Every refusal under Center offers its fix line as its one action
 * ({@link FixContext}). A machine's doctor fix starts that doctor (its outcome
 * in the doctor bar; the Doctor page is hidden); a PostgreSQL Store's connection fix opens Edit connection for
 * that Store (the person gives the user and password there).
 */
function CenterFixes({ api, t, loginRef, confirmRef, children }: { api: LayerfsApi, t: StorageT, loginRef: { current: (store: string) => void }, confirmRef: { current: (dialog: StorageDialog) => void }, children: ReactNode }): ReactNode {
  const { recheck, useMachines } = useMachinesContext()
  const fleet = useMachines((snapshot) => (snapshot.data?.available ? snapshot.data.machines : null))
  const startDoctor = useStartDoctor(api)
  const doctorRef = useRef(startDoctor)
  doctorRef.current = startDoctor
  const runner = useMemo<FixRunner>(() => {
    const name = (fix: RunnableFix) => ('machine' in fix ? fix.machine : 'store' in fix ? fix.store : 'project' in fix ? fix.project : 'sandbox' in fix ? fix.sandbox : '')
    const label = (fix: RunnableFix): string => {
      switch (fix.kind) {
        case 'chain': return t('fixRunChain', { n: fix.steps.length, first: label(fix.steps[0]!) })
        case 'start': return t('fixRunStart', { name: fix.machine })
        case 'stop': return t('fixRunStop', { name: fix.machine })
        case 'restart': return t('fixRunRestart', { name: fix.machine })
        case 'prune': return t('fixRunPrune')
        case 'doctor': return t('fixRunDoctor', { name: fix.machine })
        case 'removeMachine': return t('fixRunRemoveRecord', { name: fix.machine })
        case 'compact': return t('fixRunCompact', { name: fix.store })
        case 'upgrade': return t('fixRunUpgrade', { name: fix.store })
        case 'removeStore': return t('fixRunRemoveRecord', { name: fix.store })
        case 'removeSandbox': return t('fixRunCloseSandbox', { name: fix.sandbox })
        case 'delete': return t('fixRunDelete', { name: fix.project })
        case 'homeInit': return t('fixRunHomeInit')
        case 'connection': return t('pgEditConnectionShort')
        case 'attach': return t('fixRunAttach', { machine: fix.machine })
      }
    }
    return {
      run: async (fix, call) => {
        if (fix.kind === 'connection') { loginRef.current(fix.store); return }
        if (fix.kind === 'doctor') return doctorRef.current('machine', fix.machine)
        try { return await fixCall(api, fix, call) } finally { if ('machine' in fix || (fix.kind === 'chain' && fix.steps.some((s) => 'machine' in s))) void recheck() }
      },
      label: (fix) => label(fix),
      api,
      // a prune or an attach is a host call (host-calls.ts): its bar, step and Stop under the button (spec §3B, §3C)
      callOf: (fix) => fix.kind === 'prune'
        ? (hc) => <CallProgress api={api} call={hc} step={t('callRemovingUnused')} words={{ ...callWords(t, t('callStopPrune', { machine: fix.machine })), cantStop: t('callCantStopOne') }} />
        : fix.kind === 'attach'
          ? (hc) => <CallProgress api={api} call={hc} step={t('callAttaching')} words={callWords(t, t('callStopAttach', { name: fix.store }))} />
          : null,
      confirm: (fix) => fix.kind === 'chain' ? t('fixConfirmChain', { n: fix.steps.length })
        : t(fix.kind === 'delete' ? 'fixConfirmDelete' : fix.kind === 'removeMachine' || fix.kind === 'removeStore' ? 'fixConfirmRemoveRecord'
          : fix.kind === 'removeSandbox' ? 'fixConfirmCloseSandbox' : 'fixConfirmPrune', { name: name(fix) }),
      step: (i, n, fix) => t('fixChainStep', { i, n, step: label(fix) }),
      confirmChain: (fix, typed) => new Promise<boolean>((resolve) => {
        confirmRef.current({
          kind: 'confirm', title: t('fixChainTitle', { n: fix.steps.length }), body: t('fixChainBody'), action: t('fixChainAction'), name: typed,
          steps: chainSteps(fix, label, t), cancelled: () => resolve(false), run: async () => { resolve(true) },
        })
      }),
      // the accessible name names what it acts on (UI pass 3 F5): `Update (compact-demo-pg)`; words that already name it stay
      named: (fix, words) => {
        const target = fix.kind === 'chain' ? fix.steps.map(name).filter(Boolean).join(', ') : name(fix)
        return target && !words.includes(target) ? t('ariaFor', { action: words, name: target }) : words
      },
      tip: (line) => t('fixTip', { line }),
      done: t('fixDone'),
      // a refusal that says to start, stop or restart a machine whose own record is broken: that machine's fix instead, else none
      resolve: (line) => fleetFix(line, fleet),
    }
  }, [api, t, recheck, loginRef, confirmRef, fleet])
  return <FixContext.Provider value={runner}>{children}</FixContext.Provider>
}

function StorageIde({ api, doctorT, t, openRef, sayRef, loginRef, confirmRef, map, more }: { api: LayerfsApi, doctorT: DoctorT, t: StorageT, openRef: { current: (id: TabId) => void }, sayRef: { current: (text: string) => void }, loginRef: { current: (store: string) => void }, confirmRef: { current: (dialog: StorageDialog) => void }, map: ProjectMapShare, more: MoreT }): ReactNode {
  const mc = useMachinesContext()

  const fleetRead = mc.useMachines((s) => s)
  const fleet = fleetRead.data?.available ? fleetRead.data : null
  const [detailReading, setDetailReading] = useState(false)
  const [pageRefresh, setPageRefresh] = useState(0)
  const [checks, setChecks] = useState(0)
  const freshInventory = useRef(false)
  const freshCatalog = useRef(false)
  const storage = useQuery(() => {
    const path = freshInventory.current ? '/api/storage?fresh=1' : '/api/storage'
    freshInventory.current = false
    return api.call<StorageView>('GET', path, undefined, { share: true })
  }, [api], { cache: 'GET /api/storage' })
  const catalogRead = useQuery(() => {
    const path = freshCatalog.current ? '/api/projects?fresh=1' : '/api/projects'
    freshCatalog.current = false
    return api.call<ProjectSummary[]>('GET', path, undefined, { share: true })
  }, [api], { cache: 'GET /api/projects' })
  const doctor = useDoctorCount(api, checks)
  const { jobs, dismissed, dismiss, take } = useStorageJobs(api, storage.data?.jobs)
  const now = useNow(10_000)
  const [dialog, setDialog] = useState<StorageDialog | null>(null)
  // a finished action that otherwise leaves silently (a Store made, removed or disconnected): one short toast
  const [toast, setToast] = useState<{ seq: number, text: string } | null>(null)
  const say = (text: string) => setToast((x) => ({ seq: (x?.seq ?? 0) + 1, text }))
  loginRef.current = (store) => setDialog({ kind: 'pg-edit', store })
  sayRef.current = say
  confirmRef.current = setDialog
  const [failed, setFailed] = useState<unknown>(undefined)
  const [sandbox, setSandbox] = useState(false)
  const [newMachine, setNewMachine] = useState(false)

  // One page at a time: Back and Forward over the pages visited, and the Overview's section.
  const visits = useNavHistory(api)
  const active = visits.current
  // Row → page, and Back (page-motion.ts): measure what the next page grows from before it changes; nothing waits.
  const [searchTarget, setSearchTarget] = useState<HTMLDivElement | null>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const bodyOf = () => shellRef.current?.querySelector<HTMLElement>('[data-storage-page]') ?? null
  const leave = (to: TabId | null) => leavePage(active, to, bodyOf(), shellRef.current)
  const history: NavHistory = {
    ...visits,
    open: (id) => { if (id !== active) leave(id); visits.open(id) },
    back: () => { if (visits.canBack) leave(null); visits.back() },
    forward: () => { if (visits.canForward) leave(null); visits.forward() },
  }
  useLayoutEffect(() => { arrivePage(active, shellRef.current, shellRef.current, bodyOf()) }, [active])
  const [section, setSection] = useState<OverviewTab>('projects')

  const reload = storage.reload
  const reloadCatalog = catalogRead.reload
  const inventoryPage = active === 'overview' || /^(store|project|machine):/.test(active)
  const fleetPage = active === 'overview' || active === 'machines' || /^(machine|sandbox):/.test(active)
  useEffect(() => { if (fleetPage) return mc.activate() }, [mc.activate, fleetPage])
  useEffect(() => { if (!fleetPage && !fleetRead.data && fleetRead.status === 'idle') mc.reload() }, [fleetPage, fleetRead.data, fleetRead.status, mc.reload])
  useHostEvents(api, ['storage', 'storage-changed'], reload, { coalesceMs: 500 })
  useHostEvents(api, ['projects', 'projects-changed'], () => { reload(); reloadCatalog() }, { coalesceMs: 500 })
  useHostEvents(api, ['connection'], (event) => {
    if ((event.data as { connected?: boolean })?.connected) { reload(); reloadCatalog() }
  })
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (inventoryPage) reload()
      if (active === 'overview') reloadCatalog()
    }, POLL_MS)
    return () => clearInterval(id)
  }, [active, inventoryPage, reload, reloadCatalog])
  const completed = jobs.find((j) => j.ended)?.id
  useEffect(() => { if (completed) reload() }, [completed, reload])
  // Add project jobs: the nav chip lists them, and a Store something is being added to holds its other actions
  const inits = useInits(api)
  const view = useMemo(() => withAdding(storage.data, inits), [storage.data, inits])
  const catalog = useMemo(() => new Map((catalogRead.data ?? []).map((p) => [p.key, p])), [catalogRead.data])
  const refresh = () => {
    setPageRefresh((n) => n + 1)
    if (inventoryPage) {
      freshInventory.current = true
      reload()
    }
    if (active === 'overview') {
      freshCatalog.current = true
      reloadCatalog()
    }
    // A refresh must not reuse a shared answer: recheck reads the host past its view cache too.
    if (fleetPage) void mc.recheck()
  }

  // The machines board is the Overview's Machines tab: `machines` opens that tab.
  // a Sandbox has no page of its own (page simplification, 2026-12-11): its machine's Workspaces tab, that Sandbox chosen
  const open = (id: TabId) => {
    if (id.startsWith('sandbox:')) {
      const body = id.slice('sandbox:'.length)
      const machine = body.slice(0, body.indexOf('/')) || sandboxes.find((b) => b.name === body.slice(body.indexOf('/') + 1))?.machine
      if (machine) { pickSandbox(body.slice(body.indexOf('/') + 1)); writeDetailTab('machine', machine, 'sandboxes'); history.open(`machine:${machine}`); return }
    }
    if (id === 'machines') { setSection('machines'); history.open('overview') } else { if (id === 'overview') setSection('projects'); history.open(id) }
  }
  openRef.current = open
  // A link from another page asked for a page: open it once.
  const request = useStorageRequest(api)
  useEffect(() => {
    if (request === null) return
    // `machines:new`: the Overview's Machines tab with Add machine open (the Setup card's New machine…).
    if (request === 'machines:new') { open('machines'); setNewMachine(true) }
    else if (isTabId(request)) open(request)
    takeStorageRequest(api)
  }, [request])
  // A page that went away (a removed Store or project) leaves the history; the one before it shows.
  const { forget } = history
  const close = (id: TabId) => forget((page) => underPage(page, id))
  const closeStore = (name: string) => close(`store:${name}`)
  const previous = useRef(new Map<string, Set<TabId>>())
  useEffect(() => {
    const removed: TabId[] = []
    const compare = (kind: string, ids: TabId[]) => {
      const next = new Set(ids)
      for (const id of previous.current.get(kind) ?? []) if (!next.has(id)) removed.push(id)
      previous.current.set(kind, next)
    }
    if (view) compare('stores', view.stores.map<TabId>((s) => `store:${s.name}`))
    if (catalogRead.data && !catalogRead.error) compare('projects', catalogRead.data.map<TabId>((p) => `project:${p.key}`))
    if (fleet && !fleetRead.error) {
      compare('machines', fleet.machines.map<TabId>((m) => `machine:${m.name}`))
      if (!fleet.readErrors?.sandboxes) compare('sandboxes', fleet.sandboxes.map<TabId>((s) => `sandbox:${s.machine}/${s.name}`))
    }
    if (removed.length) forget((id) => removed.some((parent) => underPage(id, parent)))
  }, [view, catalogRead.data, catalogRead.error, fleet, fleetRead.error, forget])

  /** An action that answers at once (a job starts): its refusal shows on the page. */
  const act = (work: () => Promise<unknown>) => {
    setFailed(undefined)
    work().then((v) => { if (v && typeof v === 'object' && 'id' in v && 'kind' in v && 'store' in v) take([v as StorageJob]); reload() }, (e: unknown) => setFailed(e))
  }
  const retry = (j: StorageJob): Promise<unknown> => {
    if (j.kind === 'push' || movePushFailed(j)) return api.call('POST', `/api/stores/${enc(j.store)}/push`, { machine: j.target })
    if (j.kind === 'pull') return api.call('POST', `/api/stores/${enc(j.store)}/pull`)
    if (j.kind === 'move') return api.call('POST', `/api/stores/${enc(j.store)}/move`, { machine: j.target })
    // a new run: it settles what the failed one left before it marks again
    if (j.kind === 'compact') return api.call('POST', `/api/stores/${enc(j.store)}/compact`)
    return api.call('POST', `/api/stores/${enc(j.store)}/upgrade`)
  }
  const openMachine = (name: string) => open(`machine:${name}`)
  const storeNamed = (name: string) => view?.stores.find((x) => x.name === name)
  // the home forgets the bucket (its files stay); its page, if open, closes back to Home › Buckets
  const disconnectBucket = (name: string) => setDialog({
    kind: 'confirm', title: t('bkDisconnectTitle', { name }), body: t('bkDisconnectBody'), action: t('bkDisconnect'), plain: true,
    run: () => api.call('DELETE', `/api/buckets/${enc(name)}`).then(() => { refresh(); close(`bucket:${name}`); setSection('buckets') }),
  })
  // Stop/Cancel answers the job marked stopping; its CLI's reply ends it. A refusal (an upgrade's commit, a restore's install) shows on the page.
  const exportJobs = useExports(api)
  // machine jobs in the nav chip, in the machines' own words, each with its bar and Stop (docs/specs/progress-and-stop.md §1)
  const machineJobs = useMachineJobs(api)
  const navMachines = machineJobs.filter((j) => !j.ended).map((j): NavJob => {
    const label = mc.tw(jobTitleWords(j))
    const waiting = jobWaitWords(j)
    const blocked = machineStopBlocked(j)
    return {
      key: j.id, label, pct: machineJobPercent(j).pct, waiting: waiting ? mc.tw(waiting) : null, open: () => open(`machine:${j.name}` as TabId),
      stop: { label: mc.t('jobStopOf', { what: label }), blocked: blocked ? mc.t(blocked) : null, stopping: !!j.stopping, run: () => stopMachineJob(api, j.id) },
    }
  })
  // Sandbox creates and removes, each opening its machine
  const creations = mc.useCreations((all) => all)
  const removals = useSandboxRemoves(api)
  const navSandboxes = [
    ...Object.values(creations).filter((c) => !['done', 'failed', 'stopped'].includes(c.phase)).map((c): NavJob => {
      const blocked = creationStopKey(c)
      return {
        key: c.id, label: mc.t('sbNavCreating', { name: c.input.name }), pct: creationBar(c), waiting: sandboxWaitWords(c.waiting, mc.t),
        open: () => open(`machine:${c.input.machine}` as TabId),
        stop: { label: mc.t('sbStopCreate', { name: c.input.name }), blocked: blocked ? mc.t(blocked) : null, stopping: !!c.stopping, run: () => mc.stopCreation(c.id) },
      }
    }),
    ...removals.filter((r) => !r.ended).map((r): NavJob => {
      const blocked = removalStopBlocked(r)
      return {
        key: r.id, label: mc.t('sbNavDeleting', { name: r.name }), pct: removalPercent(r).pct, waiting: sandboxWaitWords(r.waiting, mc.t),
        open: () => open('overview' as TabId),
        stop: { label: mc.t('sbStopRemove', { name: r.name }), blocked: blocked === 'running' ? mc.t('jobStopRunning') : blocked ? mc.t('sbStopRemovePast') : null, stopping: !!r.stopping, run: () => stopSandboxRemove(api, r.id) },
      }
    }),
  ]
  const navMore = [...navMachines, ...navSandboxes]
  const stopJob = (j: StorageJob): Promise<unknown> => api.call<StorageJob>('POST', `/api/storage-jobs/${enc(j.id)}/stop`).then((job) => { if (job && typeof job === 'object' && 'id' in job) take([job]) }, (e: unknown) => setFailed(e))
  const actionsFor = (s: StoreRow): StoreActions => ({
    push: () => setDialog({ kind: 'push', store: s }),
    // a whole Store moves: say from where, to where and how much first (verification pass 2026-12-11: it ran on one menu click)
    pull: () => setDialog({
      kind: 'confirm', title: t('confirmTitlePull', { name: s.name }),
      body: t(s.projects.length === 1 ? 'confirmPullBodyOne' : 'confirmPullBody', { name: s.name, machine: s.machine ?? '?', size: s.size ? bytes(s.size.bytes) : t('sizeUnknown'), n: s.projects.length }),
      action: t('pullAction'), plain: true,
      run: () => api.call('POST', `/api/stores/${enc(s.name)}/pull`).then((v) => { if (v && typeof v === 'object' && 'id' in v && 'kind' in v && 'store' in v) take([v as StorageJob]); reload() }),
    }),
    move: () => setDialog({ kind: 'move', store: s }),
    compact: () => setDialog({
      kind: 'confirm', title: t('confirmTitleCompact', { name: s.name }), body: t('confirmCompactBody'), action: t('compactAction'), plain: true,
      run: () => api.call('POST', `/api/stores/${enc(s.name)}/compact`).then((job) => { if (job && typeof job === 'object' && 'id' in job && 'kind' in job) take([job as StorageJob]) }),
    }),
    // an older-format Store, when the runtime has store.upgrade (#804): the formats, then one Upgrade button
    ...(view?.upgrade ? {
      upgrade: () => {
        const line = upgradeLine(s.format, t)
        setDialog({
          kind: 'confirm', title: t('confirmTitleUpgrade', { name: s.name }), body: line ? t('confirmUpgradeBody', { line }) : t('confirmUpgradeBodyPlain'), action: t('upgradeAction'), plain: true,
          run: () => api.call('POST', `/api/stores/${enc(s.name)}/upgrade`).then((job) => { if (job && typeof job === 'object' && 'id' in job && 'kind' in job) take([job as StorageJob]) }),
        })
      },
    } : {}),
    // Cancel answers the job marked stopping; its CLI's reply ends it. A refusal (at commit) shows on the page.
    stopJob,
    // Check: the host reads the Store's format and keeps it on the job (Upgraded or Outdated)
    checkJob: (j) => api.call<StorageJob>('POST', `/api/storage-jobs/${enc(j.id)}/inspect`).then((job) => { if (job && typeof job === 'object' && 'id' in job) take([job]); reload() }, (e: unknown) => setFailed(e)),
    remove: () => setDialog({
      kind: 'confirm', title: t('confirmTitleRemove', { name: s.name }), body: t('confirmRemoveBody', { n: s.projects.length }), action: t('removeAction'), name: s.name,
      run: () => api.call('DELETE', `/api/stores/${enc(s.name)}?confirm=${enc(s.name)}`).then(() => { closeStore(s.name); say(t('toastStoreRemoved', { name: s.name })) }),
    }),
    disconnect: () => setDialog({
      kind: 'confirm', title: t('confirmTitlePg', { name: s.name }), body: t((s.projectsCount ?? s.projects.length) === 1 ? 'pgDisconnectBodyOne' : 'pgDisconnectBody', { n: s.projectsCount ?? s.projects.length }), action: t('disconnectAction'),
      run: () => api.call('POST', `/api/stores/${enc(s.name)}/disconnect`).then(() => { closeStore(s.name); say(t('toastStoreDisconnected', { name: s.name })) }),
    }),
    start: () => act(() => runMachineJob(api, 'start', s.machine ?? '')),
    addProject: () => setDialog({ kind: 'add-project', store: s.name }),
    startMachine: (machine) => act(() => runMachineJob(api, 'start', machine)),
    editConnection: () => setDialog({ kind: 'pg-edit', store: s.name }),
    // the host, then the attached machines; LayerFS records each reach, the view is read again; a refusal shows on the page
    check: () => {
      setFailed(undefined)
      return api.call<PgCheck>('GET', `/api/stores/${enc(s.name)}/check`).then((c) => { reload(); return c }, (e: unknown) => { setFailed(e); return null })
    },
    attach: () => setDialog({ kind: 'attach', store: s.name }),
    ...(s.kind === 'sqlite' ? {
      backupTo: (bucket?: string, fresh?: boolean) => setDialog(view?.buckets.length
        ? { kind: 'backup', store: s, bucket, fresh }
        : { kind: 'bucket', then: (b) => ({ kind: 'backup', store: s, bucket: b }) }),
      connectBucket: () => setDialog({ kind: 'bucket', then: (b) => ({ kind: 'backup', store: s, bucket: b }) }),
      keepBoth: (bucket: string, file: string) => setDialog({ kind: 'keep-both', store: s, bucket, file }),
      reload,
      // the copy replaces the Store (LayerFS refuses it when the Store changed since its last transfer)
      restore: (bucket: string, file: string) => setDialog({
        kind: 'confirm', title: t('bkRestoreTitle', { store: s.name }), body: t('bkRestoreBody', { file, bucket }), action: t('bkRestore'), plain: true,
        run: () => api.call('POST', `/api/buckets/${enc(bucket)}/restore`, { store: s.name, file }).then((job) => { if (job && typeof job === 'object' && 'id' in job && 'kind' in job) take([job as StorageJob]) }),
      }),
    } : {}),
    // confirmed, and said when done (tutorial issues 26/27: one click detached with no word); LayerFS refuses it while a Sandbox of the Store is there
    detach: (machine) => setDialog({
      kind: 'confirm', title: t('detachTitle', { machine, store: s.name }), body: t('detachBody', { machine, store: s.name }), action: t('rowDetachShort'), plain: true,
      call: { step: t('callDetaching'), stop: t('callStopDetach', { name: machine }) },
      run: (_force, call) => api.call('POST', `/api/stores/${enc(s.name)}/detach`, { machine, ...(call ? { call } : {}) }).then(() => { reload(); say(t('toastDetached', { machine, store: s.name })) }),
    }),
    retry: (j) => { dismiss(j.id); act(() => retry(j)) },
    dismiss: (j) => dismiss(j.id),
    openMachine,
  })

  // ---------- what the bar shows: crumbs, Jump to, Add ----------

  const machineWord = (name: string) => name
  /** Every machine once: the home, Docker, then created machines by name. */
  const places = useMemo(() => {
    const byName = new Map<string, string>()
    for (const m of view?.machines ?? []) byName.set(m.name, m.platform)
    for (const m of fleet?.machines ?? []) byName.set(m.name, m.platform)
    const rank = (name: string, platform: string) => (isHostName(name) || platform === 'host' ? 0 : platform === 'docker' ? 1 : 2)
    return [...byName].map(([name, platform]) => ({ name, platform }))
      .sort((a, b) => rank(a.name, a.platform) - rank(b.name, b.platform) || a.name.localeCompare(b.name))
  }, [view?.machines, fleet?.machines])
  const kindWord = (s: StoreRow) => (s.kind === 'postgresql' ? 'PostgreSQL' : 'SQLite')
  /** Where a Store is: its machine (SQLite), or its server (PostgreSQL: on no machine). */
  const storeWhere = (s: StoreRow): string => s.kind === 'postgresql'
    ? s.postgresql?.server ?? t('postgresql')
    : machineWord(s.machine ?? '')
  const stores = orderStores(view?.stores ?? [])
  const sandboxes = (fleet?.sandboxes ?? []).filter((s) => s.machine)

  const root: Crumb = { key: 'root', label: t('title'), go: () => open('overview') }
  const sectionCrumb = (key: OverviewTab, label: string): Crumb => ({ key: `section:${key}`, label, go: () => { setSection(key); history.open('overview') } })
  const machineSiblings: Sibling[] = places.map((p) => ({ id: `machine:${p.name}`, label: machineWord(p.name), meta: mc.kind(p.platform) }))
  const bucketSiblings: Sibling[] = (view?.buckets ?? []).map((b) => ({ id: `bucket:${b.name}`, label: b.name, meta: b.provider === 'r2' ? t('bkR2') : t('bkS3') }))
  const storeSiblings: Sibling[] = stores.map((s) => ({ id: `store:${s.name}`, label: s.name, meta: `${kindWord(s)} · ${storeWhere(s)}`, group: s.kind }))
  // Logs: a page under Home, opened from the navigation bar (and Jump to); Settings is the Set up LayerFS modal. The Doctor page is hidden.
  const pages: NavPage[] = [
    { id: 'logs', label: t('navLogs') },
  ]
  const crumbsOf = (id: TabId): Crumb[] => {
    if (id === 'overview') return [{ key: 'root', label: t('title') }]
    const extra = pages.find((p) => p.id === id)
    if (extra) return [root, { key: id, label: extra.label }]
    const body = id.slice(id.indexOf(':') + 1)
    const machineCrumb = (name: string, here: boolean): Crumb => ({
      key: `machine:${name}`, label: machineWord(name), id: `machine:${name}`, siblings: machineSiblings, ...(here ? {} : { go: () => openMachine(name) }),
    })
    if (id.startsWith('machine:')) return [root, sectionCrumb('machines', t('ovMachines')), machineCrumb(body, true)]
    if (id.startsWith('bucket:')) return [root, sectionCrumb('buckets', t('ovBuckets')), { key: id, label: body, id, siblings: bucketSiblings }]
    if (id.startsWith('store:') || id.startsWith('project:')) {
      const storeName = id.startsWith('project:') ? body.slice(0, body.indexOf('/')) : body
      const storeCrumb: Crumb = { key: `store:${storeName}`, label: storeName, id: `store:${storeName}`, siblings: storeSiblings }
      if (id.startsWith('store:')) return [root, sectionCrumb('stores', t('ovStores')), storeCrumb]
      const project = body.slice(body.indexOf('/') + 1)
      const beside: Sibling[] = (storeNamed(storeName)?.projects ?? []).map((p) => ({ id: `project:${storeName}/${p}`, label: p, meta: storeName }))
      return [root, sectionCrumb('stores', t('ovStores')), { ...storeCrumb, go: () => open(`store:${storeName}`) }, { key: id, label: project, id, siblings: beside }]
    }
    return [root]
  }

  const jump: JumpItem[] = [
    ...stores.flatMap((s) => s.projects.map((p) => ({ id: `project:${s.name}/${p}` as TabId, group: t('jumpProjects'), label: p, where: `${s.name} · ${storeWhere(s)}` }))),
    ...stores.map((s) => ({ id: `store:${s.name}` as TabId, group: t('jumpStores'), label: s.name, where: `${kindWord(s)} · ${storeWhere(s)}` })),
    ...places.map((p) => ({ id: `machine:${p.name}` as TabId, group: t('jumpMachines'), label: machineWord(p.name), where: mc.kind(p.platform) })),
    ...sandboxes.map((b) => ({
      id: `sandbox:${b.machine ?? ''}/${b.name}` as TabId, group: t('jumpSandboxes'), label: b.name,
      where: [machineWord(b.machine ?? ''), sandboxPlace(b) ? t('jumpBound', { project: sandboxPlace(b) }) : null].filter(Boolean).join(' · '),
    })),
    ...(view?.buckets ?? []).map((b) => ({ id: `bucket:${b.name}` as TabId, group: t('jumpBuckets'), label: b.name, where: b.provider === 'r2' ? t('bkR2') : t('bkS3') })),
    ...pages.map((p) => ({ id: p.id, group: t('jumpPages'), label: p.label, where: t('title') })),
  ]

  const fleetReason = fleetRead.status === 'error' ? t('addFleetUnavailable')
    : fleetRead.data?.available === false ? fleetRead.data.reason || t('addFleetUnavailable')
    : !fleet ? t('readingMachines') : undefined
  const machineReason = fleetReason ?? (fleet && canAddMachine(fleet.platforms) ? undefined : t('addNoMachinePlatform'))
  const candidates = useMemo(() => fleet && catalogRead.data ? sandboxMachines(fleet, catalogRead.data) : [], [fleet, catalogRead.data])
  const sandboxReason = fleetReason ?? (catalogRead.error ? t('addProjectsUnavailable') : !catalogRead.data ? t('loading')
    : !candidates.length ? t('addNoSandboxMachine') : undefined)
  /** The machine New Sandbox starts on from this page: the machine shown, a Sandbox's machine, a SQLite Store's machine. */
  const sandboxMachineOf = (id: TabId): string | null => {
    if (id.startsWith('machine:')) return id.slice('machine:'.length)
    if (id.startsWith('sandbox:')) return id.slice('sandbox:'.length, id.indexOf('/')) || null
    if (id.startsWith('store:') || id.startsWith('project:')) {
      const body = id.slice(id.indexOf(':') + 1)
      const store = storeNamed(id.startsWith('project:') ? body.slice(0, body.indexOf('/')) : body)
      return store?.kind === 'sqlite' ? store.machine : null
    }
    return null
  }
  const add: AddItem[] = [
    { id: 'project', label: t('newProject'), icon: <LayerfsGlyph size={14} mono />, run: () => projectDialog.open({ mode: 'new' }) },
    { id: 'import', label: t('addImportFolder'), icon: <IconFolderOpenOutlineRegular size={14} />, run: () => projectDialog.open({ mode: 'import' }) },
    { id: 'sandbox', label: t('newSandbox'), icon: <SandboxGlyph size={14} />, group: true, disabledReason: sandboxReason, run: () => { if (!sandboxReason) setSandbox(true) } },
    // from a machine's page the new Store defaults to that machine (when it runs and is not broken)
    { id: 'store', label: t('newStore'), icon: <StoreGlyph size={14} />, run: () => setDialog({ kind: 'new-store', machine: active.startsWith('machine:') ? active.slice(8) : undefined }) },
    { id: 'database', label: t('connectDatabaseRow'), icon: <StoreKindGlyph kind="postgresql" size={14} mono />, run: () => setDialog({ kind: 'connect' }) },
    { id: 'bucket', label: t('bkConnectRow'), icon: <IconArchiveOutlineRegular size={14} />, run: () => setDialog({ kind: 'bucket' }) },
    { id: 'machine', label: t('newMachine'), icon: <MachinesGlyph size={14} />, group: true, disabledReason: machineReason, run: () => { if (!machineReason) setNewMachine(true) } },
  ]

  const dialogs = (
    <>
      <StorageDialogs api={api} t={t} dialog={dialog} view={view} onClose={() => setDialog(null)} done={refresh} onDialog={setDialog}
        onStoreMade={(store, moved) => { open(`store:${store}`); say(t(moved ? 'toastStoreMoved' : 'toastStoreMade', { name: store })) }}
        onStoreConnected={(store) => { open(`store:${store}`); say(t('toastStoreConnected', { name: store })) }} />
      {toast ? <Toast key={toast.seq} tone="success" text={toast.text} onDone={() => setToast((x) => (x?.seq === toast.seq ? null : x))} /> : null}
      {sandbox && (
        <NewSandboxDialog machine={null} taken={sandboxes.map((b) => b.name)} prefer={sandboxMachineOf(active)}
          // the create runs in the background: Home's Sandboxes list shows it (a machine page has its own column)
          onCreated={(input) => { if (active !== `machine:${input.machine}`) { setSection('sandboxes'); history.open('overview') } }}
          onClose={() => setSandbox(false)} />
      )}
      {newMachine && fleet ? (
        <AddMachineDialog view={fleet} platforms={fleet.platforms}
          // opened from the New project dialog's New machine: that dialog comes back, with the machine made when there is one
          onClose={() => { setNewMachine(false); projectDialog.resume(null) }}
          onMade={(name) => { setNewMachine(false); if (!projectDialog.resume(name)) open(`machine:${name}`) }} />
      ) : null}
    </>
  )
  const refusal = failed !== undefined ? (
    <div className={css.refusalBar}>
      <Refusal error={failed} labels={refusalLabels(t)} />
      <Button variant="ghost" size="sm" onClick={() => setFailed(undefined)}>{t('dismiss')}</Button>
    </div>
  ) : null

  const pageOf = (id: TabId): ReactNode => {
    if (id === 'logs') return <LogsPage refreshKey={pageRefresh} api={api} t={more.logs} />
    if (id.startsWith('machine:')) {
      return (
        <MachineDetail key={id} name={id.slice(8)} go={mc.go} onAddStore={(machine) => setDialog({ kind: 'to-machine', machine })}
          // before the Stores are read the tab says so (no empty list that the cards then replace)
          sandboxesTab={(m, mv, can) => <MachineWorkspaces api={api} map={map} m={m} view={mv} canCreate={can.canCreate} onCreate={can.onCreate} />}
          storesTab={(machine) => (!view ? <Card><SkeletonTable rows={3} columns={4} label={t('readingStores')} /></Card> : (
            <MachineStores machine={machine} view={view} t={t} now={now} actionsFor={actionsFor} sandboxes={sandboxes}
              busy={new Set(sandboxes.filter((b) => b.machine === machine).flatMap((b) => sandboxStores(b)))}
              onPushHere={(m) => setDialog({ kind: 'to-machine', machine: m })} onAttachStore={(m) => setDialog({ kind: 'attach', machine: m })}
              onOpenStore={(name) => open(`store:${name}`)} />
          ))} />
      )
    }
    // a Sandbox tab kept from before (no Sandbox page now): its machine's Workspaces
    if (id.startsWith('sandbox:')) {
      const body = id.slice(8)
      return <SandboxRedirect machine={body.slice(0, body.indexOf('/'))} name={body.slice(body.indexOf('/') + 1)} open={open} />
    }
    if (id === 'overview') {
      return (
        <Page wide label={t('title')}>
          <HomeOverview view={view} error={storage.error} t={t} setup={more.setup} now={now} doctor={doctor} jobs={jobs} dismissed={dismissed} sandboxes={sandboxes}
            onOpen={open} onRefresh={refresh} onCheckAgain={() => setChecks((n) => n + 1)}
            onNewStore={() => setDialog({ kind: 'new-store' })} onConnect={() => setDialog({ kind: 'connect' })}
            onConnectBucket={() => setDialog({ kind: 'bucket' })} onBucketsListed={reload}
            onEditBucket={(name) => setDialog({ kind: 'bucket-key', bucket: name })}
            onDisconnectBucket={disconnectBucket}
            onNewMachine={() => setNewMachine(true)} onNewSandbox={() => { if (!sandboxReason) setSandbox(true) }} sandboxReason={sandboxReason}
            onAddStore={(machine) => setDialog({ kind: 'to-machine', machine })}
            onRemoveProject={(store, project) => setDialog({
              kind: 'confirm', title: t('removeProjectTitle', { name: project }), body: t('removeProjectBody'), action: t('deleteAction'), name: project,
              run: () => api.call('DELETE', `/api/projects/${enc(`${store}/${project}`)}`).then(() => { refresh(); close(`project:${store}/${project}`); say(t('toastProjectDeleted', { name: project })) }),
            })}
            onRetry={(j) => { dismiss(j.id); act(() => retry(j)) }} onDismiss={(j) => dismiss(j.id)}
            actionsFor={actionsFor} refreshKey={pageRefresh}
            tab={section} onTab={setSection} />
        </Page>
      )
    }
    if (id.startsWith('store:')) {
      const name = id.slice(6)
      const s = view?.stores.find((x) => x.name === name)
      if (!view) return <Page label={t('title')}><Card><SkeletonRows rows={4} label={t('readingStores')} className={css.skeletonPad} /></Card></Page>
      return (
        <Page label={t('title')}>
          <StorePage refreshKey={pageRefresh} name={name} view={view} t={t} api={api} doctorT={doctorT} now={now} job={cardJob(jobs, name, dismissed, now)} jobs={jobs.filter((j) => j.store === name)}
            catalog={catalog} on={s ? actionsFor(s) : undefined} onOpenProject={(key) => open(`project:${key}`)} onOpen={open}
            onOpenWorkspace={(m) => { openWorkspaceAt(m.sandbox.name, m.ws); mc.go({ kind: 'sandbox', machine: m.sandbox.machine ?? '', name: m.sandbox.name, tab: 'terminals' }) }} />
        </Page>
      )
    }
    if (id.startsWith('bucket:')) {
      const name = id.slice(7)
      if (!view) return <Page label={t('title')}><Card><SkeletonRows rows={4} label={t('readingStores')} className={css.skeletonPad} /></Card></Page>
      const named = (store: StoreRow) => actionsFor(store)
      return (
        <Page label={t('title')}>
          <BucketPage name={name} view={view} api={api} t={t} now={now} jobs={bucketJobs(jobs, name, dismissed, now)} on={{
            backUp: (s, fresh) => named(s).backupTo?.(name, fresh),
            restore: (s, file) => named(s).restore?.(name, file),
            keepBoth: (s, file) => named(s).keepBoth?.(name, file),
            restoreAs: (file) => setDialog({ kind: 'restore-as', bucket: name, file }),
            editKey: () => setDialog({ kind: 'bucket-key', bucket: name }),
            disconnect: () => disconnectBucket(name),
            openStore: (store) => open(`store:${store}`),
            listed: reload,
            retry: (j) => { dismiss(j.id); act(() => retry(j)) },
            dismiss: (j) => dismiss(j.id),
            stop: stopJob,
          }} />
        </Page>
      )
    }
    if (id.startsWith('project:')) {
      const key = id.slice(8)
      const store = key.slice(0, key.indexOf('/'))
      return (
        <Page label={t('title')}>
          <ProjectPage refreshKey={pageRefresh} api={api} t={t} map={map} project={key} store={view?.stores.find((x) => x.name === store)} onDialog={setDialog} onOpenStore={(store) => open(`store:${store}`)}
            // deleted from its own page: its Store's page shows (where it was), and a toast says so (tutorial issue 25)
            onRemoved={() => { reload(); reloadCatalog(); close(id); open(`store:${store}`); say(t('toastProjectDeleted', { name: key.slice(key.indexOf('/') + 1) })) }} />
        </Page>
      )
    }
    return null
  }

  return (
    <div ref={shellRef} className={css.shell}>
      <div className={css.navArea}>
        <NavBar searchRef={setSearchTarget} t={t} history={history} crumbs={crumbsOf(active)} jump={jump} sessions={map.sessions} onSession={api.openSession} jobs={jobs} inits={inits} onStopJob={stopJob} onStopInit={(j) => stopInit(api, j.id)} exports={exportJobs} onStopExport={(j) => stopExport(api, j.id)} more={navMore} refreshing={detailReading || (fleetPage && fleetRead.status === 'loading') || (inventoryPage && storage.loading) || (active === 'overview' && catalogRead.loading)}
          onRefresh={active === 'overview' || active === 'logs' ? undefined : refresh} home={active === 'overview'} add={add} onOpen={open} />
      </div>
      {refusal}
      <div className={css.doctorBar}><DoctorOutcomeBar t={doctorT} /></div>
      <div className={css.panels}>
        <div key={active} className={css.tabBody} data-storage-page={active}>
          <PageReading.Provider value={setDetailReading}>
            <PageSearchTarget.Provider value={searchTarget}>{pageOf(active)}</PageSearchTarget.Provider>
          </PageReading.Provider>
        </div>
      </div>
      {dialogs}
    </div>
  )
}

/** A Sandbox tab kept from before there was no Sandbox page: opens its machine's Workspaces, that Sandbox chosen. */
function SandboxRedirect({ machine, name, open }: { machine: string, name: string, open: (id: TabId) => void }): ReactNode {
  useEffect(() => { open(`sandbox:${machine}/${name}` as TabId) }, [machine, name]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
