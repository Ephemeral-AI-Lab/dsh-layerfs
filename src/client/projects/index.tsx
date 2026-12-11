/**
 * Projects area of dsh-layerfs: the project dialog (`setup/ProjectDialog.tsx`)
 * that creates and imports projects from the Storage pages, the project
 * inventory (docs/specs/sessions-bind-by-use.md §5), and the "opening" pill
 * while a conversation opened from there resolves. There is no sidebar view:
 * DSH's workspace list is the only session list.
 */
import type { LayerfsApi } from '../api.ts'
import { NS as PICKER_NS, locales as pickerLocales } from '../picker/locale.ts'
import { locales as listLocales, NS as LIST_NS, type ListT } from './list-locale.ts'
import { ProjectDialogMount, setProjectDialogRenderer } from './dialog.ts'
import { OpeningConversation } from './opening.tsx'
import { locales as setupLocales, NS as SETUP_NS, type SetupT } from './setup/locale.ts'
import { ProjectDialog } from './setup/ProjectDialog.tsx'

/**
 * Register the project dialog and its host.
 * @param ctx - the plugin's client context (slots, locale).
 * @param api - the host API the dialog reads through.
 */
export function registerProjects(ctx: any, api: LayerfsApi): void {
  ctx.effect(() => ctx.locale.register(LIST_NS, listLocales), 'dsh-layerfs: project list locale')
  ctx.effect(() => ctx.locale.register(SETUP_NS, setupLocales), 'dsh-layerfs: project dialog locale')
  // the shared project creation helpers' copy (`picker/NewProjectForm.tsx`)
  ctx.effect(() => ctx.locale.register(PICKER_NS, pickerLocales), 'dsh-layerfs: picker locale')
  const ts: SetupT = ctx.locale.bind(SETUP_NS)
  const tl: ListT = ctx.locale.bind(LIST_NS)
  ctx.effect(() => setProjectDialogRenderer((request) => <ProjectDialog api={api} t={ts} request={request} />), 'dsh-layerfs: project dialog')
  // An always-mounted host at the sidebar foot (dialog.ts).
  ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action', id: 'dsh-layerfs.project-dialog', locale: SETUP_NS,
  }, ProjectDialogMount)), 'dsh-layerfs: project dialog host')
  // B2: a closed conversation takes about a second to resolve, and DSH
  // has nothing to select before then. The frame overlay says so honestly; it
  // never touches the Chat, the composer or the tab row.
  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'dsh-layerfs.opening-conversation', locale: LIST_NS,
    inject: () => ({ api, t: tl }),
  }, OpeningConversation)), 'dsh-layerfs: opening conversation')
}
