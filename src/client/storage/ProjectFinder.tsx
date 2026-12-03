import { PageSearch } from '../ui/PageSearch.tsx'
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { IconSearchOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { StorageT } from './locale.ts'
import css from './HomeCards.module.css'

const QUERY_KEY = 'dsh-layerfs:projects-query'

function recall(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function keep(key: string, value: string): void {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key) } catch { /* private window or blocked storage */ }
}

export interface ProjectFinder {
  query: string
  setQuery: (q: string) => void
  flip: MutableRefObject<(() => void) | null>
}

/** Sets the Projects tab's search to a Store's name, so it opens filtered by it (the PostgreSQL Store page's link). */
export function filterProjectsBy(store: string): void { keep(QUERY_KEY, store) }

export function useProjectFinder(): ProjectFinder {
  const [query, setQueryState] = useState(() => recall(QUERY_KEY) ?? '')
  const flip = useRef<(() => void) | null>(null)
  return { query, flip, setQuery: (q) => { flip.current?.(); setQueryState(q); keep(QUERY_KEY, q) } }
}

/** The bar above the project cards. */
export function ProjectFinderBar({ finder, t }: { finder: ProjectFinder, t: StorageT }): ReactNode {
  const input = useRef<HTMLInputElement>(null)
  // "/" focuses the search, unless typing somewhere already
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      // only while the bar is on screen (another panel may hide the page, which stays mounted)
      if (!input.current || input.current.offsetParent === null) return
      e.preventDefault()
      input.current.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
      <PageSearch>
        <Input ref={input} className={css.finderSearch} icon={<IconSearchOutlineRegular size={14} />} type="search" value={finder.query}
          placeholder={t('ovSearchProjects')} aria-label={t('ovSearchProjects')} autoComplete="off" spellCheck={false}
          onChange={(e) => finder.setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && finder.query) { e.preventDefault(); e.stopPropagation(); finder.setQuery('') } }} />
      </PageSearch>
  )
}
