/**
 * Conversation views of dsh-layerfs (docs/specs/conversation-views.md,
 * docs/specs/sessions-bind-by-use.md §3): the session tabs (the LayerFS
 * Trajectory in place of DSH's, docs/specs/layerfs-trajectory.md, and
 * Workspaces) and the project tabs (Files, History, Stats) beside DSH's Chat,
 * registered on the public `conversation.view` slot while a conversation on
 * screen has used at least one LayerFS project.
 */
import { useEffect, type ComponentType } from 'react'
import type { LayerfsApi } from '../api.ts'
import { NS as DOCTOR_NS } from '../doctor/locale.ts'
import { LOGS_NS } from '../logs/index.tsx'
import type { MachinesShare } from '../machines/index.tsx'
import { NS as STORAGE_NS, type StorageT } from '../storage/locale.ts'
import { FILES_VIEW, FilesView, HeaderProjectPicker, HISTORY_VIEW, HistoryView, SANDBOX_VIEW, STATS_VIEW, type MachinesBase, type ViewInjected, type ViewProps } from './FileViews.tsx'
import type { SessionsSource } from './hooks.ts'
import { FILES_ACCEPTS, HISTORY_ACCEPTS, routingTarget } from './focus.ts'
import { NS, locales, type Translate } from './locale.ts'
import { rootOf } from './model.ts'
import { hasBound, sessionProjectsStore } from './session-projects.ts'
import { SandboxView } from './SandboxView.tsx'
import { StatsView } from './StatsView.tsx'
import { createLiveStepSource, type LiveStepsSource } from './live-step.ts'
import { stockTrajectory } from './stock-trajectory.ts'
import { TRAJECTORY_VIEW, TrajectoryView } from './TrajectoryView.tsx'

export { FILES_VIEW, HISTORY_VIEW, SANDBOX_VIEW, STATS_VIEW, TRAJECTORY_VIEW }

function HiddenComposer(): null { return null }

/** How long the LayerFS/DSH mode must hold before the Trajectory switches. */
const MODE_SETTLE_MS = 150

/** DSH's session list, read through the client root context. */
export function sessionsSource(ctx: any): SessionsSource | undefined {
  const list = ctx.get?.('sessions')?.list
  if (!list || typeof list.getSnapshot !== 'function' || typeof list.subscribe !== 'function') return undefined
  return { getSnapshot: () => list.getSnapshot(), subscribe: (listener) => list.subscribe(listener) }
}

export function registerViews(ctx: any, api: LayerfsApi, machinesShare: MachinesShare): void {
  ctx.effect(() => ctx.locale.register(NS, locales), 'dsh-layerfs: conversation views locale')
  const t: Translate = ctx.locale.bind(NS)
  // The Workspaces tab draws the Sandbox page's Workspace pane and Mount form: the Machines face, made once
  // (a Machines provider rebuilds its context when its props change)
  const { hooks: machineHooks, ...face } = machinesShare.face
  // Stats mounts the Storage page's project panel, with that page's copy (and Mount a Workspace's Attach shows a reach with it).
  const storageT: StorageT = ctx.locale.bind(STORAGE_NS)
  const machines: MachinesBase = { ...face, api, t: machinesShare.t, doctorT: ctx.locale.bind(DOCTOR_NS), logsT: ctx.locale.bind(LOGS_NS), storageT }
  // While a LayerFS view is open the composer steps aside: a
  // `conversation.composer` election that renders nothing (DSH keeps the stock
  // composer mounted, so a draft survives). Known limit: the election is keyed
  // by session, because DSH's `conversation.composer` chain gives `select`
  // only `{ sessionId, session, pendingInteraction }` (and `conversation.view`
  // injects only the session id): no pane identity or selected view. A split
  // view showing the same session as Chat in one pane and a LayerFS tab in the
  // other hides both panes' composers. Fixing it needs that DSH seam (the
  // pane's selected view, or a pane id, in ComposerChainProps). A chain elects in ASCENDING
  // priority and the first non-null `select` wins, so this entry sits above
  // every takeover it must yield to: approval priority 1, user questions
  // default 0, subagent read-only -10. It renders only when none matches.
  const hidden = new Map<string, { count: number, dispose: () => void }>()
  const hideComposer = (sessionId: string) => {
    const held = hidden.get(sessionId)
    if (held) held.count++
    else {
      const dispose = ctx.slots.register({
        name: 'conversation.composer', priority: 100,
        select: (owner: { sessionId?: string }) => (owner?.sessionId === sessionId ? true : null),
      }, HiddenComposer)
      hidden.set(sessionId, { count: 1, dispose })
    }
    return () => {
      const entry = hidden.get(sessionId)
      if (!entry || --entry.count > 0) return
      hidden.delete(sessionId)
      entry.dispose()
    }
  }
  ctx.effect(() => () => { for (const entry of hidden.values()) entry.dispose(); hidden.clear() }, 'dsh-layerfs: composer elections')
  // Stable per session, so a view's effect does not re-elect on every render.
  const hiders = new Map<string, () => () => void>()
  const hiderOf = (sessionId: string) => {
    let hider = hiders.get(sessionId)
    if (!hider) { hider = () => hideComposer(sessionId); hiders.set(sessionId, hider) }
    return hider
  }
  // The running assistant step streams on the session's client event feed (the
  // window behind `SessionBinding.eventSource`); one source per retained binding,
  // so a tab switch or re-render keeps its place and the source goes with the binding.
  const liveSources = new WeakMap<object, LiveStepsSource>()
  const liveStepOf = (sessionId: string): LiveStepsSource | undefined => {
    const binding = ctx.get?.('sessions')?.binding?.(String(sessionId))
    if (!binding?.eventSource) return undefined
    let source = liveSources.get(binding)
    if (!source) {
      source = createLiveStepSource(binding.eventSource)
      liveSources.set(binding, source)
    }
    return source
  }
  const inject = (sessionId: string): ViewInjected => ({
    sessionId: String(sessionId), api, t, storageT, machines, hooks: machineHooks, sessions: sessionsSource(ctx),
    liveStep: liveStepOf(String(sessionId)),
    hideComposer: hiderOf(String(sessionId)),
  })
  // `accepts`: the focus kinds a view takes from `openView` (focus.ts). DSH 0.3 drops a jump unless
  // the view's Conversation target lists its kind, so Files and History register one beside their tab;
  // the Trajectory's is the stock one, or the one stock-trajectory.ts seats while the stock is suspended.
  const views: { id: string, order: number, priority?: number, label: string, component: ComponentType<ViewProps>, accepts?: readonly string[] }[] = [
    // LayerFS mode: same id as DSH's stock Trajectory, one rank lower, so the
    // slot renders this view even before the stock entry is suspended.
    { id: TRAJECTORY_VIEW, order: 10, priority: -1, label: 'tabTrajectory', component: TrajectoryView },
    { id: FILES_VIEW, order: 20, label: 'tabFiles', component: FilesView, accepts: FILES_ACCEPTS },
    { id: HISTORY_VIEW, order: 30, label: 'tabHistory', component: HistoryView, accepts: HISTORY_ACCEPTS },
    { id: SANDBOX_VIEW, order: 50, label: 'tabSandbox', component: SandboxView },
    // After Sandbox, clear of DSH's experimental Stats (id `stats`, order 40).
    { id: STATS_VIEW, order: 60, label: 'tabStats', component: StatsView },
  ]
  // DSH's tab row is global, not per session, so the tabs are registered only
  // while a conversation on screen is bound to at least one LayerFS project
  // (its root session's own calls used one; subagents share their root's) and
  // removed when none is (DSH mode); DSH then falls back to Chat. A session that
  // never used LayerFS looks like stock DSH: Chat and the stock Trajectory.
  //
  // LayerFS mode also suspends DSH's stock Trajectory (stock-trajectory.ts), so
  // its tab does not show beside ours. The order keeps one Trajectory tab on
  // screen throughout: on, ours (shadowing) first, then the stock suspends;
  // off, the stock resumes first, then ours goes. Transitions run one at a time
  // and settle on the latest wanted mode.
  const stock = stockTrajectory(ctx)
  /** A view's Conversation target, so DSH routes `openView` to it; a refusal leaves the tab without jumps, said in the log. */
  const route = (view: { id: string, accepts?: readonly string[] }): (() => void) => {
    const registry = ctx.get?.('uiConversation')?.views
    if (!view.accepts || typeof registry?.register !== 'function') return () => {}
    try {
      return registry.register(routingTarget(view.id, view.accepts))
    } catch (error: unknown) {
      ctx.logger?.warn?.('dsh-layerfs: no jumps into %s: %s', view.id, error)
      return () => {}
    }
  }
  let registered: { id: string, dispose: () => void }[] | null = null
  let wanted = false
  let applied = false
  let running = false
  /** The plugin unloaded: no transition starts, and one in flight undoes its own suspension. */
  let unloaded = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const transition = async (on: boolean) => {
    if (on) {
      registered = views.map((view) => {
        const tab = ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view', id: view.id, order: view.order, locale: NS, label: () => t(view.label), inject,
          ...(view.priority === undefined ? {} : { priority: view.priority }),
        }, view.component))
        const target = route(view)
        return { id: view.id, dispose: () => { target(); tab() } }
      })
      try {
        await stock.suspend()
      } catch (error: unknown) {
        // Unloaded meanwhile: the unload already took every entry back.
        if (unloaded) return
        ctx.logger?.warn?.('dsh-layerfs: stock Trajectory not suspended: %s', error)
        // DSH renders every `conversation.view` entry of an id, shadowed ones
        // included: the stock tab is still there, so take our own Trajectory
        // entry back (and nothing else) to keep exactly one. The other tabs
        // and LayerFS mode stay; a later transition off resumes nothing.
        const own = registered?.find((entry) => entry.id === TRAJECTORY_VIEW)
        if (own) {
          own.dispose()
          registered = registered?.filter((entry) => entry !== own) ?? null
        }
      }
      // Unloaded while the suspension ran: the unload's resume() found nothing
      // suspended yet, so give DSH its Trajectory back now, not never.
      if (unloaded) {
        await stock.resume().catch((error: unknown) => ctx.logger?.warn?.('dsh-layerfs: stock Trajectory not resumed: %s', error))
        return
      }
    } else {
      await stock.resume().catch((error: unknown) => ctx.logger?.warn?.('dsh-layerfs: stock Trajectory not resumed: %s', error))
      for (const entry of registered ?? []) entry.dispose()
      registered = null
    }
    applied = on
  }
  const settle = () => {
    timer = undefined
    if (unloaded || running || applied === wanted) return
    running = true
    void transition(wanted).finally(() => { running = false; settle() })
  }
  // Switching conversations unmounts one header before the next mounts, and the
  // projects store reads a session's bindings again on LayerFS events: wait a
  // moment so those passing states do not stop and restart DSH's Trajectory.
  const setEnabled = (on: boolean) => {
    wanted = on
    if (timer === undefined) timer = setTimeout(settle, MODE_SETTLE_MS)
  }
  // Bindings come from the one store (`session-projects.ts`): a root with a
  // bound project enables LayerFS mode, a root with none disables it, and a
  // failed read keeps the last list (the store keeps it), so a blip does not
  // flip the tabs.
  const projects = sessionProjectsStore(api)
  /** A conversation's root session: a subagent's calls bind to its root. */
  const rootFor = (id: string) => rootOf(id, sessionsSource(ctx)?.getSnapshot()?.byId ?? {})
  // Conversations on screen: each mounted session header reports itself
  // (an invisible header entry), since DSH's session list does not notify on
  // selection changes.
  const visible = new Map<string, number>()
  const roots = () => [...new Set([...visible.keys()].map(rootFor))]
  /** Recompute the mode from the store's answers, without asking for another read. */
  const sync = () => setEnabled(roots().some((root) => hasBound(projects.entry(root).projects)))
  /** A header appeared or went: ask the store to read the conversations on screen. */
  let asked = ''
  const refresh = () => {
    const ids = roots()
    asked = ids.join('|')
    if (ids.length) projects.refresh(ids)
    sync()
  }
  const report = (sessionId: string) => {
    visible.set(sessionId, (visible.get(sessionId) ?? 0) + 1)
    refresh()
    return () => {
      const n = (visible.get(sessionId) ?? 1) - 1
      if (n > 0) visible.set(sessionId, n); else visible.delete(sessionId)
      refresh()
    }
  }
  ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions', id: 'dsh-layerfs.views-presence', order: 999,
    inject: (sessionId: string) => ({ sessionId: String(sessionId), report }),
  }, Presence)), 'dsh-layerfs: conversation views presence')
  // The project picker in the Session title row, right after the agent preset ("Standard mode",
  // order -10) and before subagents (10) and jobs (20) (owner 2026-12-11: DSH's tab row has no
  // seam): one per session, on every tab. The row clips overflow; the picker's menu portals.
  ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions', id: 'dsh-layerfs.project-picker', order: -5,
    inject: (sessionId: string) => ({ api, sessionId: String(sessionId), sessions: sessionsSource(ctx), t }),
  }, HeaderProjectPicker)), 'dsh-layerfs: project picker in the session title row')
  ctx.effect(() => {
    // The store already follows `layerfs-session` and `connection`; the views
    // only follow its answers (a binding can arrive after the settle). A
    // subagent's row can reach DSH's list after its header: read its root then.
    const off = projects.subscribe(sync)
    const offRows = sessionsSource(ctx)?.subscribe(() => { if (visible.size && roots().join('|') !== asked) refresh() }) ?? (() => {})
    return () => {
      off()
      offRows()
      // Unloading: give DSH its Trajectory back, and drop ours, at once. A
      // transition still waiting on its suspension resumes it when it lands.
      unloaded = true
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      wanted = false
      void stock.resume()
      for (const entry of registered ?? []) entry.dispose()
      registered = null
      applied = false
    }
  }, 'dsh-layerfs: conversation views for bound sessions')
}

/** Renders nothing; tells the views which conversations are on screen. */
function Presence({ sessionId, report }: { sessionId: string, report: (sessionId: string) => () => void }): null {
  useEffect(() => report(sessionId), [sessionId, report])
  return null
}
