/**
 * Who made a Commit, in words. LayerFS records the author each call names
 * (`LAYERFS_CALLER`); dsh names its own (host/layerfs/caller.ts): an agent
 * session's calls `dsh_<sessionId>`, every other dsh call `dsh-admin`. A
 * session's author reads as its title when the page knows it (the
 * `AuthorNames` a page provides from DSH's session list), else a short id;
 * `dsh-admin` reads as DeepSeek Harness; any other author as it came. The
 * raw author stays in tooltips and `data-author`.
 */
import { createContext, useCallback, useContext, type ReactNode } from 'react'
import { parseDshCaller } from '../../shared/logs.ts'
import type { Translate } from './types.ts'

const ADMIN = 'dsh-admin'
const SESSION = 'dsh_'

/** A session's title (or a subagent's label) by its id, when the page knows it. */
export type SessionName = (sessionId: string) => string | undefined
const Names = createContext<SessionName>(() => undefined)

export function AuthorNames({ name, children }: { name: SessionName, children: ReactNode }): ReactNode {
  return <Names.Provider value={name}>{children}</Names.Provider>
}

/** `author` in words, for the views of `t`'s files dictionary. */
export function authorWords(author: string, t: Translate, name: SessionName = () => undefined): string {
  if (author === ADMIN) return t('files_authorDsh')
  const parsed = parseDshCaller(author)
  if (parsed) return name(parsed.sessionId) ?? t('files_authorSession', { id: parsed.sessionId.replace(/^session-/, '').slice(0, 8) })
  return author
}

/** The `authorWords` of the page's session names. */
export function useAuthorWords(t: Translate): (author: string) => string {
  const name = useContext(Names)
  return useCallback((author: string) => authorWords(author, t, name), [t, name])
}

/** The page's session-name resolver, for the Harness Commit attribution block. */
export function useAuthorSessionName(): SessionName {
  return useContext(Names)
}
