import { useEffect, useRef, type UIEvent } from 'react'

export function useScrollFeedback() {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  return (event: UIEvent<HTMLElement>) => {
    const el = event.currentTarget
    el.dataset.scrolling = ''
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { delete el.dataset.scrolling }, 700)
  }
}
