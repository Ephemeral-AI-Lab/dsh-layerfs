/**
 * The session line's branch chip in words: the host says which branch kind the
 * binding is (`branchKind`, plus `restore`; `branchFields` in
 * src/shared/session-branch.ts).
 */
import { compactSessionId, type BranchKind } from '../../shared/session-branch.ts'
import type { Translate } from './locale.ts'

/** What the chip reads off `session.state`'s binding. */
export interface BranchChipBinding {
  readonly branch?: string
  readonly branchKind: BranchKind
  readonly restore?: number
}

/** The chip's words for `binding`, or `''` when the session has no branch. */
export function branchLabel(binding: BranchChipBinding | null | undefined, t: Translate): string {
  const branch = binding?.branch
  if (!binding || !branch) return ''
  if (binding.branchKind === 'own') return t('liveBranchOwn')
  if (binding.branchKind === 'restore') return t('liveBranchRestore', { n: binding.restore ?? 0 })
  if (binding.branchKind === 'resume') return t('liveBranchResume')
  return t('liveBranch', { branch })
}

/** A session code Branch, `dsh.<compact session id>[.r<restore>]` (host `branchOf`); not the plugin's own `dsh.project.` / `dsh.session.`. */
const SESSION_BRANCH = /^dsh\.([a-z0-9]{7,})(?:\.r(\d+))?$/

/**
 * A session Branch (`dsh.<hex>`) by its chat's title, from the sessions this
 * page knows (`ids`, `title`); a restore's Branch adds `· r<N>`. Undefined for
 * any other Branch, or a session this page has no title for: show the raw name.
 */
export function sessionBranchName(branch: string | null | undefined, ids: Iterable<string>, title: (id: string) => string | undefined): string | undefined {
  const m = branch ? SESSION_BRANCH.exec(branch) : null
  if (!m || m[1] === 'project' || m[1] === 'session') return undefined
  for (const id of ids) {
    if (compactSessionId(id) !== m[1]) continue
    const name = title(id)
    return name ? (m[2] ? `${name} · r${m[2]}` : name) : undefined
  }
  return undefined
}
