/**
 * The host's native folder dialog (DSH's directory picker: an NSOpenPanel on
 * the computer running DSH), opened only when it can be the person's own
 * answer (tutorial issue 12):
 * - from a page on that computer (a loopback address), not a browser
 *   elsewhere, whose person would never see the dialog;
 * - not from an automated browser (`navigator.webdriver`), which no person watches;
 * - and its answer is used only when it is a folder the person chose: an
 *   absolute path. Cancel (null), anything else, or a field the person
 *   changed while the dialog was open leaves the field as it is.
 */
import type { LayerfsApi } from '../api.ts'

/** What the page knows of where it runs: its location's hostname and whether a program drives it. */
export interface PageEnv { hostname: string, webdriver: boolean }

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export const pageEnv = (): PageEnv => ({
  hostname: typeof location === 'undefined' ? '' : location.hostname,
  webdriver: typeof navigator !== 'undefined' && navigator.webdriver === true,
})

/** Whether the host's folder dialog would open in front of this page's person. */
export function pickHereAllowed(env: PageEnv = pageEnv()): boolean {
  const host = env.hostname.toLowerCase()
  return !env.webdriver && (LOOPBACK.has(host) || host.endsWith('.localhost'))
}

/** The dialog's answer as a path to fill in, or null (cancelled, or not a folder path). */
export function pickedPath(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('/') && !value.includes('\0') ? value : null
}

/**
 * Opens the host's folder dialog on a person's click and answers the folder
 * to fill in, or null to leave the field alone. `current` reads the field now:
 * when it changed while the dialog was open (the person typed), the pick is dropped.
 * Refused here (`'elsewhere'`) without opening anything when the page is not on that computer.
 */
export async function pickFolderHere(api: Pick<LayerfsApi, 'pickDirectory'>, current: () => string, env: PageEnv = pageEnv()): Promise<string | null | 'elsewhere'> {
  if (!pickHereAllowed(env)) return 'elsewhere'
  const before = current()
  const path = pickedPath(await api.pickDirectory())
  return path !== null && current() === before ? path : null
}
