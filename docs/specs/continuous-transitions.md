# Continuous transitions

Where the dsh-layerfs interface jumps from one state to the next, and how each
important jump becomes continuous: the element the user touched carries into
what comes next instead of disappearing and being replaced. Only how one state
becomes the next changes; what every action does, what each page shows and
where things end up stay as they are. Only surfaces this plugin renders are in
scope (DSH owns its sidebar shell, panel switching, conversation tab strip,
session list and the internals of Modal, Menu, SegmentedControl, Tooltip and
Toast).

## Findings

### Pages and navigation

- **Storage page cut.** `StorageIde.pageOf(id)` renders one
  `<div key={active} className={css.tabBody}>` (`storage/StoragePage.tsx:596`);
  a tab change unmounts the old page and mounts the new one in the same frame.
  `.tabBody` is `position:absolute; inset:0` inside `.panels`. The new page
  mounts scrolled to the top (`Page` `.page` is the scroll container; the Nav
  `.bar` is a `flex:none` header above it, not sticky).
- **Titles and icons.** Store, machine, Sandbox and bucket pages use
  `PageHead` (`ui/index.tsx`) with a 48px `.headIcon` tile and a visible `<h1>`.
  Detail panes (`PaneBar`) and the project page keep their `<h1>` sr-only: the
  Nav's current crumb names the page. So "the row's name grows into the title"
  means row name → current crumb (and → the `PageHead` title where it shows),
  row icon → `.headIcon`. No compact-title-on-scroll exists today.
- **Openers.** `ProjectTable.tsx:346-375,439`, `StoreRows.tsx:209`,
  `MachineStores.tsx:285-331`, `BucketCards.tsx:154,212`, `StoreLinks.tsx:100`,
  `HomeOverview.tsx:186-254,469`, all through `onOpen(tab)` →
  `openStorage`/history.
- **Back/Forward.** `useNavHistory` (`Nav.tsx:45-58`) holds
  `{ stack: TabId[], at }` (`tabs.ts:18-24`, cap 50), kept across remounts in a
  WeakMap. Crumbs from `crumbsOf` (`StoragePage.tsx:403-438`), rendered keyed in
  `Nav.tsx:246-262`; the last crumb is `aria-current`. Below 640px
  `AddressField` (`Nav.tsx:440-519`) replaces the crumb strip.
- **Jump to (⌘K).** The Nav field is a button (`Nav.tsx:269-277`); the palette
  is DSH `Modal` headless (`Nav.tsx:590`) with our combobox and listbox
  (`JUMP_MAX = 60`), re-ranked per keystroke with no motion.
- **Running transfers.** `Jobs` chip (`Nav.tsx:332-359`): one job opens its
  Store page, several open a DSH `Menu`.

### Peek, dialogs, menus, tabs

- **Peek.** Portals into `Page`'s `.dock` (`ui/index.tsx:57-81`,
  `ui/Peek.tsx:113`) and slides in 24px from the right edge
  (`transform 180ms cubic-bezier(0.16,1,0.3,1)` + `opacity 140ms`,
  `ui/ui.module.css:29-58`), unrelated to the row that opened it. Opening rows
  carry stable keys (`data-machine`, `data-sandbox-row`, Store/project/bucket
  names). ↑/↓ inside the Peek moves the selection (`Board.move`,
  `SandboxList.movePeek`). Esc and × close; focus returns to the source row in
  SandboxList. The phone sheet starts at 767px (not 834px) and has no
  drag-down gesture. Opening a Peek hides three SandboxList columns instantly
  (`SandboxList.tsx:840-950`).
- **Dialogs and menus are DSH.** ConfirmDialog, AddMachineDialog, SpaceDialog,
  ProjectDialog, SetupDialog, ExportDialog, CallDetail, the commit diff and the
  Jump palette use DSH `Modal`; "…", Add, crumb switchers, ImageMenu,
  BranchPicker and the hero project control use DSH `Menu`. Neither exposes an
  anchor rect, origin or open/close lifecycle.
- **Tabs.** `ui/TabBar.tsx` marks the active tab with its own `::after`
  underline (`TabBar.module.css:66-79`); no shared indicator. Panels remount
  per tab. Arrow keys, Home and End move focus.
- **Sidebar switch.** A single toggle `Button` (`projects/WorkspacesView.tsx:40-47`);
  the view change is DSH's slot-row swap. Not a segmented control.
- **Machine stats.** Meters and text only; `sparkPoints` is computed but not
  drawn, so there is no sparkline → chart to morph.
- **Doctor count pill** navigates to the Health page (a page change, item 1's
  mechanism).

### Conversation views

- **History.** Commit click sets `view.selected`
  (`files/ProjectHistory.tsx:469`); the inspector `<aside className={css.detail}>`
  (`:508-563`, a floating card over the graph) mounts and unmounts instantly.
  `History.module.css` has no transitions. Lanes load progressively with sticky
  lane assignment and the graph's own rAF grow-in (`HistoryGraph.tsx:261-295`).
- **Files.** `FileViewer` is keyed per file (`ProjectFiles.tsx:239`) and
  remounts. FileTree folders open and close instantly (`FileTree.tsx:393`);
  only the chevron rotates. The tree is not windowed; `WindowedText` is.
- **Trajectory.** A timeline mark selects its row and `scrollIntoView` jumps
  (`TrajectoryView.tsx:539-563`); the inspector (`TrajectoryInspector.tsx:566`)
  header swaps; ≤820px it is an absolute drawer. Live steps splice rows up to
  10×/s (`live-step.ts`).
- **Logs.** Row → CallDetail (DSH `Modal`). Live `logs` events insert rows at
  the top; must never animate by themselves.
- **Workspace map** (`views/SandboxView.tsx`, `sandbox.module.css`: hub,
  ripples, call travel, branch-pill bridges) stays exactly as it is.

### What animates today

- Curves: `--ov-ease: cubic-bezier(0.16,1,0.3,1)` (HomeOverview), DSH
  `--ds-ease-in-out: cubic-bezier(.4,0,.2,1)`, `--ds-transition-duration` .2s
  (fast .1s, slow .3s). Radius scale `--dsw-radius-xs 4 / sm 8 / md 12 / lg 16 /
  xl 20 / panel 28px`.
- Helpers: `storage/motion.tsx` (`useCountUp`/`CountUp`, `useReducedMotion`,
  `prefersReducedMotion`), `--storage-delay` staggers, a reduced-motion block
  per CSS file. No `element.animate` or View Transitions anywhere.
- **Width/height animated on reflowing content:** progress fills
  (`Storage.module.css:215`, `Nav.module.css:347`, `Export.module.css:141`,
  `hero.module.css:150`, `machines.module.css:2737`), `HomeCards.module.css:35`,
  `StorageVisuals.module.css:146`, and the whole `ExportDialog`
  (`ExportDialog.module.css:8`, `width 200ms`). The Peek edge grip animates
  `height 120ms` on a pseudo-element only.

### Layouts and input

Desktop window (mouse; ⌘K; arrows in tab bars and Peek tables), the Peek's
dragged width (360px … page − 160), the Storage page inside a DSH panel beside
the chat, the 640px compact Nav (AddressField), the 767px phone Peek sheet,
and the `(pointer: coarse), (max-width: 834px)` touch scale (44px targets).
Window resizing, the Peek width drag and breakpoints are not transitions.

## Shared pieces

- `ui/motion.css`: `--lfs-ease-open: cubic-bezier(.32,.72,0,1)`,
  `--lfs-ease-move` (= `--ds-ease-in-out`), `--lfs-dur-page 380ms`,
  `--lfs-dur-panel 280ms`, `--lfs-dur-tab 280ms`, `--lfs-dur-move 220ms`,
  `--lfs-dur-fade 150ms`, `--lfs-stagger 25ms`; the touch layout raises them to
  560 / 420 / 420 / 300ms.
- `ui/flip.ts`: `morph(el, fromBox, opts)` (FLIP to identity, box or text
  scale, radius corrected for scale, optional lift), `fade(el, in|out)`,
  `boxOf`, `cancelMotion`, `handOff(key, el)` / `takeHandOff(key)` (boxes kept
  across a page change by stable key), `lastActivated()` (the element last
  pressed), `fromKeyboard()` / `motionMs(kind)` (keyboard runs at 70%),
  `useFlipList(ref)` with `arm()` (keyed list moves only after a user action,
  ≤ 1 per 500ms, never while hidden). Reduced motion: a 150ms cross-fade, no
  movement or scaling.
- `PageHead` marks its icon tile `data-flip-part="icon"` and its visible title
  `data-flip-part="title"`.

Rules for every change: transforms and opacity only; the moving element is
opaque and above its neighbours while it moves; it never paints over DSH's
sidebar or composer; a new action takes over from wherever the animation is;
reads for the new state start at once (an animation never holds, drops or
delays a read); live events never start a layout animation; at rest every page
looks exactly as before; new words go in both locale dictionaries.

## Proposed changes

### 1. Storage row → page, and Back (pattern a; both layouts)

- Now: hard cut to a new page that starts at the top.
- Change: when a row opens a page, hand off its name and icon boxes under the
  tab string. When the new page lays out, the current crumb (and the
  `PageHead` title, where visible) morphs from the row name with a text scale,
  and `.headIcon` from the row icon with box scale and radius; the rest of the
  page fades in after ~50%. 380ms / 560ms on `--lfs-ease-open`. Back/Forward
  reverse it when the target row is on the restored page; otherwise a 150ms
  fade. Below 640px the target is the AddressField capsule.
- Value: high. Cost: medium. Box capture at the `onOpen`/history step; a page
  with nothing cached has no target yet, so the crumb still morphs and the icon
  is skipped. Reads are never delayed; `key={active}` stays.

### 2. One sliding TabBar indicator (g; both)

- Now: the underline jumps from tab to tab.
- Change: one absolutely positioned indicator in `TabBar` moves by transform;
  leading edge leaves first, trailing edge follows (≤15% stretch at the
  longest). 280ms / 420ms, 70% when the arrow keys drive it. The new panel
  fades and shifts 8px in from the side of the chosen tab.
- Value: high. Cost: low; one component, no DSH surface.

### 3. Peek grows from its row; × and Esc shrink it back (b; both)

- Now: a 24px slide from the right edge.
- Change: the Peek panel opens out of the opening row's band: at its own
  place and size it is revealed (clip-path) from the row's top and bottom
  edges to its full height, opaque with its elevation shadow from the first
  frame, and its body fades in as it opens. 280ms / 420ms. It is never scaled
  (a wide, short row stretched into a tall panel squashed its border, corners
  and type). Close folds it back into the row's band when the row is still on
  screen, else slides out. ↑/↓ in the
  Peek does not regrow it: the content cross-fades and the row highlight
  follows. The three SandboxList columns that hide when a Peek opens: the
  remaining columns slide into place instead of jumping.
- Value: high. Cost: medium; the source box crosses the portal (via
  `lastActivated()`), the user's dragged width is never animated. The phone
  sheet drag-down gesture does not exist and is not added here.

### 4. FileTree expand/collapse (h; both)

- Now: children appear instantly and the rows below jump.
- Change: opened children fade in at their place with a 20ms stagger; the rows
  below slide down (FLIP); collapsing slides them back up. 220ms on
  `--lfs-ease-move`. Only a user toggle plays it, never a `tick` reread.
- Value: medium-high. Cost: low; the tree is not windowed.

### 5. History Commit → inspector (a; both)

- Now: the floating inspector card pops in and out.
- Change: the card grows from the clicked Commit row to its top-right place;
  the Commit title keeps its line of type and only scales; details fade in
  after ~50%. 320ms open, 240ms close. A second Commit cross-fades the contents
  in the same frame. The diff and compare dialogs are DSH `Modal`s; only their
  content is ours.
- Value: medium. Cost: low-medium.

### 6. Trajectory mark → row → inspector (e; both)

- Now: selection jumps, `scrollIntoView` cuts, the inspector header swaps.
- Change: smooth scroll to the row (instant under reduced motion), the row's
  highlight lands with a short pulse, the inspector title morphs up from the
  row's step name; ≤820px the drawer grows from the row. 300ms.
- Value: medium. Cost: medium; measure only on a user selection, never on the
  live step splices. Run `test/e2e-sessions.mjs`.

### 7. List changes the user caused (h; desktop mostly)

- Now: rows reorder, appear and vanish instantly.
- Change: `useFlipList` on ProjectFinder sort and search results (ProjectTable,
  HomeOverview), SandboxList sort mode and creating/deleted rows, Board and
  Store rows after an add or delete: rows move to their new place, new ones
  fade in where they land. 220ms `--lfs-ease-move`, 25ms stagger.
- Value: medium. Cost: medium; arm only from user actions, so Board's live
  rank re-sort and Logs' top inserts never parade.

### 8. Jump to ⌘K results while typing (d; both)

- Now: the list re-renders per keystroke.
- Change: matching items slide to their new rank, newly matching ones fade in.
  180ms (keyboard-driven). The rows are ours; the Modal frame is DSH's.
- Value: low-medium. Cost: low.

### 9. Progress fills on transforms (correctness; both)

- Now: `width` animates on live progress fills and on the ExportDialog.
- Change: fills animate `transform: scaleX()` from the left edge
  (job, Nav jobs, export, hero, image, HomeCards, StorageVisuals share bars);
  the ExportDialog's history map is revealed by a FLIP of our dialog body
  instead of a width transition.
- Value: low for people, fixes reflow per frame. Cost: low.
