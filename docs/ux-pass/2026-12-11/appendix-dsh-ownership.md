# dsh-layerfs vs DSH: who owns fonts, colours, icons, menus, radii, primitives

Read-only audit, 2026-12-11. I changed nothing in either repository.
Path shorthands used below:
- `TH` = `~/Ephemeral-AI-Lab/deepseek-harness/node_modules/@deepseek-ai/dsh-client-ui-theme/lib/client.js`
- `FE` = `~/Ephemeral-AI-Lab/deepseek-harness/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/index-lh_YM6sT.css` (minified to one line; positions are byte offsets)
- `PR` = `~/Ephemeral-AI-Lab/dsh-layerfs/node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/` (the same 0.2.2-rc.1 package that DSH ships to the browser as a shared external; see `scripts/build.mjs:21-29`)
- `C` = `~/Ephemeral-AI-Lab/dsh-layerfs/src/client/`

## 1. Fonts

**Where DSH sets them**
- The global family is set at FE byte ~85756: `body{font-family:var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", …)}`. The same rule sets `color:var(--dsw-alias-label-primary,#0f1115)`. FE also has `button,input,select,textarea{font-family:inherit}`.
- No base font-size is set on html or body, so the browser's 16px applies. Every component sets its own px size.
- The token sheet is TH:1464 (`base_css_default`):
  - `:root{--dsh-font-family-text-default:-apple-system,…; --dsw-font-family:var(--dsh-font-family-text-default); --dsw-font-family-brand:"Montserrat",…; --dsh-font-family-code-default:"SF Mono","JetBrains Mono",…}`
  - Then `body{--dsw-font-family:var(--dsh-font-family-text, var(--dsh-font-family-text-default)), …}`.
- DSH already has a user setting for the family. Settings › General has text, code and terminal font-family rows (TH:1041 `FONT_FAMILY_FIELDS`, `normalizeFontFamily`, `FontFamilyRow`). The boot script writes `--dsh-font-family-text` onto `body.style` (`dsh-client-ui-theme/lib/index.js:143-150`).
- Font sizes are user-adjustable too (TH:1011 `FONT_SIZE_SPECS`): text 14 (10–22) → `--dsh-content-font-size`, code 11 → `--dsh-code-font-size`, terminal 13 → `--dsh-terminal-font-size`.
- The typography tokens are at TH:1482 (`gradient_shadow_text_css_default`), all declared on `body`:
  - `--dsw-font-{xl-24, l-20, m-18, base-16, base-strong-16, s-14, s-strong-14, xs-13, xs-strong-13, xxs-12, xxs-strong-12, xxxs-11, xxxs-strong-11}`
  - each with `-font-family`, `-font-size`, `-font-weight` (400 or 500; xl-24 is 600), `-line-height` and `-font-style` sub-tokens
  - plus `--dsw-font-markdown-*`.

**What the plugin does**
- The plugin never names a typeface. It uses `font-family: var(--dsw-font-s-14-font-family, inherit)` 113 times in 27 CSS files. The shell root is `C/storage/Storage.module.css:768-778` (`.shell`), which also sets `--ds-font-family-code` to the text family.
- `C/storage/Storage.module.css:5-8`: `.mono` uses the text family on purpose.
- A test pins all of this. `test/pb03-p1-polish.test.mjs:99-110` allows only `inherit` or `var(--dsw-font-s-14-font-family, inherit)`, and forbids `--ds-font-family-code` and `--dsw-font-mono`. Adopting Geist means changing this test.
- The plugin uses `tabular-nums` 118 times.

**(a) Geist in the plugin only**
- **Scoping catch.** `--dsw-font-s-14-font-family` is declared on `body` as `var(--dsw-font-family)`, so it resolves at body. Redefining `--dsw-font-family` on `.shell` would change nothing underneath it. The plugin root has to redefine `--dsw-font-s-14-font-family` itself, plus `--dsw-font-xs-13`, `--dsw-font-xxs-12` and `--dsw-font-xs-strong-13` (the shorthand tokens it uses 10 times). An alternative is `font-family: Geist, <DSH stack>` directly on each root.
- **Roots that need the class:**
  - the Center page `.shell`
  - every portalled surface. Modal (`createPortal` at PR/index.js:3937), Menu with `portal` (:2740) and Tooltip (:2219) all mount into `document.body`, outside `.shell`. Menus can take it through `listClassName` (already used: `C/ui/index.tsx:664,676` applies `tones.lfTone`). Modals take it through `className`. Tooltip has no className prop.
  - each slot root: `conversation.view` (`C/views/index.tsx:135`), `conversation.session.header.actions` (:211), `conversation.hero.options` (`C/hero/index.tsx:16`), `sidebar.session.row.trailing` (`C/session/index.tsx:60`), `sidebar.footer.action` and `sidebar.panellist` (`C/storage/index.tsx:107,123`), and `shell.overlay` (`C/projects/index.tsx:33`).
- **Loading the font.**
  - The plugin build is esbuild. CSS is compiled and injected as a `<style>` text node (`scripts/build.mjs:44-62`). The loaders are only `.module.css`, `.css` and `.svg`→text (:73).
  - Relative `url()` font files will not resolve, and `package.json` `files` ships only the lib JS. So the font has to be inlined: add `loader: {'.woff2': 'dataurl'}` and import `@fontsource-variable/geist` (OFL-1.1, 5.3.1). That package ships `@font-face` CSS with woff2 subsets.
  - The npm package `geist` (1.10.0, OFL-1.1) is aimed at next/font (peer `next>=13.2`). Only its raw `geist/fonts/*` files are usable here.
  - Expect tens of KB of base64 per weight-axis file in `client.js`. Keep only the latin and latin-ext subsets.
  - The alternative is a host HTTP route that serves the files.
- **Conflicts:**
  - Mixed type: DSH chrome (sidebar, Modal titles and close buttons, Menu rows, Tooltips, Toasts) stays -apple-system unless each portal gets the class.
  - Geist has no CJK glyphs. The zh locale must keep "PingFang SC" in the fallback chain.
  - Geist supports `tnum`, so tabular numerals work.
  - If the user sets their own font in DSH's font setting, the plugin would override it. That breaks DSH's font setting inside the plugin.
  - Monospace: DSH-rendered DiffBlock, TerminalBlock and ReadBlock read `--ds-font-family-code` and `--dsl-terminal-font`. The plugin already forces `--ds-font-family-code` to the text face in `.shell`. Geist Mono would need that policy and the test reversed.

**(b) Geist across DSH**
- No DSH code change is needed. Setting Settings › Text font family to `Geist` puts it in `--dsh-font-family-text`, but the font must also be loaded.
- DSH's own fonts are bundled by the web-frontend Vite build (Montserrat `@font-face` in FE). A plugin could inject one global `@font-face` (data-URL) and leave the family choice to the user setting.
- Making Geist the default means changing `--dsh-font-family-text-default` at TH:1464 in DSH.

## 2. Text colours

The tokens are at TH:1470 (`design_platform_css_default`), declared on `body` and on `body[data-ds-dark-theme]`:

| token | light | dark |
|---|---|---|
| `--dsw-alias-label-primary` | `neutral-bluish-1000` = #0f1115 → rgb(15,17,21) | `neutral-bluish-50` = #f9fafb |
| `--dsw-alias-label-secondary` | `neutral-bluish-700` = #61666b → rgb(97,102,107) | `neutral-bluish-300` = #cfd3d6 |
| `--dsw-alias-label-tertiary` | `neutral-bluish-600` = #81858c → rgb(129,133,140) | `neutral-bluish-400` = #adb2b8 |

Also defined: `label-caption` (400 / 600) and `label-dimmed`.

**Overriding them in the plugin works**, because consumers read the alias variable directly. For example `.shell { --dsw-alias-label-primary:#181818; --dsw-alias-label-secondary:#6a6a6a }`. The plugin already uses this pattern for its own tokens, with `:global(body)` and `:global(body[data-ds-dark-theme])` in `C/ui/tones.module.css:3,64`.

Caveats:
- **Dark theme.** The spec gives only light values. Without `:global(body[data-ds-dark-theme]) .shell {…}` the dark text would turn near-black on a dark background. Dark values must be specified.
- **Portals.** Modal, Menu and Tooltip need the override class, as with fonts. Tooltip cannot take one.
- Tokens resolved at `:root` keep DSH's colours, for example `--shiki-foreground` (TH:1485).

DSH-wide alternative: `ThemeDefinition.tokens` and `ThemeTokenOverrides`, which carry light and dark values (`dsh-client-ui-theme/lib/types/client/index.d.ts:24-69`, `register()` :200).

## 3. Icons

**What the plugin uses today**
- 332 DSH product icons from `@deepseek-ai/dsh-client-ui-primitives`, 38 distinct. The most used: Plus 50, Close 32, ChevronRight 28, Refresh 22, Check 22, Search 20, ChevronDown 19, FolderOpen 15, Trash 14, FolderClose 13, Copy 13, Settings 11, Branch 10.
- All of them are `*Regular` (stroke 1; `ICON_REGULAR_STROKE=1`, Medium is 1.3), drawn on a 16-unit viewBox at a default 16px (79 glyphs; 16 glyphs default to 14).
- They render as `<svg width=size><use href="#dsw-icon-…"></svg>` (PR/index.js:522-533).
- Every plugin use passes a size: 14px ×142, 12 ×76, 13 ×43, 16 ×42, 11 ×14, 10 ×7, 15 ×5, 18 ×2, 20 ×1.
- Local icon modules:
  - `C/machines/icons.tsx` (216 lines): 16-unit viewBox, stroke 1.2, size 16. It also holds the brand marks Apple, Docker, Tux, the Lima "L", SQLite and PostgreSQL (simple-icons paths, brand colours) and a "msb" monogram.
  - `C/overview/glyph.tsx` (LayerFS mark)
  - `C/ui/TerminalGlyph.tsx` (stroke 1.3, size 13)
  - HomeIcon (`C/storage/Nav.tsx:136`)

**Reicon**
- reicon.dev/docs is a JavaScript-only page. WebFetch got only the title, so I took these facts from npm and jsDelivr.
- Package: `reicon-react` 1.2.7, MIT, peer `react>=16.8`, ESM only, one module per icon under `icons/*`. It has 2707 icons in Outline and Filled weights.
- API: `<Name size weight="Outline"|"Filled" strokeWidth color className />`.
- Defaults: `size=24`, `viewBox 0 0 24 24`, base stroke 1.5. The stroke scales with size (no absolute or non-scaling option). Markup is injected with `dangerouslySetInnerHTML`, and there is no `aria-hidden` default.
- At 18px the default stroke renders about 1.125px. For a true 1.5px stroke, pass `strokeWidth={2}`. The spec should say which one it means.
- Adopting it would mean:
  - add the dependency; it is not in `CLIENT_EXTERNALS`, so it gets bundled and tree-shaken
  - write a wrapper `<Ico>` with an 18px glyph inside a 24×24 box and `aria-hidden`
  - re-map about 38 names. Present: Add/Plus, X, ChevronDown/Left/Right/Up, Refresh, Check/TickCircle/CheckCircle, Search, FolderOpen/Folder, Trash, Copy, Settings, Warning, InfoCircle, Link, Download, Archive, Edit, Clock, Fullscreen, SidebarLeft, Stop, Pin, MoreH, Database, Lock, Power, Code, Server, Layers, TerminalSquare. Missing: a git-branch glyph (Hierarchy is the nearest), a question-mark circle, unpin, compare/diff.
  - re-tune layouts that assume 12–14px icons.
- Brand marks:
  - Reicon has `Docker` and `Apple`, but in Reicon's own style rather than the coloured logos.
  - No equivalent: the PostgreSQL elephant, SQLite feather, Lima "L", Linux Tux, microsandbox and the LayerFS logo. Keep the current brand marks as brand marks.
- Conflict with DSH chrome: DSH's sidebar, Modal close button (Modal `.close`), Menu submenu chevron and Toasts keep the 16-unit, stroke-1 DSH set. Mixed stroke weight is unavoidable unless the change is DSH-wide.
- DSH-wide option: `ThemeDefinition.icons` replaces sprite symbols by id with complete SVG documents (`dsh-client-ui-theme/lib/types/client/index.d.ts:55-68`, `installIconSprite`). Every DSH and plugin product icon could then become Reicon artwork without component changes. The use site still sets the size.

## 4. Menus

All plugin menus use the DSH `Menu`, mostly with `MenuItemButton` children:
- Add menu: `C/storage/Nav.tsx:518-527`
- crumb sibling switcher: :290-308
- fold crumb: :411-422
- nav ⋯ menu: :374-404
- jobs menu: :335-358
- row ⋯ menus: `MoreMenu` (`C/ui/index.tsx:671-685`), `C/projects/session-actions.tsx:175`, `C/projects/WorkspacesView.tsx:68`
- selects: `MenuSelect` (`C/ui/index.tsx:640-668`), `C/machines/ImageMenu.tsx:165`, `C/files/FileHistory.tsx:77`, `C/files/BranchPicker.tsx:32`, `C/hero/HeroProject.tsx:240,309`, `C/hero/ScratchPicker.tsx:49`, `C/projects/setup/ProjectDialog.tsx:178`

**Submenus.** The plugin has one multi-level submenu: `MenuSelect` `groups[].fold` (`C/ui/index.tsx:659`), used only for the session-Branches tail in `C/machines/SandboxTerminals.tsx:424`. DSH `Menu` supports `MenuItem.submenu` (PR/types/Menu.d.ts:17).

**How DSH's submenu behaves.** There is no open delay, no close delay and no safe-triangle:
- open is instant on `onMouseEnter` (PR/index.js:2608-2610)
- close is instant on `onMouseLeave` (:2611-2613)
- hovering any non-submenu row collapses it (`collapseSubmenuFrom` :2695-2700)
- the only aim help is a rectangular CSS hit bridge, `.submenu::before`, 10px wide across the gap (PR/Menu.module.css:298-316). Diagonal travel that leaves the row closes the submenu.
- the only timer is `usePointerGrace` (200ms, PR/index.js:1507-1527, `POINTER_GRACE_MS`). It is used only for whole-menu `closeOnPointerLeave` (:2733-2738) and HoverCard, not for submenus.
- Tooltip `delayMs` defaults to 0 (:1996).

## 5. Radius lint

`test/status-tones.test.mjs:169-195` walks `src/client/**/*.{css,ts,tsx}`:
- In CSS, any block whose `border-radius` contains `50%`, `100%`, `999…px` or `radius-full` must contain `corner-shape: round`.
- In TS/TSX, any inline `borderRadius: 50%/100%/999px` needs `cornerShape: 'round'` within 120 chars before or 160 after.

Why the rule exists: DSH sets `*,:before,:after{corner-shape:var(--dsw-corner-shape)}` with `superellipse(1.5)` when supported (TH:1467). Without the override, pills and circles render as squircles.

Notes:
- The check does not cover `var(--lf-radius-pill)` (999px, `C/ui/radius.module.css:15`) unless the literal appears in the block.
- It does not check DSH's own `Tag` (`border-radius:999px`, PR/Tag.module.css).
- Documented in `docs/guide/components.md:124`.

## 6. DSH primitives and what plugin CSS can reach

Import counts: Button about 70, Modal 12 (16 JSX: 7 headless, 9 with DSH header), Menu 8 plus MenuItemButton 11, Tooltip 9, Input 16, Checkbox 6, Tag 4, SegmentedControl 2, Toast, HoverCard, StateDot, TerminalBlock, DiffBlock, ReadBlock, FileTypeIcon, FishLogo. Tabs are plugin-owned (`C/ui/TabBar.tsx`, which only uses DSH Tooltip).

What DSH owns (PR/*.module.css):

| primitive | DSH-owned look | can the plugin reach it? |
|---|---|---|
| Button | radius md 12px (sm 8px), height 36/28, padding 0 14/10, 14/12px text, outline is an inset hairline shadow | `className` (e.g. `.iconButton`) |
| Modal | `.dialog` radius-panel 28px, elevation-prominent, header padding 22/14/12/24, title 16/500, close 28px with radius sm, body padding 24 | `className` (card) and `contentClassName`. The header, title and close button are only reachable with `headless` (`C/ui/DialogFrame.tsx`, `C/ui/dialog.module.css:5`) or descendant selectors |
| Menu / MenuSurface | radius lg 16px, item min-height 34 (dense 30), padding 6/8, 13px/20, item radius md, backdrop blur | `listClassName` / `className`. Rows only via `[role=menuitem]` descendant selectors (`C/ui/ui.module.css:1133`) |
| Tooltip | bubble padding 3/7, radius sm, 13px/20 | none: no className, only `maxWidth`, `gap`, `delayMs` |
| SegmentedControl | track radius md, tab 28px with radius sm, 13/500, soft elevation | `className` |
| Tag | 999px pill, 11/500, padding 1/8 | `className` |
| Toast | radius lg, padding 12/16, shadow-lv3 | none |
| HoverCard | radius lg, padding 12/16, shadow-lv3 | none |
| Input | 32px, radius md, 14px | partly: `C/ui/ui.module.css:884` targets its inner `:global(span)` |

Everything else needs selectors on DSH's hashed module class names. The plugin does this once, `C/projects/workspaces.module.css:69` `[class*="_sectionHeader"]`, and it is fragile. The DSH radius scale (`--dsw-radius-xs…panel` = 4/8/12/16/20/28, TH:1464) can be redefined on a plugin root, and portalled DSH surfaces would follow it if they carry the plugin class.
