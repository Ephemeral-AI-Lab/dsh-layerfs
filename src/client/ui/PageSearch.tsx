import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export const PageSearchTarget = createContext<HTMLDivElement | null>(null)

/** A list keeps its own query and keyboard handlers in either layout. */
export function PageSearch({ children }: { children: ReactNode }): ReactNode {
  const target = useContext(PageSearchTarget)
  return target ? createPortal(children, target) : children
}
