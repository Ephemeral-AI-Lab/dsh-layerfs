/**
 * dsh-layerfs, browser half: mounts the `layerfs` Remote namespace, opens the
 * host event stream, and contributes the sidebar's one LayerFS row and the
 * Center page it opens (machines, Stores, projects, and the Health
 * and Logs pages under Center's bar), the project dialog and the
 * conversation views of sessions bound to LayerFS projects through DSH's slots.
 */
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import { z } from 'zod'
import { remoteSpec } from '../shared/remote-spec.ts'
import { createApi } from './api.ts'
import { locales as doctorLocales, NS as DOCTOR_NS } from './doctor/locale.ts'
import { NS, locales } from './locale.ts'
import { registerMachines } from './machines/index.tsx'
import { PANEL_ID as STORAGE_PANEL, registerStorage } from './storage/index.tsx'
import { registerLogs } from './logs/index.tsx'
import { registerProjects } from './projects/index.tsx'
import { registerProjectReference } from './reference/index.tsx'
import { registerViews } from './views/index.tsx'
import { registerSetup } from './setup/index.tsx'
import { syncLocale } from './ui/locale-sync.ts'
import './ui/tones.module.css'
// Responsive scale: the one place the plugin's touch sizes and safe-area
// tokens live (ui/responsive.css). Loaded once for every plugin surface.
import './ui/responsive.css'
// Motion scale: the curves and durations of continuous transitions (ui/motion.css, ui/flip.ts).
import './ui/motion.css'
import './ui/radius.module.css'
import { installFocusReturn } from './ui/focus-return.ts'

export const inject = ['slots', 'locale', 'remote', 'layout']

export function apply(ctx: any): void {
  // a dialog opened from a menu item gives focus back to the menu's button when it closes
  if (typeof document !== 'undefined') installFocusReturn()
  ctx.effect(() => ctx.locale.register(NS, locales), 'dsh-layerfs: locale')
  ctx.effect(() => ctx.locale.register(DOCTOR_NS, doctorLocales), 'dsh-layerfs: doctor locale')
  // times, dates and memoized views follow the active locale (ui/locale-sync.ts)
  const followLocale = () => syncLocale(ctx.locale.getLocale?.().active)
  followLocale()
  ctx.effect(() => ctx.locale.subscribe?.(followLocale) ?? (() => {}), 'dsh-layerfs: locale clock')
  const info = createTypertRemoteInfo(remoteSpec(z) as never, z)
  ctx.effect(() => {
    let dispose: undefined | (() => unknown)
    let gone = false
    void ctx.remote.$mount(info).then((d: () => unknown) => { if (gone) void d(); else dispose = d })
    return () => { gone = true; void dispose?.() }
  }, 'dsh-layerfs: remote')
  const workspace = () => ctx.get?.('uiWorkspace')
  const api = createApi(() => ctx.get?.('remote.layerfs'), {
    currentSessionId: () => {
      const summaries = ctx.get?.('sessions')?.list?.getSnapshot?.()?.byId ?? {}
      return (Object.values(summaries) as any[]).find((session) => (session.retainedBy?.mainView ?? 0) > 0)?.id
    },
    openPanel: (id) => ctx.layout.selectPanel(id),
    openWorkspace: async (id) => { await workspace()?.openWorkspace(id) },
    openSession: (id) => { workspace()?.openSession(id) },
    // DSH's client catalog: an id it has not announced cannot be opened
    // (`sessions.retain: unknown session`), so a host navigation waits for it.
    knowsSession: (id) => !!ctx.get?.('sessions')?.list?.getSnapshot?.()?.byId?.[id],
    // The host's open answer carries the same summary `api-session/added` does:
    // seeding the catalog with it keeps the open working when that event is lost.
    admitSession: (summary) => {
      try { ctx.get?.('sessions')?.handleSessionAdded?.(summary) } catch (error) { console.warn('[dsh-layerfs] could not admit the opened session', error) }
    },
    // The page's catalog read may have failed or timed out; one explicit read
    // makes the opened id appear before the row gives up and shows a refusal.
    refreshSessions: async () => { await ctx.get?.('sessions')?.refresh?.() },
    // DSH's public New session with a draft (UiWorkspace.startSession): it opens the
    // workspace's blank session and prepares its composer through
    // `conversation.input.requestDraftInitialization` before navigation shows it.
    startSession: (workspaceId, options) => {
      const ui = workspace()
      if (!ui?.startSession) throw new Error('DSH\'s workspace navigation is not available')
      ui.startSession(workspaceId, options)
    },
    // DSH's session catalog: `running` is the Host's running state of each listed session.
    runningSessionIds: () => {
      const summaries = ctx.get?.('sessions')?.list?.getSnapshot?.()?.byId ?? {}
      return (Object.values(summaries) as any[]).filter((s) => s?.running === true && s.origin !== 'subagent').map((s) => String(s.id))
    },
    onSessions: (listener) => ctx.get?.('sessions')?.list?.subscribe?.(listener) ?? (() => {}),
  }, workspace)
  ctx.effect(() => () => api.dispose(), 'dsh-layerfs: api')
  // Browser automation handle (tools/, test/): opt-in per browser profile.
  if (typeof window !== 'undefined' && window.localStorage?.getItem('dsh-layerfs:debug') === '1') {
    ctx.effect(() => { (window as any).__dshLayerfs = api; return () => { delete (window as any).__dshLayerfs } }, 'dsh-layerfs: debug')
  }
  const machines = registerMachines(ctx, api, [STORAGE_PANEL])
  registerStorage(ctx, api, machines)
  registerSetup(ctx, api, machines.t)
  registerLogs(ctx)
  registerProjects(ctx, api)
  registerProjectReference(ctx, api)
  registerViews(ctx, api, machines)
}
