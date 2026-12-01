/**
 * Storage row → page, and Back (docs/specs/continuous-transitions.md, item 1).
 *
 * A row that opens a page marks its name `data-flip-open="<tab>"` and its icon
 * tile `data-flip-icon="<tab>"`. When a page change starts, `leavePage` hands
 * off (ui/flip.ts) the boxes the next page grows from: the opening row's name
 * and icon under the target tab, and the current crumb, title and icon under
 * the page being left. After the new page lays out, `arrivePage` flies them:
 * row name → current crumb (and the PageHead title where it shows), row icon →
 * the head icon; on Back the row for the page left lands from the crumb. The
 * rest of the page fades in after half the move; with nothing to carry it is
 * a short fade. Pages are not held: the move runs over what is mounted now.
 *
 * The crumb strip clips (its last item hides overflow), and so does a page's
 * scroller, so the moving piece is a ghost: a copy of the element at its end
 * place in a fixed layer clipped to the Storage page (never over DSH's sidebar
 * or composer), animated by transform from the start box, while the real one
 * is only made transparent until the ghost lands on it. Transforms and opacity
 * only. Any new navigation or Esc finishes the flight where it is.
 */
import { EASE_OPEN, FADE_MS, dropHandOffs, fade, fromKeyboard, handOff, lastActivated, motionMs, reducedMotion, takeHandOff, type Box, SWAP_FROM } from '../ui/flip.ts'

const KEY = 'pg:'

/** A text box: where its glyphs are, and its font size on screen. */
interface TextBox extends Box { font: number }

interface Flight { ghost: HTMLElement, real: HTMLElement, anims: Animation[] }

const flights: Flight[] = []
const fades: Animation[] = []
let layer: HTMLElement | null = null

const esc = (v: string): string => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : v.replace(/["\\]/g, '\\$&'))
const shown = (el: Element): boolean => el.getClientRects().length > 0

/** How much `el` is scaled on screen now (a ghost mid-flight), 1 at rest. */
function scaleOf(el: HTMLElement): number {
  const h = el.offsetHeight
  return h > 0 ? el.getBoundingClientRect().height / h : 1
}

function textBoxOf(el: HTMLElement): TextBox | null {
  const flying = flights.find((f) => f.real === el)
  const at = flying ? flying.ghost : el
  const range = document.createRange()
  range.selectNodeContents(at)
  const r = range.getBoundingClientRect()
  const box = r.width && r.height ? r : at.getBoundingClientRect()
  if (!box.width || !box.height) return null
  return { x: box.left, y: box.top, w: box.width, h: box.height, font: (parseFloat(getComputedStyle(at).fontSize) || 13) * scaleOf(at) }
}

function boxOf(el: HTMLElement): Box | null {
  const flying = flights.find((f) => f.real === el)
  const at = flying ? flying.ghost : el
  const r = at.getBoundingClientRect()
  if (!r.width || !r.height) return null
  return { x: r.left, y: r.top, w: r.width, h: r.height, radius: (parseFloat(getComputedStyle(at).borderTopLeftRadius) || 0) * scaleOf(at) }
}

/** Inside the page's visible area (a row scrolled out of sight is no source or target). */
function inView(el: HTMLElement, page: HTMLElement): boolean {
  if (!shown(el)) return false
  const r = el.getBoundingClientRect()
  const p = page.getBoundingClientRect()
  return r.width > 0 && r.bottom > p.top && r.top < p.bottom && r.right > p.left && r.left < p.right
}

/** The current crumb that shows: the strip's last crumb, or below 640px the address capsule's current step. */
function currentCrumb(nav: HTMLElement | null): HTMLElement | null {
  if (!nav) return null
  for (const el of nav.querySelectorAll<HTMLElement>('[data-flip-part="crumb"]')) if (shown(el)) return el
  return null
}

function headPart(page: HTMLElement, part: 'title' | 'icon'): HTMLElement | null {
  const el = page.querySelector<HTMLElement>(`[data-flip-part="${part}"]`)
  return el && inView(el, page) ? el : null
}

function rowsFor(page: HTMLElement, id: string): HTMLElement[] {
  return [...page.querySelectorAll<HTMLElement>(`[data-flip-open="${esc(id)}"]`)].filter((el) => inView(el, page))
}

function iconFor(name: HTMLElement, id: string): HTMLElement | null {
  const row = name.closest('[role="row"], li, [role="group"], [data-flip-row]')
  const icon = row?.querySelector<HTMLElement>(`[data-flip-icon="${esc(id)}"]`)
  return icon && shown(icon) ? icon : null
}

/** Finish every flight and fade now: the real elements show where they are. */
export function settlePage(): void {
  for (const f of flights.splice(0)) { for (const a of f.anims) a.cancel(); f.ghost.remove() }
  for (const a of fades.splice(0)) a.cancel()
}

/** Which match of the opening row was used, so Back lands on the same one. */
const origins = new Map<string, { page: string, nth: number }>()

/**
 * A page change is about to happen (`to` when known: an open; null: Back or
 * Forward). Measure now, before the state changes; nothing here waits.
 */
export function leavePage(from: string, to: string | null, page: HTMLElement | null, nav: HTMLElement | null): void {
  if (typeof document === 'undefined') return
  // measure first (a flight in progress is measured where it is on screen), then settle
  const crumb = currentCrumb(nav)
  const crumbBox = crumb ? textBoxOf(crumb) : null
  const title = page ? headPart(page, 'title') : null
  const titleBox = title ? textBoxOf(title) : null
  const icon = page ? headPart(page, 'icon') : null
  const iconBox = icon ? boxOf(icon) : null
  const rows: { id: string, name: TextBox, icon: Box | null, nth: number }[] = []
  if (page) {
    const pick = (id: string): void => {
      const all = rowsFor(page, id)
      if (!all.length) return
      // the row the user pressed (or is on), else the first one in sight
      const act = lastActivated() ?? document.activeElement
      let name = all[0]!
      if (act && page.contains(act)) {
        for (let at: Element | null = act; at && at !== page; at = at.parentElement) {
          const near = all.find((el) => at!.contains(el))
          if (near) { name = near; break }
        }
      }
      const box = textBoxOf(name)
      const tile = iconFor(name, id)
      if (box) rows.push({ id, name: box, icon: tile ? boxOf(tile) : null, nth: all.indexOf(name) })
    }
    if (to) pick(to)
    else {
      // Back or Forward: the target is not known here; keep every row in sight (only on a user action)
      const ids = new Set([...page.querySelectorAll<HTMLElement>('[data-flip-open]')].map((el) => el.dataset.flipOpen!))
      for (const id of ids) pick(id)
    }
  }
  settlePage()
  dropHandOffs(KEY)
  if (crumbBox) handOff(`${KEY}${from}#crumb`, crumbBox, crumbBox.font)
  if (titleBox) handOff(`${KEY}${from}#title`, titleBox, titleBox.font)
  if (iconBox) handOff(`${KEY}${from}#icon`, iconBox)
  for (const r of rows) {
    handOff(`${KEY}${r.id}#name`, r.name, r.name.font)
    if (r.icon) handOff(`${KEY}${r.id}#rowicon`, r.icon)
    origins.set(r.id, { page: from, nth: r.nth })
  }
  handOff(`${KEY}left`, { x: 0, y: 0, w: 0, h: 0 }, from)
}

function ensureLayer(shell: HTMLElement): HTMLElement {
  if (!layer || !layer.isConnected || layer.parentElement !== shell) {
    layer?.remove()
    layer = document.createElement('div')
    layer.setAttribute('aria-hidden', 'true')
    layer.dataset.flipLayer = ''
    shell.appendChild(layer)
  }
  const s = shell.getBoundingClientRect()
  Object.assign(layer.style, {
    position: 'fixed', left: `${s.left}px`, top: `${s.top}px`, width: `${s.width}px`, height: `${s.height}px`,
    overflow: 'hidden', pointerEvents: 'none', zIndex: '3', contain: 'layout paint',
  })
  // a transformed ancestor makes `fixed` relative to it: correct by what was measured
  const l = layer.getBoundingClientRect()
  if (Math.abs(l.left - s.left) > 0.5 || Math.abs(l.top - s.top) > 0.5) {
    layer.style.left = `${2 * s.left - l.left}px`
    layer.style.top = `${2 * s.top - l.top}px`
  }
  return layer
}

const SKIP = /^(transition|animation|transform|translate|rotate|scale|position|inset|top|right|bottom|left|margin|will-change|view-transition|cursor|pointer-events|width|height|min-|max-|flex|grid-area|grid-row|grid-column|order|align-self|justify-self|place-self|contain|visibility|opacity|z-index)/

/** A copy of `el` at its place, in the layer, looking as it does at rest. */
function ghostOf(el: HTMLElement, into: HTMLElement): HTMLElement {
  const g = el.cloneNode(true) as HTMLElement
  g.removeAttribute('id')
  g.removeAttribute('data-flip-part')
  g.removeAttribute('data-flip-open')
  g.removeAttribute('data-flip-icon')
  g.removeAttribute('aria-current')
  for (const n of g.querySelectorAll('[id]')) n.removeAttribute('id')
  const cs = getComputedStyle(el)
  for (let i = 0; i < cs.length; i++) {
    const p = cs[i]!
    if (!SKIP.test(p)) g.style.setProperty(p, cs.getPropertyValue(p))
  }
  const r = el.getBoundingClientRect()
  const l = into.getBoundingClientRect()
  Object.assign(g.style, {
    position: 'absolute', left: `${r.left - l.left}px`, top: `${r.top - l.top}px`, width: `${r.width}px`, height: `${r.height}px`,
    margin: '0', boxSizing: 'border-box', minWidth: '0', maxWidth: 'none', minHeight: '0', maxHeight: 'none', transformOrigin: '0 0',
  })
  if (cs.display === 'inline') g.style.display = 'inline-block'
  into.appendChild(g)
  return g
}

interface FlyOptions { duration: number, scale: 'text' | 'box', radius?: boolean }

/** Fly a ghost of `real` from `from` onto `real`'s place; `real` stays transparent until it lands. */
function fly(real: HTMLElement, from: Box | TextBox, into: HTMLElement, o: FlyOptions): void {
  const r = real.getBoundingClientRect()
  if (!r.width || !r.height || !from.w || !from.h) return
  let first: Keyframe
  if (o.scale === 'text') {
    const to = textBoxOf(real)
    if (!to) return
    const k = ('font' in from ? from.font : from.h) / to.font
    // the glyphs' left edge and vertical middle meet
    const dx = from.x - r.left - k * (to.x - r.left)
    const dy = from.y + from.h / 2 - r.top - k * (to.y + to.h / 2 - r.top)
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(k - 1) < 0.005) return
    first = { transform: `translate(${dx}px, ${dy}px) scale(${k})` }
  } else {
    const sx = from.w / r.width
    const sy = from.h / r.height
    first = { transform: `translate(${from.x - r.left}px, ${from.y - r.top}px) scale(${sx}, ${sy})` }
    if (o.radius) {
      const r0 = from.radius ?? 0
      const r1 = parseFloat(getComputedStyle(real).borderTopLeftRadius) || 0
      first.borderRadius = `${r0 / sx}px / ${r0 / sy}px`
      const ghost = ghostOf(real, into)
      launch(real, ghost, [first, { transform: 'none', borderRadius: `${r1}px` }], o.duration)
      return
    }
  }
  launch(real, ghostOf(real, into), [first, { transform: 'none' }], o.duration)
}

function launch(real: HTMLElement, ghost: HTMLElement, frames: Keyframe[], duration: number): void {
  const move = ghost.animate(frames, { duration, easing: EASE_OPEN, fill: 'both' })
  const hide = real.animate([{ opacity: 0 }, { opacity: 0 }], { duration })
  const f: Flight = { ghost, real, anims: [move, hide] }
  flights.push(f)
  let done = false
  const land = () => {
    if (done) return
    done = true
    const i = flights.indexOf(f)
    if (i >= 0) flights.splice(i, 1)
    move.cancel()
    hide.cancel()
    ghost.remove()
  }
  // the real one shows and the ghost goes in the same frame
  hide.addEventListener('finish', land)
  move.addEventListener('finish', land)
  hide.addEventListener('cancel', land)
  // The real one can still settle after this commit (the crumb strip folds, the address capsule steps): the ghost
  // follows its end place. A progressive page can replace it (a first card, then the full table): the ghost fades out.
  const at = real.getBoundingClientRect()
  const left = parseFloat(ghost.style.left)
  const top = parseFloat(ghost.style.top)
  const watch = () => {
    if (done) return
    if (!real.isConnected) { ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: 'forwards' }).addEventListener('finish', land); return }
    const now = real.getBoundingClientRect()
    if (now.width > 0 && (Math.abs(now.left - at.left) > 0.5 || Math.abs(now.top - at.top) > 0.5 || Math.abs(now.width - at.width) > 0.5)) {
      Object.assign(ghost.style, { left: `${left + now.left - at.left}px`, top: `${top + now.top - at.top}px`, width: `${now.width}px` })
    }
    requestAnimationFrame(watch)
  }
  queueMicrotask(watch)
}

function fadeBody(body: HTMLElement, delay: number, duration: number): void {
  // the page body never blanks: it settles from SWAP_FROM while the head lands
  const a = fade(body, 'in', { from: SWAP_FROM, delay, duration })
  if (a) fades.push(a)
}

/**
 * The new page `active` has laid out (call from useLayoutEffect). Flies what
 * `leavePage` handed off; whatever has no counterpart on this page is skipped.
 */
export function arrivePage(active: string, shell: HTMLElement | null, nav: HTMLElement | null, body: HTMLElement | null): void {
  const left = takeHandOff(`${KEY}left`)?.data as string | undefined
  if (!shell || !body || left === undefined) { dropHandOffs(KEY); return }
  settlePage()
  const name = takeHandOff(`${KEY}${active}#name`)
  const rowIcon = takeHandOff(`${KEY}${active}#rowicon`)
  const crumbFrom = takeHandOff(`${KEY}${left}#crumb`)
  const iconFrom = takeHandOff(`${KEY}${left}#icon`)
  takeHandOff(`${KEY}${left}#title`)
  const origin = origins.get(left)
  dropHandOffs(KEY)
  const still = reducedMotion()
  const duration = motionMs('page', fromKeyboard())
  const text = (b: { box: Box, data?: unknown }): TextBox => ({ ...b.box, font: typeof b.data === 'number' ? b.data : b.box.h })
  let moved = false
  if (!still && name) {
    // row → page: the name grows into the current crumb (and the title where it shows), the icon into the head icon
    const into = ensureLayer(shell)
    const crumb = currentCrumb(nav)
    if (crumb) { fly(crumb, text(name), into, { duration, scale: 'text' }); moved = true }
    const title = headPart(body, 'title')
    if (title) { fly(title, text(name), into, { duration, scale: 'text' }); moved = true }
    const icon = headPart(body, 'icon')
    if (icon && rowIcon) { fly(icon, rowIcon.box, into, { duration, scale: 'box', radius: true }); moved = true }
  } else if (!still && crumbFrom) {
    // Back (or up): the row for the page left lands from its crumb, its icon from the head icon
    const all = rowsFor(body, left)
    const row = (origin?.page === active ? all[origin.nth] : undefined) ?? all[0]
    if (row) {
      const into = ensureLayer(shell)
      fly(row, text(crumbFrom), into, { duration, scale: 'text' })
      const icon = iconFor(row, left)
      if (icon && iconFrom) fly(icon, iconFrom.box, into, { duration, scale: 'box', radius: true })
      moved = true
    }
  }
  if (moved) fadeBody(body, 0, duration * 0.5)
  else fadeBody(body, 0, FADE_MS)
}

/** Esc finishes a flight where it is (the page under it is already the new one). */
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (flights.length || fades.length)) settlePage() }, true)
}
