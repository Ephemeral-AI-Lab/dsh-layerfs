import { failureSuperseded } from './model.ts'
import type { StorageJob } from './types.ts'

// The notice order is independent of platform order, severity and polling order.
const priority: Record<string, number> = {
  setup: 0, job: 1, unavailable: 2, unreachable: 3, gone: 4, record: 5,
  needs: 6, down: 7, pg: 7, update: 7, stopped: 8,
}
export function compareNeeds(a: { key: string }, b: { key: string }): number {
  return priority[a.key.split(':')[0]] - priority[b.key.split(':')[0]] || a.key.localeCompare(b.key)
}

/** How long Home keeps the notice of a failed job whose Store does not exist (a failed restore) before it expires. */
export const GONE_STORE_NOTICE_MS = 24 * 60 * 60 * 1000

/** A failed restore whose Store is not in the view: no page to open, so its notice links nowhere and expires. */
export function storeGone(job: Pick<StorageJob, 'kind' | 'store'>, stores: readonly { name: string }[]): boolean {
  return job.kind === 'restore' && !stores.some((s) => s.name === job.store)
}

/**
 * The failed jobs Home shows: not dismissed, not superseded by a later success, and a failed
 * restore of a Store that does not exist only for {@link GONE_STORE_NOTICE_MS} after it ended
 * (`now` absent: no expiry).
 */
export function visibleFailures(jobs: readonly StorageJob[], stores: readonly { name: string }[], dismissed: ReadonlySet<string>, now?: number) {
  const successes = jobs.filter(j => !j.error && (!j.outcome || j.outcome === 'succeeded'))
  return jobs.filter((j): j is StorageJob & { ended: number } => j.ended != null && !dismissed.has(j.id)
    && (!!j.error || !!j.outcome && j.outcome !== 'succeeded') && !failureSuperseded(j, successes, stores)
    && !(now !== undefined && storeGone(j, stores) && now - j.ended > GONE_STORE_NOTICE_MS))
}
