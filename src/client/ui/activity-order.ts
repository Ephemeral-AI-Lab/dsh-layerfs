/** Missing or invalid timestamps sort after recorded activity. Ties use the resource key. */
export function newest(...times: (number | null | undefined)[]): number {
  return times.reduce<number>((last, time) => typeof time === 'number' && Number.isFinite(time) ? Math.max(last, time) : last, 0)
}

export function byActivity<T>(rows: readonly T[], lastOf: (row: T) => number, keyOf: (row: T) => string): T[] {
  return rows.map(row => ({ row, last: lastOf(row), key: keyOf(row) }))
    .sort((a, b) => b.last - a.last || a.key.localeCompare(b.key, undefined, { numeric: true }))
    .map(entry => entry.row)
}
