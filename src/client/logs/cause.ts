/**
 * Why a refused call failed, when LayerFS's call log does not say. A line
 * records only its outcome code (`Failed`, …); the page knows more from the
 * Storage view (`GET /api/storage`): the call's project names its Store, and a
 * Store that is not ready now (broken · unreachable, blocked, stopped) is the
 * likely cause. Nothing is claimed from a ready or unknown Store: the page then
 * says plainly that LayerFS did not record why. Pure: no React.
 */
import type { LabeledLine } from '../../shared/logs.ts'
import { brokenWords, storeTip, tipLine } from '../storage/model.ts'
import { locales as storageLocales, type StorageT } from '../storage/locale.ts'
import type { StoreRow } from '../storage/types.ts'
import { timeLocale } from '../ui/locale-sync.ts'

/** A `<store>/<project>` word (a path starts with `/`, a flag with `-`). */
const PROJECT_WORD = /^[A-Za-z0-9][^/\s:<>]*\/[^/\s<>]+$/

/**
 * The project a call names: `--project <store/project>` (or `--project=`), else
 * its first `<store>/<project>` word after the family and call. Words after
 * `--` (an exec's own command) never count.
 */
export function callProject(argv: readonly string[]): string | undefined {
  for (let i = 2; i < argv.length; i++) {
    const word = argv[i]!
    if (word === '--') break
    if (word === '--project' && PROJECT_WORD.test(argv[i + 1] ?? '')) return argv[i + 1]
    if (word.startsWith('--project=') && PROJECT_WORD.test(word.slice(10))) return word.slice(10)
  }
  for (let i = 2; i < argv.length; i++) {
    const word = argv[i]!
    if (word === '--') break
    if (word.startsWith('-')) continue
    if (PROJECT_WORD.test(word)) return word
  }
  return undefined
}

/** The Store a call names: its project's, `--store <name>`, or a `store` call's own name. */
export function callStore(argv: readonly string[], known: (name: string) => boolean): string | undefined {
  const project = callProject(argv)
  if (project) return project.slice(0, project.indexOf('/'))
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--') break
    if (argv[i] === '--store' && argv[i + 1] && known(argv[i + 1]!)) return argv[i + 1]
  }
  const named = argv[2]
  return argv[0] === 'store' && named && !named.startsWith('-') && known(named) ? named : undefined
}

/** What the page can say about a refused call. */
export interface FailureCause {
  /** The project the call names, when it names one. */
  project?: string | undefined
  /** The Store the call names, when the Storage view knows it. */
  store?: string | undefined
  /**
   * Set only when that Store is not ready now: its state in words
   * (`Broken · unreachable`), the first clause of why (LayerFS's own sentence or
   * this computer's last check), and its fix line when LayerFS gave one.
   */
  claim?: { state: string, why?: string | undefined, fix?: string | undefined } | undefined
}

/** States that would refuse a call to the Store (a busy Store waits; unknown says nothing). */
const REFUSING = new Set(['broken', 'blocked', 'stopped'])

/**
 * The likely cause of a refused call from the Stores' state now, or undefined
 * for a call that went through.
 * @param line - the call.
 * @param stores - the Storage view's Stores (undefined while not read).
 * @param st - Storage's words (`storageT()`).
 */
export function failureCause(line: Pick<LabeledLine, 'argv' | 'outcome'>, stores: readonly StoreRow[] | undefined, st: StorageT): FailureCause | undefined {
  if (line.outcome === 'ok') return undefined
  const byName = new Map((stores ?? []).map((s) => [s.name, s]))
  const project = callProject(line.argv)
  const name = callStore(line.argv, (n) => byName.has(n))
  const row = name ? byName.get(name) : undefined
  if (!row) return { project, store: undefined }
  if (!REFUSING.has(row.state)) return { project, store: row.name }
  const tip = storeTip(row, st)
  // `storeTip` falls back to the fix line; that is shown as the fix, not as the why.
  const why = tip && tip !== row.fix ? tipLine(tip) : undefined
  return { project, store: row.name, claim: { state: brokenWords(row, st), why, fix: row.fix || undefined } }
}

const fill = (text: string, params?: Record<string, string | number>) =>
  params ? text.replace(/\{(\w+)\}/g, (all, k: string) => (k in params ? String(params[k]) : all)) : text

/** Storage's words in the active locale, for `brokenWords` and `storeTip` (the Logs page has only its own `t`). */
export function storageT(): StorageT {
  const dict = timeLocale()?.startsWith('zh') ? storageLocales.zh : storageLocales.en
  return (key, params) => fill(dict[key] ?? storageLocales.en[key] ?? key, params)
}

/** How long identical failures are counted together. */
export const REPEAT_WINDOW_MS = 10 * 60_000

/** One failure's identity: the same command, outcome and caller. */
export const failureKey = (line: Pick<LabeledLine, 'argv' | 'outcome' | 'caller'>): string =>
  `${line.outcome}\u0000${line.caller ?? ''}\u0000${line.argv.join('\u0000')}`

/** Refused calls per `failureKey` among `lines` in the `REPEAT_WINDOW_MS` before `now`. */
export function recentFailures(lines: readonly Pick<LabeledLine, 'argv' | 'outcome' | 'caller' | 'at'>[], now: number): Map<string, number> {
  const counts = new Map<string, number>()
  for (const line of lines) {
    if (line.outcome === 'ok' || now - line.at > REPEAT_WINDOW_MS) continue
    const key = failureKey(line)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}
