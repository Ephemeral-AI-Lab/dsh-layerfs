# Design specification audit, 2026-12-11

This audit compares the dsh-layerfs UI on 3080 with the owner's *Frontend UI Design Specification*. On the day of the audit, 3080 served PR #95 (state chips as a dot plus a word). No source code was changed and nothing was committed. Nothing was created, changed or removed in LayerFS: every dialog was opened, shot and closed with Escape.

**How it was measured.**
- 41 screens were shot at 1440×900 (×2 DPR) with `tools/guide/shoot.mjs`, using scratch modules.
- On each screen, a script recorded the rendered font, size, weight and colour of every visible text node. For every box it recorded padding, margin, gap, radius, shadow, background image and border. For every SVG icon it recorded size, stroke and viewBox.
- A static census covered all 53 CSS files (15,790 declarations).
- A read-only survey of `../deepseek-harness` settled what DSH owns.

The screenshots are in [`img/`](img/). Earlier passes are in [`../2026-12-10/findings.md`](../2026-12-10/findings.md); nothing below repeats them.

**Not covered:**
- Doctor and backups (switched off).
- Phone width and dark theme.
- The conversation's Chat tab (DSH's).
- The Sandbox tab of the conversation. It no longer exists; the Workspaces tab replaced it.

There is no separate Sandbox page any more. The Jump to entry for `sandbox-1` lands on the machine's Workspaces tab ([17](img/17-machine-workspaces.jpg)), so that tab stands in for "Sandbox and Workspace panes and terminal".

## The short version

The UI is calm and mostly neutral. Coloured pixels cover **0.0–0.4 %** of every screen except Stats (3.5 %) and History (0.9 %), so the 90/10 ratio holds easily. Where it misses the spec is density and structure:

- **Type is small and flat.** 784 of ~860 font-size declarations are 11–13.5 px. Body text renders at 12, 12.5, 13 and 13.5 px; the spec asks for 14 or 16. Titles render at **500**, not 600/700: Store head 22/500, machine head 24/500, dialog title 15–16/500–600, card title 20/500. Only the hero lockup is bold.
- **Spacing is off the grid.** 1,017 of 2,323 literal px values are not multiples of 4. The most common are 6 px ×337, 10 px ×233 and 2 px ×163. Four layout tokens are off-grid too.
- **Frames nest.** Card → panel → card appears on Files, the Workspaces terminal, Stats and Logs detail. There are 144 divider rules, plus 153 boxed borders.
- **The UI explains itself in prose.** Dialog purpose lines, field hints, empty-state paragraphs and "how it works" footers all violate §1. The owner asked for most of these on 2026-12-10 (round 3: "too plain and raw"), so §1 reverses that request. The owner should confirm that the spec wins.
- **Secondary actions are always shown.** Every table row's ⋯ is always visible (39 of 39 on Home › Projects, opacity 1). So are each command's **Copy** and each Sandbox row's ⋯. Only 7 small spots hide until hover.
- **Submenus lack delays and a safe triangle.** The UI has one submenu: the fold in the Mount dialog's Branch picker. DSH's `Menu` opens it on mouseenter and closes it on mouseleave. It has no open or close delay and no safe triangle, only a 10 px rectangular bridge.
- **Font and icons are DSH's.** The font is DSH's `-apple-system` stack. The plugin names no typeface; 113 `var(--dsw-font-s-14-font-family)` references inherit it. The icons are DSH's `*Regular` sprite: 16-unit viewBox, stroke 1, mostly rendered at 12–16 px. Moving to Geist or Reicon is mostly a DSH decision (see [Geist](#geist) and [Reicon](#reicon)).

## Who owns what

| Property | Rendered now | Owner | Plugin lever |
|---|---|---|---|
| Font family | `-apple-system, …` (`body`, DSH `dsh-web-frontend` CSS) | **DSH** | Re-declare `--dsw-font-s-14/xs-13/xxs-12/xs-strong-13-font-family` on every plugin root. A root `--dsw-font-family` does nothing, because the per-size tokens resolve on `body` |
| Text colours | primary #0f1115, secondary #61666b, tertiary #81858c (DSH theme `client.js:1470`) | **DSH** | Re-alias `--dsw-alias-label-*` on plugin roots, as `ui/tones.module.css:3` already does. The spec gives no dark values, so they must be chosen. Tooltips can't take a class |
| Font sizes and weights | plugin CSS literals, mostly | **plugin** (DSH for Button/Menu/Modal/Tooltip) | Edit the module CSS |
| Spacing | plugin CSS + `ui/ui.module.css` tokens | **plugin** (DSH for Button padding 10 px, Menu rows) | Edit the module CSS |
| Radii | `ui/radius.module.css` (one file) | **plugin**. Button 8/12, Menu 16, Modal 28 and Tooltip 8 are DSH | Edit that file |
| Elevation shadows | `--dsw-elevation-*` tokens | DSH tokens, **plugin** use | Stop using them |
| Icons | DSH sprite `*Regular` (38 icons, 332 uses); plugin brand marks in `machines/icons.tsx` | **DSH** (chrome), plugin (its own glyphs) | Swap the icon component in the plugin |
| Menu behaviour | DSH `Menu` (`dsh-client-ui-primitives/lib/index.js:2608-2695`) | **DSH** | Wrap it, or avoid submenus |
| Modal head (icon tile, purpose line) | `projects/setup/dialog.module.css .head/.sub`, `ui/dialog.module.css` | **plugin** | Edit them |

---

## §1 Layout and information

| # | Screen | Where (file · selector) | Now | Change | Owner |
|---|---|---|---|---|---|
| 1.1 | Home: all three tabs ([01](img/01-home-projects.jpg), [90](img/90-crop-hero-gradient.jpg)) | `storage/HomeHero.module.css` `.hero` | A 20 px card holding the lockup "LayerFS × DSH", a problem pill, a reason line, Retry/Dismiss/+2 more and a boxed Logs/Settings/Refresh group. That makes a frame inside a frame, above a table that is itself a framed card | Drop the card. Put the lockup as plain type on the page; put the problem line under the tabs as one unframed row; move Logs, Settings and Refresh into the nav bar's ⋯ (they are already in Nav) | plugin |
| 1.2 | Project › Files ([11](img/11-project-files.jpg)) | `files/Files.module.css` outer `.card` → tree panel → editor → grey code panel (`.code`) → segmented Code/Blame/History | Four nested surfaces and two dividers inside the card | One frame at most. Tree and editor sit on the page, split by whitespace. The code panel keeps its grey fill and drops its own border. Code/Blame/History becomes plain tabs | plugin |
| 1.3 | Machine › Workspaces, the terminal ([17](img/17-machine-workspaces.jpg), [92](img/92-crop-nested-frames.jpg)) | `machines/terminal.module.css`, `machines/machines.module.css` | Card → sidebar column \| pane → grey output well → a bordered card per command, with a top-ruled header, a divider and a bottom status bar | Remove the per-command card: a command is a line of type plus its output, with space between commands. Drop the outer card border and the status bar's top rule | plugin |
| 1.4 | Project › Stats, conversation › Stats ([14](img/14-project-stats.jpg), [33](img/33-conv-stats.jpg)) | `storage/StorageVisuals.module.css` `.panel`, `ui/ui.module.css .card`, stat tiles (`Storage_stMetric`) | Five framed cards and three filled tiles, each with a caption ("every save's tree, raw", "content first written here", "incl. 22.2 KB metadata packs") | No frames on the page. Each block is a title, a number and a chart, separated by space. Captions go, and the numbers carry the meaning | plugin |
| 1.5 | Logs › a call ([27](img/27-logs-detail.jpg)) | `logs/logs.module.css` detail drawer: `.section`, the Details card, rows with `border-top` | A drawer → a bordered Details card → ten ruled rows, with "—" in five of them | Drawer plus label/value pairs without rules; hide empty rows | plugin |
| 1.6 | Every dialog head ([07](img/07-dialog-new-sandbox.jpg), [08](img/08-dialog-new-store.jpg), [09](img/09-dialog-connect-database.jpg), [10](img/10-dialog-add-machine.jpg), [28](img/28-settings.jpg), [91](img/91-crop-dialog-head.jpg)) | `projects/setup/dialog.module.css` `.head`, `.headTile`, `.sub`; `ui/dialog.module.css` | Icon tile plus a one-line purpose ("An isolated place on a machine where Workspaces are mounted and commands run.", "A VM or Docker engine that runs Sandboxes and holds Stores, beside this computer.") | Title only, 18/600. Remove the tile and the purpose line | plugin |
| 1.7 | Field hints in dialogs ([07](img/07-dialog-new-sandbox.jpg), [09](img/09-dialog-connect-database.jpg)) | `ui/ui.module.css .hint` (`ui_fieldLabel` + hint) | "Workspaces from any project can be mounted into it later." / "Sandboxes on this Mac use its own system." (a stray grey sentence with no field) / the 1–63-characters rule / "Optional, 1–256. Empty uses the machine's setting, else 16." / "The address alone: host, port and database." | Keep only text that prevents an error. The name rule should appear when it is broken (it already turns red). Fold "Optional" into the placeholder. Delete the rest | plugin |
| 1.8 | Empty states ([13](img/13-project-workspaces.jpg), [20](img/20-machine-empty-ws.jpg)) | `views/sandbox.module.css` `.empty`, the three-step tiles (`.steps`) | Icon + title + paragraph + three filled step cards + button, all in a dashed or solid card | Title plus one primary button, on the page with no card. The steps go | plugin |
| 1.9 | Machine › Images ([19](img/19-machine-images.jpg)) | `machines/machines.module.css` images table footer | "Images are copied here from Docker once. Removing one never touches Docker." under the table; a subtitle line per row ("earlier LayerFS build · unused") | Delete the footer; keep "unused" as a quiet badge only | plugin |
| 1.10 | Terminal footer ([17](img/17-machine-workspaces.jpg)) | `machines/terminal.module.css` status bar | "Idle · workspaces/work-fork-2-fork · Each line starts in the Workspace folder" | Keep the state; drop the sentence (the prompt already shows `~/work-fork-2-fork $`) | plugin |
| 1.11 | Home tables, Store tables, Images ([01](img/01-home-projects.jpg)–[03](img/03-home-machines.jpg), [21](img/21-store-projects.jpg)) | `storage/ProjectTable.module.css`, `StoreRows.module.css` (`.list` 20 px card); 0.5 px `border-top` on every row | Every table is a framed card with a ruled row under each entry. 144 divider rules across the CSS (machines/machines.module.css alone has 31) | Unframed tables with taller rows (§2) and no rules between rows; one hairline under the header at most | plugin |
| 1.12 | Home › Projects rows ([01](img/01-home-projects.jpg)) | `ProjectTable.module.css` `.commitLine`, `.colWhere` | Every cell is two lines: a value plus a grey secondary label ("commit", "created", "1 branch", "docker") | One line per cell; put the second fact in a tooltip or the peek | plugin |
| 1.13 | Logs ([26](img/26-logs-page.jpg)) | `logs/logs.module.css` `.hiddenNote` | "389 background reads hidden (DSH refreshing its screens). Show background" | One count chip, "389 hidden", that toggles | plugin |

## §2 Visuals, colour and whitespace

| # | Screen | Where | Now | Change | Owner |
|---|---|---|---|---|---|
| 2.1 | Home hero ([90](img/90-crop-hero-gradient.jpg)) | `storage/HomeHero.module.css:20` radial accent glow; `:30` dot grid masked by `:32` linear gradient | A blue radial gradient plus a fading dot pattern: the only decorative gradient in the UI and the first thing on Home | Remove both, along with the card (1.1) | plugin |
| 2.2 | Project › Stats funnel ([14](img/14-project-stats.jpg)) | `storage/StorageVisuals.tsx` (SVG `linearGradient`); `StorageVisuals.module.css` | A pale-blue-to-saturated-violet gradient funnel; violet bars and share bar | A flat neutral funnel (grey) with the accent only on "Packed". Same palette for the bars | plugin |
| 2.3 | Several accent hues | `ui/tones.module.css` (80 literal colours, 33 saturated); `files/HistoryGraph.tsx` lane colours; `views/trajectory.module.css` `.kind` pills | Blue (links, selection, logos), green (Running, OK, "1 running"), red (errors), orange (memory 82 %, Busy), violet (Stats, session Branch), teal and amber (History lanes), purple and orange (ASSISTANT/TOOL pills) | Pick **one accent** (blue). Running and OK become a neutral dot and word (#95 already removed the fills). Red stays for errors only, since an error isn't an accent. Orange warnings become a darker neutral with the accent. History: main gets the accent, other Branches greys, the selected one the accent. Trajectory kind pills become plain text labels | plugin |
| 2.4 | Shadows | `files/History.module.css:378,462,530,662` (`--dsw-elevation-panel` on map controls and inspector); `storage/MachineStores.module.css` tile; `projects/list.module.css:471`; `machines .tabTip` | 24 decorative box-shadows in plugin CSS, 23 of them from elevation tokens. One uses `--dsw-elevation-1`, which DSH never defines (a no-op) | Remove them on in-page surfaces; keep none | plugin |
| 2.5 | Dialog, menu and tooltip elevation ([05](img/05-dialog-new-session-projects.jpg)–[10](img/10-dialog-add-machine.jpg)) | DSH Modal (`_dialog_…`: 0.5 px ring + 3 px/8 px + larger blur), Menu, Tooltip | A three-layer shadow | Floating surfaces need some separation. Accept DSH's, or ask DSH for a single soft shadow | **DSH** |
| 2.6 | Whitespace | `ui/ui.module.css:11-17` `--lfs-section-gap` clamp(22–32), `--lfs-content-gap` clamp(16–22), `--lfs-list-name-gap` 10; `ProjectTable .row` 8 px block padding, 60 px min-height; `StoreRows .head` 7 px | Dense: table rows 60 px with 8 px padding, a 16–22 px gap between blocks, 6 px gaps inside cells | ×1.5 on a 4 px grid: section gap 48, content gap 32, row block padding 12 (rows ≈ 72 px), cell gaps 8, page inset 32 → 48 | plugin |
| 2.7 | Title/body weight contrast | `Storage.module.css:1559` `.stName` 22/500; `ui/ui.module.css:166` `.title` 20/500; `dialog.module.css .title` 15/600; machine head 24/500; DSH Modal title 16/500 | Titles are medium, barely heavier than 13.5/500 row names | Titles 600 and #181818; body 400. Row names 500 → 400 (they are links, and size carries them) | plugin (Modal title: DSH) |

## §3 Typography, grid and icons

| # | Screen | Where | Now | Change | Owner |
|---|---|---|---|---|---|
| 3.1 | Every screen | Rendered sizes (distinct selectors): 11 px ×9, 11.5 ×3, 12 ×94, 12.5 ×20, 13 ×45, 13.5 ×17, 14 ×9, 15 ×3, 16 ×2, 18 ×1, 20–32 ×8. CSS literals: 12 px ×444, 13 ×179, 12.5 ×100, 11 ×28 | Body text is 12–13.5 px. Half-pixel sizes (12.5, 13.5, 11.5) appear in 38 selectors | Three sizes: **18/600 titles, 14/400–500 body, 12/400 for numbers in dense meta only** (the spec allows 14 or 16; 12 is the exception to argue for). Remove every half-pixel size | plugin |
| 3.2 | Text colours | `--dsw-alias-label-primary` ×242 (#0f1115), `-secondary` ×379 (#61666b), `-tertiary` ×366 (#81858c), `caption` ×9 (#adb2b8) | Four greys; the spec has two | Map primary → #181818, secondary and tertiary → #6A6A6A, and drop caption (a quarter of the text is tertiary today, so this flattens hierarchy; size and weight must carry it) | plugin re-alias, or DSH |
| 3.3 | Spacing grid | 1,017 off-grid values in 42 files. Top files: `machines/machines.module.css` 173, `machines/terminal` 72, `storage/Storage` 70, `files/Files` 57, `projects/setup/dialog` 51. Rendered on Home: `ProjectTable .num` gap 1, `.store` gap 6, `.row` 7 px, `.identity` gap 10; `Nav .bar` 6 px; `HomeHero` gaps 6/7 | 6 px ×337, 10 px ×233, 2 px ×163, 14 px ×86. Off-grid tokens: `--lfs-section-gap`, `--lfs-content-gap` (clamps), `--lfs-list-name-gap` 10, `--ov-panel-inset` 26, `--lfs-tap` 30 | Snap: 2→4, 6→8, 10→12, 14→16, 18→20; tokens to 48/32/12/24/32. Then add a test that fails on new off-grid px (the census script `scratchpad/audit/census.py` is a start). DSH's Button padding 10 px, `--dsh-sidebar-label-gap` 6 and `-paint-inset` 3 are off-grid as well | plugin (+DSH) |
| 3.4 | Radii | `ui/radius.module.css`: `--lf-radius-token` 4 px ×53 (branch tags, inline code, icon buttons ≤ 24 px), `--lf-radius-mark` 2 px ×16 (chart columns, swatches), `--lf-radius-pill` 999 px ×91, `50%` ×21; card 20, DSH button 8/12, menu 16, modal 28 | Everything not a pill or a dot is already 8–40, except the 4 px tags and 2 px chart marks | Tag 4 → 8 (needs tags ≥ 20 px tall, or it reads as a pill). Chart marks stay 2 (a data mark, not a component). Dots and meters stay round; see [Not recommended](#not-recommended) | plugin |
| 3.5 | Corner shape | DSH sets `*{corner-shape: superellipse(1.5)}` (`dsh-client-ui-theme client.js:1467`); the lint in `test/status-tones.test.mjs:169-195` | The lint looks for `50%/100%/999px/radius-full`, but the plugin's pill is `var(--lf-radius-pill)`. **52 of 90 pill blocks lack `corner-shape: round`** and render as squircles: machines ×14, terminal ×9, Storage ×4, peek ×4 (list in `scratchpad/audit/css-census.md`) | Add `--lf-radius-pill` to the lint pattern and fix the 52 blocks. This is a real bug, independent of the spec | plugin |
| 3.6 | Font family | DSH `body{font-family:var(--dsw-font-family,-apple-system,…)}`; plugin: 116 declarations, all `var(--dsw-font-s-14-font-family, inherit)` or `inherit` | SF on macOS, "SF Mono" in the terminal | See [Geist](#geist) | **DSH** |
| 3.7 | Icon sizes and stroke | DSH sprite icons: 16-unit viewBox, stroke 1, rendered at 12 px ×76, 14 px ×142, 15, 16 px. Plugin brand marks: `machines/icons.tsx` (stroke 1.2), the LayerFS glyph at 18–30 px with stroke 2 in a 6 6 188 188 viewBox. Rendered: 676 icons at 16 px, 534 at 12 px, 540 at 13 px, 113 at 14 px, 81 at 18 px | No icon is 18 px in a 24 px box with a 1.5 stroke. Several icons sit in boxes wider than themselves (12 px icons in 57–89 px-wide parents: inline with text) | See [Reicon](#reicon). Without changing the library: one plugin `Icon` wrapper fixing 18 px in a 24×24 box, used everywhere; DSH icons scaled from 16 to 18 at stroke 1 render ≈ 1.1 px | DSH / plugin |

## §4 Interaction and desktop menus

| # | Screen | Where | Now | Change | Owner |
|---|---|---|---|---|---|
| 4.1 | Home tables ([01](img/01-home-projects.jpg)–[03](img/03-home-machines.jpg)) | `ProjectTable` `.more`, `StoreRows` ⋯ and copy button, `machines` ⋯ and ⏻ | Every row shows ⋯ (all 39 rows checked: opacity 1). Store rows also show the copy icon; Machine rows show ⏻ and ⋯ | Hide until the row is hovered or focused (`:hover`, `:focus-within`), as `projects/list.module.css:174 .iconButton` already does. Show them always on touch (`@media (hover: none)`) | plugin |
| 4.2 | Terminal ([17](img/17-machine-workspaces.jpg)) | `ui/command-block.module.css:86` `.actions` (hover-revealed), but the per-command header's **Copy** (`machines/terminal.module.css`) is always on | Copy shows on every command | Reveal on hover or focus of that command | plugin |
| 4.3 | Machine › Workspaces sidebar ([17](img/17-machine-workspaces.jpg)) | `machines/machines.module.css` Sandbox group head | Each Sandbox shows "● Ready" plus ⋯ permanently; the **Commit** button shows disabled with no changes | Show ⋯ on hover. Hide Commit until there are changes (keep the space) | plugin |
| 4.4 | Store page head ([21](img/21-store-projects.jpg)) | `storage/Storage.module.css .stActions` | **Add project** (primary) + **Move to…** + ⋯ | Keep Add project; move Move to… into ⋯ | plugin |
| 4.5 | Mount a Workspace › Branch picker, session Branches fold (not shot) | `ui/index.tsx:659` `MenuSelect` `fold`, used at `machines/SandboxTerminals.tsx:424` (session Branches) → DSH `Menu` | Opens on mouseenter (`dsh-client-ui-primitives/lib/index.js:2608`), closes on mouseleave (:2611), and collapses when another row is hovered (:2695). The only help is a 10 px rectangular hit bridge (`Menu.module.css:298-316`). There is no open delay, no close delay and no safe triangle. The 200 ms `usePointerGrace` covers only whole-menu close | Put the open delay (~150 ms), the close delay (~300 ms) and the triangle (pointer → the submenu's top and bottom corners; while inside it, keep the submenu open and defer switching) in DSH's `Menu`, so every plugin gets them. Plugin-only alternative: replace this one fold with an inline expandable group (no submenu), which is simpler and keyboard-safe | **DSH** (or plugin: avoid the submenu) |
| 4.6 | Add menu ([04](img/04-add-menu.jpg)) | `storage/Nav.tsx:518` | Seven flat items in three groups, with no submenu. Hovering moves a fill per row; no issue | None | — |

## §5 Rendering acceptance (seen in the browser)

| # | Screen | What | Change | Owner |
|---|---|---|---|---|
| 5.1 | Home › Projects ([01](img/01-home-projects.jpg)) | After a tab click, the tab's tooltip ("54 projects, needing attention: 19 in Stores with errors: …") opens down over the hero and covers its lockup and pill. It is three lines of text in a tooltip | A tooltip is not the place for a status summary. Drop it (the hero problem line says it) or open it above | plugin |
| 5.2 | Home hero ([02](img/02-home-stores.jpg)) | The problem pill is cut ("Compaction of unk-build: in u…") and so is its reason ("Retry once t…") at 1440 px, on a one-line row shared with Retry/Dismiss/+2 more | Give the problem its own line under the tabs, unframed (1.1) | plugin |
| 5.3 | Home › Stores ([02](img/02-home-stores.jpg)) | Every PostgreSQL row's Details cell is cut ("postgres@192.168.2.129:…") with a copy icon; the cell repeats one IP 8 times | Show the database name; put the address in the peek | plugin |
| 5.4 | Logs ([26](img/26-logs-page.jpg)) | Caller column cut ("claude_code_a5903689-62…") in 6 of 11 rows; the left rail repeats it cut | Show the short id ("a5903689") with the full one in a tooltip | plugin |
| 5.5 | Stats, loading ([34](img/34-loading-home.jpg)) | At 4 s network latency, the funnel shows a faint half-drawn first column ("2.5 MB" counting up to 10.5 MB) in an otherwise empty card. The skeleton shimmer is a gradient (`ui/skeleton.module.css:9`) | Show nothing, or static grey blocks, until the numbers arrive; drop the count-up | plugin |
| 5.6 | Dialog placeholders ([06](img/06-dialog-new-project.jpg), [06b](img/06b-dialog-import-folder.jpg)) | "Project name", "/Users/me/code/shop" and "my-project" render very light (≈ caption grey) on white: hard to read | Placeholder at #6A6A6A | plugin (DSH input) |
| 5.7 | Project › History ([12](img/12-project-history.jpg)) | The graph sits in the middle third; a 460 px empty band under it; legend and zoom controls float at the bottom with shadows | Fit the graph height to its content; put the legend and controls in one top toolbar without shadow | plugin |
| 5.8 | Conversation › Trajectory ([30](img/30-conv-trajectory.jpg)) | Long tool lines are cut mid-command (`layerfs workspace mou…`); a full-width ruled box per turn | Wrap to two lines or show on hover; drop the turn box (§1) | plugin |

---

## Geist

What adopting Geist would take:

1. **Loading the font.**
   - The plugin's esbuild client injects CSS as `<style>` text (`scripts/build.mjs:44-73`) and ships no asset files. It would need a `.woff2` dataurl loader (≈ 40–70 KB per weight, variable ≈ 70 KB) and `@fontsource-variable/geist` (OFL).
   - The `geist` npm package targets Next.js and does not fit this build.
2. **Scoping it to the plugin.**
   - The per-size tokens resolve on `body`, so the plugin has to re-declare `--dsw-font-s-14-font-family`, `xs-13`, `xxs-12` and `xs-strong-13` on every root.
   - Those roots are `.shell`, each Modal (`className`), each Menu (`listClassName`) and the 8 slot roots (`views/index.tsx:135,211`, `hero/index.tsx:16`, …).
   - DSH's Tooltip and Toast take no class, so they stay in SF.
3. **Conflicts.**
   - The plugin's pages would sit in Geist while DSH's sidebar, the conversation header and tooltips stay in SF, and the two would be side by side in one window.
   - DSH already has a user setting for the text font (`client.js:1041`), and a plugin override would silently defeat it.
   - Geist has no CJK glyphs, so `"PingFang SC"` must stay in the fallback chain.
   - Geist Mono for code would reverse the plugin's own rule and its test (`test/pb03-p1-polish.test.mjs:99-110`, which bans monospace tokens).
4. **Recommendation.** Make Geist a **DSH-wide** change by switching the default `--dsh-font-family-text-default` (`client.js:1464`) and injecting one global `@font-face`. The plugin then needs no change, because it already inherits the token everywhere. Doing it plugin-only produces two fonts on one screen, which is worse for §2 than SF everywhere.

## Reicon

What adopting Reicon would take:

1. **The package.** `reicon-react` 1.2.7, MIT, 2,707 icons in Outline and Filled.
   - The props are `size` (default 24), `strokeWidth` (base 1.5, scaled with size), `weight`, `color` and `className`.
   - It has no `aria-hidden` by default, so the plugin has to add it.
   - reicon.dev/docs renders only with JavaScript, so these facts come from npm/jsDelivr.
2. **"18 px, stroke 1.5" is ambiguous.** At `size={18}` the default stroke is scaled, so it renders about 1.1 px; a true 1.5 px needs `strokeWidth={2}`. The owner should say which one they mean.
3. **Plugin work.**
   - Add one `Icon` wrapper (24×24 transparent box, 18 px glyph, `aria-hidden`).
   - Map the 38 DSH icons in use (332 call sites) to Reicon names.
   - There are no equivalents for **git-branch, question mark, unpin or compare**; these need custom SVGs drawn to the same grid.
   - Brand marks stay plugin-drawn: PostgreSQL, SQLite, Lima, Tux and LayerFS. Reicon's Docker and Apple are restyled and should not replace the real marks.
4. **Conflicts.**
   - DSH chrome stays on its 16-unit, stroke-1 sprite: the sidebar, Modal close ✕, Menu chevrons, Tooltip and Button icons passed by DSH.
   - So the plugin would draw 1.5-stroke icons next to DSH's 1-stroke ones, at different sizes, in the same nav bar.
   - DSH can replace sprite symbols app-wide through `ThemeDefinition.icons` (`dsh-client-ui-theme` types, `index.d.ts:55-68`).
5. **Recommendation.** Treat it as a DSH theme change: swap DSH's sprite symbols to Reicon via `ThemeDefinition.icons`. Then every DSH icon the plugin already uses changes with it. The plugin only needs to do its sizing (§3.7) and redraw its brand marks to the same stroke. The [Who owns what](#who-owns-what) table lists the plugin primitives (Button, Modal, Menu, Tooltip) whose look DSH owns.

---

## The 10 changes worth making first

Each one is plugin-only unless marked, ranked by visible effect per unit of work.

1. **Remove the Home hero card, its gradient and its dot grid** (1.1, 2.1, 5.1, 5.2). The page opens on the tabs and the table, with problems as one plain line under the tabs. This is the most visible screen, and the change is one file plus its TSX.
2. **One type scale: titles 18/600, body 14/400 (500 for names), no half-pixel sizes** (2.7, 3.1). Most of it is a find-and-replace over 784 declarations: 12.5/13/13.5 → 14 and 11/11.5 → 12. Dense tables (Home, Logs) need a layout check at 1024 px afterwards.
3. **Snap all spacing to 4 px and scale it ×1.5** (2.6, 3.3). Fix the five tokens in `ui/ui.module.css` first, then the 1,017 literals file by file, starting with machines, terminal, Storage, Files and dialog. Add a test that fails on off-grid px.
4. **Hide secondary row actions until hover or focus** (4.1–4.4). This covers ⋯ on every table row, Copy on commands, the Sandbox ⋯, and Commit while the Workspace is clean. Touch screens keep them visible. Copy the pattern already used in `projects/list.module.css:174`.
5. **Delete explanatory text** (1.6–1.10, 1.13). This covers dialog purpose lines and icon tiles, hints that don't prevent errors, empty-state paragraphs and step tiles, and the Images and terminal footers. *Needs the owner's yes: it reverses round 3 of 2026-12-10.*
6. **Unframe tables and drop row rules** (1.11, 1.12): taller rows, one line per cell, and no card around the table.
7. **Flatten nested frames** on Files, the terminal, Stats and Logs detail (1.2–1.5).
8. **One accent colour** (2.2, 2.3).
   - Running and OK become a neutral dot and word.
   - Errors stay red.
   - The Stats funnel and bars become grey with the accent on the result.
   - History lanes become grey, with main and the selected Branch in the accent.
   - Trajectory kind pills become text.
9. **Fix the pill `corner-shape` lint and the 52 squircle pills** (3.5). This is a real rendering bug today, it is small, and it is independent of the spec's radius rule.
10. **Remove in-page shadows; raise the tag radius from 4 to 8** (2.4, 3.4). This touches `files/History.module.css` (4 places), MachineStores, projects/list and `ui/radius.module.css`.

These need DSH and should be raised there, not done from the plugin:

- Geist as the default text font.
- A Reicon sprite theme.
- Text colour tokens #181818 / #6A6A6A, with dark values.
- Menu submenu delays and a safe triangle (4.5).
- Button padding and Modal title 16/500 → 18/600.

## Not recommended

| Item | Why not |
|---|---|
| Geist or Reicon **plugin-only** | Two fonts and two icon strokes on one screen next to DSH's chrome. It also overrides the user's DSH font setting, and needs a font bundle injected as dataurls. Do it once in DSH, and the plugin follows through the tokens it already uses |
| A literal 8–40 px radius on **status dots, meter bars and pills** | A 6 px dot or a 4 px-tall bar with an 8 px radius is a circle or capsule anyway; the rule is meant for components. Keep `50%` / pill for dots and thin bars, and fix their `corner-shape` (rank 9). Chart marks (2 px) are data, not components |
| Re-aliasing **text colours in the plugin only** | Plugin text would be #181818 / #6A6A6A next to DSH's #0f1115 / #61666b in the same window. Tooltips and Toasts can't take the override, and the spec gives no dark-theme values. Ask DSH for one change |
| **Hiding primary or state information** until hover | §4 targets secondary actions. A row's state (Running, Broken), the Store head's **Add project**, the terminal input and the Mount button stay visible. Hover-only state hurts scanning and touch |
| Removing **red** for errors to satisfy "one accent" | Danger isn't an accent: Broken Stores and failed calls must still read as wrong at a glance. Keep red, and use it only for real errors |
| Removing the **History graph's** Branch distinction entirely | The graph's job is to tell Branches apart. Greys plus the accent (rank 8) are enough; a single colour would make it unreadable |
| A plugin-side **safe-triangle** wrapper around DSH's `Menu` | It would duplicate pointer logic for one submenu. Replace that submenu with an inline group, or get it in DSH |
| **16 px body** everywhere | The spec allows 14 or 16. At 16 px the Home table's six columns and the Logs table won't fit at 1024 px without dropping columns. Use 14 px, with 16 px for long-form text (README, file viewer) |

## Numbers and sources

- Static CSS census with per-file tables and file:line examples: [appendix-css-census.md](appendix-css-census.md). It includes the full list of the 52 pills with no `corner-shape`.
- DSH ownership with file:line references: [appendix-dsh-ownership.md](appendix-dsh-ownership.md).
- The raw per-screen measurement JSON and the scripts (`measure.mjs`, `census.py`) are in the session scratchpad `/private/tmp/claude-501/s/773017639400/scratchpad/audit/`. That folder is not durable.
- Coloured area per screen (saturation > 0.25): 0.0–0.4 % on every screen except Project › Stats 3.5 %, conversation Stats 2.9 % and History 0.9 %.

## Status: fixed on branch `design-spec` (2026-12-11)

All ten recommended changes are in, plus every finding in §1–§5 that the plugin owns. They were checked on a private side server (3098) with its own fixture, not on 3080.

The rendered measurements below cover the same 22 screens before and after (`scratchpad/audit/spec-shots.mjs`).

| Measure | Before | After |
|---|---|---|
| Spacing values not a multiple of 4 px | 2,603 of 6,525 | 408 of 6,163. All are inside DSH primitives: Button padding 10/14, Input wrap and input, kbd keys, Tag, Menu item. Two are screen-reader-only boxes |
| Text sizes | 12 / 12.5 / 13 / 13.5 / 11 / 11.5 px | 14 px body, 12 px meta, 18/600 titles. The 24–32 px sizes are stat figures. The 13 and 11 px that remain are DSH's Menu, kbd and Tooltip |
| Decorative background images (gradients, dot grid) | 11 | 0 (the Home hero's two were restored afterwards at the owner's request) |
| Radii below 8 px (besides dots and chart marks) | 4 px tags | none |
| Pills missing `corner-shape: round` | 52 | 0. The lint now catches `--lf-radius-pill` |

What changed, by area:
- **Foundation.**
  - The 4 px snap, the ×1.5 page tokens, the 8 px tag radius and the pill lint.
  - One accent: success and warning are neutral words, success has the blue dot, red is kept for errors, and there are no glows.
  - Agent lanes in the terminal are neutral.
- **Dialogs.** A title at 18/600 only. No tiles, purpose lines or hints that don't prevent an error.
- **Home and Store.**
  - The LayerFS × DSH hero card stays as it was (owner, 2026-12-11: rank 1 reverted), with Logs, Settings and Refresh in it.
  - Tables are unframed, one line per cell, 72 px rows, and row actions show on hover or focus.
  - PostgreSQL rows show the database name. Move to… is in the Store's ⋯ menu.
  - Stats is flat, with no frames or captions, and the accent marks Packed only.
- **Machines and terminal.**
  - Commands are lines of type, with no cards or rules.
  - Empty states are a title and one button.
  - Images has no footer. Copy, the Sandbox ⋯ and a clean Workspace's Commit show on hover.
- **Files, History, Logs, Trajectory.**
  - Files is one surface with plain tabs.
  - The History graph fits its height and has one unshadowed toolbar. Main and the selected Branch are in the accent, the other Branches grey.
  - Logs: the call detail is plain label and value pairs, "N hidden" is one toggle, callers show short ids, and the table is unframed.
  - Trajectory kind labels are plain text.

Still open:
- Geist, Reicon, the text colours (#181818 / #6A6A6A), the Menu submenu delays and safe triangle, and DSH's Button and Modal metrics. All of these belong to DSH ([Not recommended](#not-recommended) explains why they should not be done in the plugin).
