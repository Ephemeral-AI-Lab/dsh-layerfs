/** Jump to's order (Nav.tsx JumpDialog). */
/**
 * Jump to's hits for query `q`: the rows whose name or place holds every
 * word; a row named exactly the query first (typing a Store's or machine's
 * name opens it, not the first project in it: tutorial issue 29), then by
 * group in their order, a name starting with the query before the rest.
 */
export function rankJump<T extends { label: string, where: string, group: string }>(entries: readonly T[], q: string): T[] {
  const query = q.trim().toLowerCase()
  const words = query.split(/\s+/).filter(Boolean)
  const scored = entries
    .filter((x) => { const hay = `${x.label} ${x.where}`.toLowerCase(); return words.every((w) => hay.includes(w)) })
    .map((x, i) => ({ x, i, exact: query && x.label.toLowerCase() === query ? 0 : 1, lead: words.length > 0 && x.label.toLowerCase().startsWith(words[0]!) ? 0 : 1 }))
  const groups = [...new Set(entries.map((x) => x.group))]
  return scored
    .sort((a, b) => a.exact - b.exact || groups.indexOf(a.x.group) - groups.indexOf(b.x.group) || a.lead - b.lead || a.i - b.i)
    .map((s) => s.x)
}
