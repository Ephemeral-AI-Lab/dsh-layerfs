/**
 * The Workspaces a refusal names as holding unsaved changes (LayerFS's next field `unsaved`: a
 * gone daemon's overlay that only `workspace unmount <ws> --discard` frees, which drops them).
 * The Store, project, machine and home refusals carry it beside `next.workspaces`.
 */
export function unsavedOf(detail: unknown): string[] {
  const next = detail && typeof detail === 'object' ? (detail as { next?: unknown }).next : null
  const unsaved = next && typeof next === 'object' ? (next as { unsaved?: unknown }).unsaved : null
  return Array.isArray(unsaved) ? unsaved.filter((w): w is string => typeof w === 'string' && w !== '') : []
}
