# CSS census: dsh-layerfs src/client (read-only static audit, 2026-12-11)

Scripts: /private/tmp/claude-501/s/773017639400/scratchpad/audit/census.py and lint_gap.py (re-runnable; nothing in the repo was changed).

## Totals

| category | count | note |
|---|---|---|
| Spacing literal px off the 4px grid | **1017** of 2323 literal px values, 42/53 files | 6px 337, 10px 233, 2px 163, 14px 86, 5px 40, 3px 36, 18px 24, 1px 23, 22px 20, 7px 14; gap 429, padding 338, margin* ~115 |
| Spacing tokens off-grid | 7 tokens | `--lfs-section-gap` clamp(22..32), `--lfs-content-gap` clamp(16..22), `--lfs-list-name-gap` 10, `--ov-panel-inset` 26, `--lfs-tap` 30, host `--dsh-sidebar-label-gap` 6, `--dsh-sidebar-paint-inset` 3 |
| calc/min/max/clamp in spacing | 47 | mostly safe-area and tree-indent (`var(--files-depth) * 14px`) |
| border-radius below 8px | 0 literal; **69 via tokens** | `--lf-radius-token` 4px x53, `--lf-radius-mark` 2px x16 |
| Pills / circles (policy) | **91** `--lf-radius-pill` (999px); **21** `50%` | no literal 999px |
| border-radius above 40px | 0 | |
| Decorative box-shadow | **24** | 23 via `--dsw-elevation-panel`(15)/`-soft`(6)/`-prominent`(1)/`--ov-shadow`(1, plus 1 undefined `--dsw-elevation-1`); 1 literal `projects/list.module.css:471` `0 1px 3px rgba(0,0,0,.08)` |
| Focus rings / spread-only (excluded) | 32 | + 4 hairline insets |
| Gradients | **13** | decorative: HomeHero radial accent wash `:20` + dot grid `:30`, skeleton shimmer `ui/skeleton.module.css:9`; functional: 4 repeating stripe fills (machines "unsplit"/unknown), 2 fade masks each in TabBar `:26-27` and HomeHero `:32-33`, trajectory accent bar `:437` and 0.5px track grid `:1087` |
| text-shadow / drop-shadow / backdrop-filter | 0 / 0 / 0 | 1 `filter: brightness(0.96)` |
| font-size 11-13.5px | **784** of ~860 font-size declarations | 12px 444, 13px 179, 12.5px 100, 11px 28, 13.5px 18, 11.5px 15; only 27 at 14px, 16 at 16px, 5 at 18px |
| font-weight off spec | 650 x1, 550 x1 (trajectory) | 500 x176, 400 x52, 600 x28, 700 x1 |
| Literal colours (outside var) | **89** in 6 files | 80 in ui/tones.module.css (status palette); 33 saturated |
| Text colour tokens | label-secondary 379 (#61666b), label-tertiary **366 (#81858c, lighter than #6A6A6A)**, label-primary 242 (#0f1115), caption 9 (#adb2b8) | plus tone fg 209, link/business blue 50 |
| Divider borders | **144** (border-top 90, border-bottom 53, border-block 1) | + 153 full-box 0.5/1px borders, 24 side borders |
| font-family | 116 | 106 `var(--dsw-font-s-14-font-family, inherit)`, 10 `inherit`; no custom faces |
| corner-shape | 60, all `round` | **52 pill blocks lack it; the lint misses them (section 9)** |
| Hover-reveal (opacity 0 -> 1) | 7 sites | section 8 |


## 1. Spacing (padding / margin / gap / inset / top/left/right/bottom)

- Literal px values in spacing declarations: **2323**; not a multiple of 4: **1017** across 42 files.
- rem/em spacing declarations: 0

### Off-grid values (value: count)
6px: 337, 10px: 233, 2px: 163, 14px: 86, 5px: 40, 3px: 36, 18px: 24, 1px: 23, 22px: 20, 7px: 14, 9px: 8, 42px: 5, 50px: 3, 46px: 3, 26px: 3, 7.5px: 3, 0.5px: 3, 11px: 3, 62px: 2, 17px: 2, 13px: 2, 78px: 1, 30px: 1, 34px: 1, 2.5px: 1

### Per property
| property | off-grid |
|---|---|
| gap | 429 |
| padding | 338 |
| margin | 62 |
| margin-top | 28 |
| row-gap | 18 |
| padding-bottom | 12 |
| margin-bottom | 11 |
| padding-top | 10 |
| padding-left | 10 |
| margin-left | 10 |
| bottom | 10 |
| padding-block | 10 |
| margin-right | 9 |
| column-gap | 8 |
| padding-inline-start | 8 |
| margin-inline-end | 7 |
| top | 7 |
| right | 7 |
| left | 5 |
| padding-right | 3 |
| margin-inline-start | 3 |
| margin-block | 3 |
| inset-inline-end | 3 |
| padding-inline | 2 |
| padding-inline-end | 2 |
| margin-inline | 2 |

### Top files (off-grid literal px in spacing)
| file | off-grid | by property |
|---|---|---|
| machines/machines.module.css | 173 | gap 88, padding 34, margin 18, padding-left 7, margin-top 5, margin-bottom 5 |
| machines/terminal.module.css | 72 | padding 32, gap 31, margin 2, row-gap 2, bottom 1, margin-bottom 1 |
| storage/Storage.module.css | 70 | gap 35, padding 24, margin 3, row-gap 2, margin-right 1, margin-left 1 |
| files/Files.module.css | 57 | padding 29, gap 22, margin 2, padding-right 1, margin-left 1, padding-top 1 |
| projects/setup/dialog.module.css | 51 | padding 22, gap 19, margin 3, right 2, margin-top 2, padding-bottom 1 |
| views/trajectory.module.css | 44 | padding 18, gap 13, margin 3, margin-left 2, padding-bottom 1, top 1 |
| doctor/DoctorPage.module.css | 41 | padding 18, gap 11, margin 5, margin-top 3, margin-bottom 1, padding-bottom 1 |
| storage/StoreRows.module.css | 40 | gap 13, padding 8, padding-inline-start 3, inset-inline-end 3, bottom 3, margin 3 |
| files/History.module.css | 38 | padding 13, gap 9, top 4, margin 4, bottom 3, right 2 |
| ui/peek.module.css | 34 | gap 19, padding 10, padding-top 2, left 1, margin 1, padding-block 1 |
| storage/HomeHero.module.css | 33 | gap 15, padding 10, margin 2, margin-top 2, bottom 1, padding-bottom 1 |
| storage/Nav.module.css | 30 | padding 15, gap 8, margin-inline-end 2, top 2, right 2, margin 1 |
| logs/logs.module.css | 28 | gap 12, padding 10, padding-bottom 2, margin-inline-start 1, margin-inline-end 1, margin-top 1 |
| machines/sandbox-list.module.css | 26 | gap 14, padding 5, margin-top 2, padding-block 1, margin-left 1, column-gap 1 |
| storage/StorePage.module.css | 26 | gap 14, padding 6, padding-block 2, margin 1, padding-inline-start 1, column-gap 1 |

All files with any: 42. Remaining files: ui/ui.module.css 26, machines/inspect-files.module.css 23, views/sandbox.module.css 21, storage/ProjectTable.module.css 19, ui/dialog.module.css 16, exports/ExportDialog.module.css 15, projects/list.module.css 14, storage/StorageVisuals.module.css 14, storage/PgDialogs.module.css 13, storage/MachineStores.module.css 12, machines/log.module.css 11, setup/setup.module.css 8, ui/command-block.module.css 7, doctor/Doctor.module.css 6, projects/workspaces.module.css 6, exports/Export.module.css 5, projects/manage.module.css 5, ui/TabBar.module.css 5, hero/hero.module.css 4, storage/HomeCards.module.css 4, ui/skeleton.module.css 4, views/views.module.css 4, files/States.module.css 3, storage/PgPanels.module.css 3, storage/UpgradePanel.module.css 3, storage/Signal.module.css 2, picker/picker.module.css 1

### Examples
- 6px: `doctor/DoctorPage.module.css:119` `.homeItem` -> `margin-bottom: 6px`
- 10px: `files/Files.module.css:287` `.treeBelow` -> `gap: 4px 10px`
- 2px: `machines/machines.module.css:45` `.inUseList` -> `gap: 2px 12px`
- 14px: `machines/terminal.module.css:440` `.statusBar` -> `gap: 14px`
- 5px: `storage/Storage.module.css:1460` `.projectMetaStore` -> `gap: 5px`
- 3px: `projects/setup/dialog.module.css:1184` `.sectionNote > svg` -> `margin-top: 3px`

### Tokens used in spacing (resolved)
| token | uses | source | definition | resolved | on 4px grid? |
|---|---|---|---|---|---|
| `--lfs-gap-control` | 19 | plugin:ui/responsive.css | `4px` | `4px` | yes |
| `--lfs-safe-bottom` | 15 | plugin:ui/responsive.css | `env(safe-area-inset-bottom, 0px)` | `env(safe-area-inset-bottom, 0px)` | yes |
| `--lfs-section-gap` | 12 | plugin:ui/ui.module.css | `clamp(22px, 2.5vw, 32px)` | `clamp(22px, 2.5vw, 32px)` | NO |
| `--lfs-card-padding` | 12 | plugin:ui/ui.module.css | `16px` | `16px` | yes |
| `--lfs-list-inset` | 9 | plugin:ui/ui.module.css | `16px` | `16px` | yes |
| `--dsh-sidebar-row-padding` | 7 | - | `(undefined)` | `?` | n/a |
| `--lfs-page-top-inset` | 6 | plugin:storage/StorePage.module.css | `0px` | `0px` | yes |
| `--files-depth` | 4 | plugin:files/Files.module.css | `0` | `0` | n/a |
| `--lfs-safe-right` | 4 | plugin:ui/responsive.css | `env(safe-area-inset-right, 0px)` | `env(safe-area-inset-right, 0px)` | yes |
| `--lfs-safe-left` | 4 | plugin:ui/responsive.css | `env(safe-area-inset-left, 0px)` | `env(safe-area-inset-left, 0px)` | yes |
| `--lfs-list-column-gap` | 4 | plugin:ui/ui.module.css | `20px` | `20px` | yes |
| `--lfs-frame-inset` | 4 | plugin:views/trajectory.module.css | `clamp(12px, 2vw, 24px)` | `clamp(12px, 2vw, 24px)` | yes |
| `--lfs-space-4` | 3 | plugin:ui/responsive.css | `16px` | `16px` | yes |
| `--lfs-inset-control` | 3 | plugin:ui/responsive.css | `12px` | `12px` | yes |
| `--lfs-list-name-gap` | 3 | plugin:ui/ui.module.css | `10px` | `10px` | NO |
| `--dsh-sidebar-label-gap` | 3 | - | `(undefined)` | `?` | n/a |
| `--traj-kind` | 3 | plugin:views/trajectory.module.css | `84px` | `84px` | yes |
| `--files-gutter` | 2 | plugin:machines/inspect-files.module.css | `12px` | `12px` | yes |
| `--dsh-frame-top-clearance` | 2 | - | `(undefined)` | `?` | n/a |
| `--lfs-page-tabs-inset` | 2 | plugin:ui/ui.module.css | `clamp(8px, 1vw, 12px)` | `clamp(8px, 1vw, 12px)` | yes |
| `--nav-search-gap` | 2 | plugin:storage/Nav.module.css | `20px` | `20px` | yes |
| `--lfs-frame-inline` | 2 | plugin:views/views.module.css | `20px` | `20px` | yes |
| `--lfs-tap` | 1 | plugin:ui/responsive.css | `30px` | `30px` | NO |
| `--lfs-list-icon` | 1 | plugin:ui/ui.module.css | `20px` | `20px` | yes |
| `--dsh-sidebar-paint-inset` | 1 | - | `(undefined)` | `?` | n/a |
| `--hidden` | 1 | plugin:projects/list.module.css | `53px` | `53px` | NO |
| `--lfs-opening-y` | 1 | - | `(undefined)` | `?` | n/a |
| `--lfs-opening-x` | 1 | - | `(undefined)` | `?` | n/a |
| `--dsh-sidebar-inline-padding` | 1 | - | `(undefined)` | `?` | n/a |
| `--ov-tab-gap` | 1 | plugin:storage/HomeOverview.module.css | `12px` | `12px` | yes |
| `--ov-panel-inset` | 1 | plugin:storage/HomeOverview.module.css | `26px` | `26px` | NO |
| `--lfs-page-inset` | 1 | plugin:ui/ui.module.css | `clamp(20px, 2.5vw, 32px)` | `clamp(20px, 2.5vw, 32px)` | yes |
| `--lfs-content-gap` | 1 | plugin:ui/ui.module.css | `clamp(16px, 1.75vw, 22px)` | `clamp(16px, 1.75vw, 22px)` | NO |

### calc()/min()/max()/clamp() in spacing (47)
| expression | count | first at |
|---|---|---|
| `10px 16px calc(10px + var(--lfs-safe-bottom, 0px))` | 2 | exports/ExportDialog.module.css:254 (padding) |
| `calc(8px + var(--lfs-safe-bottom, 0px))` | 2 | files/History.module.css:980 (bottom) |
| `max(16px, var(--lfs-safe-bottom, 0px))` | 2 | machines/machines.module.css:4563 (padding-bottom) |
| `calc(12px + var(--lfs-safe-bottom, 0px))` | 2 | projects/setup/dialog.module.css:951 (padding-bottom) |
| `2px 0 2px calc(var(--traj-kind) + 8px)` | 2 | views/trajectory.module.css:494 (padding) |
| `max(10px, env(safe-area-inset-top, 0px)) 16px 6px` | 1 | exports/ExportDialog.module.css:238 (padding) |
| `4px 8px 4px calc(6px + var(--files-depth) * 14px)` | 1 | files/Files.module.css:174 (padding) |
| `0 8px 6px calc(46px + var(--files-depth) * 14px)` | 1 | files/Files.module.css:288 (padding) |
| `6px 8px 6px calc(26px + var(--files-depth) * 14px)` | 1 | files/Files.module.css:318 (padding) |
| `4px 8px 4px calc(26px + var(--files-depth) * 14px)` | 1 | files/Files.module.css:332 (padding) |
| `10px max(10px, var(--lfs-safe-right, 0px)) 8px max(10px, var(--lfs-safe-left, 0px))` | 1 | files/Files.module.css:963 (padding) |
| `max(6px, var(--lfs-gap-control, 6px))` | 1 | files/History.module.css:428 (gap) |
| `calc(var(--lfs-tap, 44px) + 14px)` | 1 | files/History.module.css:969 (bottom) |
| `max(8px, var(--lfs-safe-right, 0px))` | 1 | files/History.module.css:979 (right) |
| `max(8px, var(--lfs-safe-left, 0px))` | 1 | files/History.module.css:981 (left) |
| `var(--lfs-section-gap) 24px calc(var(--lfs-section-gap) + var(--lfs-safe-bottom))` | 1 | logs/logs.module.css:438 (padding) |
| `16px 16px calc(20px + var(--lfs-safe-bottom))` | 1 | logs/logs.module.css:626 (padding) |
| `calc(var(--lfs-page-top-inset, 28px) + var(--dsh-frame-top-clearance, 0px))` | 1 | machines/log.module.css:220 (margin-top) |
| `8px clamp(12px, 1.7vw, 24px)` | 1 | machines/machines.module.css:276 (gap) |
| `calc(20px - var(--lfs-section-gap))` | 1 | machines/machines.module.css:3922 (margin-top) |
| `calc(var(--lfs-list-icon) + var(--lfs-list-name-gap))` | 1 | machines/machines.module.css:4692 (padding-inline-start) |
| `calc(4px - var(--lfs-section-gap))` | 1 | machines/machines.module.css:4962 (margin-bottom) |
| `calc(16px - var(--lfs-section-gap))` | 1 | machines/machines.module.css:4963 (margin-bottom) |
| `calc(100% + 6px)` | 1 | machines/terminal.module.css:331 (bottom) |
| `calc(100% + 8px)` | 1 | machines/terminal.module.css:389 (bottom) |
| `0 0 0 calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px))` | 1 | projects/list.module.css:43 (padding) |
| `calc(-1 * var(--hidden))` | 1 | projects/list.module.css:170 (margin-inline-start) |
| `4px 8px 6px calc(var(--dsh-sidebar-row-padding, 12px) + 16px + var(--dsh-sidebar-label-gap, 6px))` | 1 | projects/list.module.css:367 (padding) |
| `0 8px 6px calc(var(--dsh-sidebar-row-padding, 12px) + 16px + var(--dsh-sidebar-label-gap, 6px))` | 1 | projects/list.module.css:386 (padding) |
| `calc(var(--dsh-sidebar-inline-padding, 8px) + 1px)` | 1 | projects/workspaces.module.css:123 (padding-right) |
| `calc(var(--lfs-gap-control, 8px) + 0.5px)` | 1 | storage/HomeHero.module.css:671 (row-gap) |
| `calc(var(--ov-panel-inset) - var(--lfs-section-gap))` | 1 | storage/HomeOverview.module.css:71 (margin-block-start) |
| `14px 24px calc(16px + var(--lfs-safe-bottom, 0px))` | 1 | ui/dialog.module.css:184 (padding) |
| `12px 18px calc(14px + var(--lfs-safe-bottom, 0px))` | 1 | ui/dialog.module.css:215 (padding) |
| `24px clamp(16px, 2vw, 24px)` | 1 | ui/peek.module.css:597 (padding) |
| `calc(var(--lfs-page-top-inset) + var(--dsh-frame-top-clearance, 0px))` | 1 | ui/ui.module.css:133 (padding-top) |
| `var(--lfs-section-gap, clamp(22px, 2.5vw, 32px))` | 1 | views/trajectory.module.css:12 (gap) |
| `var(--lfs-frame-inset) max(var(--lfs-frame-inset), var(--lfs-safe-right, 0px)) calc(var(--lfs-frame-inset) + v` | 1 | views/trajectory.module.css:15 (padding) |
| `4px 12px 10px calc(var(--traj-kind) + 8px)` | 1 | views/trajectory.module.css:737 (padding) |
| `10px 14px calc(16px + var(--lfs-safe-bottom, 0px))` | 1 | views/trajectory.module.css:973 (padding) |
| `calc((100% - 16px) / 2)` | 1 | views/trajectory.module.css:1086 (left) |
| `12px max(var(--lfs-frame-inline), var(--lfs-safe-right, 0px)) calc(8px + var(--lfs-safe-bottom, 0px)) max(var(` | 1 | views/views.module.css:19 (padding) |

## 2. border-radius

- Literal: below 8px: **0**; 999px+ pills: **0**; percentage (50%/100%) circles: **21**; above 40 (non-pill): **0**; literal 8-40: 0.
- Literal radius values: 50%: 21

### Radius tokens (uses in border-radius declarations, resolved)
| token | uses | definition | resolved | class |
|---|---|---|---|---|
| `--lf-radius-control` | 159 | `var(--dsw-radius-sm)` | `8px` | 8-40 |
| `--lf-radius-pill` | 91 | `999px` | `999px` | pill |
| `--lf-radius-card` | 54 | `var(--dsw-radius-xl)` | `20px` | 8-40 |
| `--lf-radius-token` | 53 | `var(--dsw-radius-xs)` | `4px` | <8 |
| `--lf-radius-mark` | 16 | `2px` | `2px` | <8 |
| `--lf-radius-field` | 7 | `var(--dsw-radius-md)` | `12px` | 8-40 |
| `--lf-radius-float` | 5 | `var(--dsw-radius-lg)` | `16px` | 8-40 |
| `--lf-radius-panel` | 1 | `var(--dsw-radius-panel)` | `28px` | 8-40 |

### Top files (literal + token-resolved; (tok) = via var())
| file | <8 lit | <8 tok | pill lit | pill tok | % circle | >40 |
|---|---|---|---|---|---|---|
| machines/machines.module.css | 0 | 11 | 0 | 20 | 2 | 0 |
| storage/StorePage.module.css | 0 | 6 | 0 | 7 | 2 | 0 |
| machines/terminal.module.css | 0 | 3 | 0 | 9 | 1 | 0 |
| storage/Storage.module.css | 0 | 6 | 0 | 5 | 1 | 0 |
| views/trajectory.module.css | 0 | 6 | 0 | 6 | 0 | 0 |
| machines/inspect-files.module.css | 0 | 6 | 0 | 2 | 0 | 0 |
| projects/setup/dialog.module.css | 0 | 2 | 0 | 3 | 3 | 0 |
| ui/ui.module.css | 0 | 3 | 0 | 3 | 1 | 0 |
| files/History.module.css | 0 | 5 | 0 | 0 | 1 | 0 |
| storage/Nav.module.css | 0 | 0 | 0 | 5 | 1 | 0 |
| storage/StorageVisuals.module.css | 0 | 3 | 0 | 2 | 1 | 0 |
| storage/StoreRows.module.css | 0 | 4 | 0 | 0 | 1 | 0 |
| ui/peek.module.css | 0 | 1 | 0 | 4 | 0 | 0 |
| views/sandbox.module.css | 0 | 0 | 0 | 3 | 2 | 0 |
| storage/HomeHero.module.css | 0 | 0 | 0 | 4 | 0 | 0 |

### Below 8px (literal): examples

### 999px pills (literal): examples

### 50%/100% circles: examples
- `doctor/Doctor.module.css:23` `.dot` -> `border-radius: 50%`
- `doctor/DoctorPage.module.css:46` `.dot` -> `border-radius: 50%`
- `files/History.module.css:862` `.legendMerge` -> `border-radius: 50%`
- `machines/machines.module.css:3499` `.socketRadio` -> `border-radius: 50%`
- `machines/machines.module.css:4456` `.spSteps li::before` -> `border-radius: 50%`

### Above 40px: examples

Token-resolved: radius declarations resolving below 8px via var(): **69**; resolving to a 999px pill via var(): **91**.

## 3. Shadows, gradients, filters

- box-shadow decorative (blur/offset, incl. elevation tokens): **24**
- box-shadow focus rings / spread-only `0 0 0 Npx` (excluded): **32**; hairline insets (excluded): **4**; `none`: 2
- gradients (any property, incl. background shorthand and mask): **13**
- text-shadow: **0**; filter: drop-shadow: **0**; backdrop-filter: **0**; other filter (blur/saturate/grayscale…): 1
- shadow tokens: `--dsw-alias-state-business-primary` 17, `--dsw-elevation-panel` 15, `--dsw-elevation-soft` 6, `--dsw-alias-border-l2` 3, `--dsw-alias-border-l3` 3, `--dsw-alias-border-l4` 2, `--dsw-alias-label-tertiary` 2, `--dsw-alias-bg-layer-2` 2, `--dsw-alias-settings-card-fill` 1, `--lf-tone-warning-dot` 1, `--dsw-alias-settings-card-stroke` 1, `--dsw-elevation-1` 1, `--ov-shadow` 1, `--lf-tone-warning-halo` 1, `--lf-tone-danger-halo` 1, `--halo` 1, `--dsw-elevation-prominent` 1, `--dsw-alias-border-l1` 1
  - `--dsw-elevation-panel` = `var(--dsw-elevation-stroke), 0 3px 8px 0 #00000008, 0 0 16px 0 #00000005`
  - `--dsw-elevation-soft` = `var(--dsw-elevation-stroke), 0 4px 16px 0 #00000008, 0 0 24px 0 #00000008`
  - `--dsw-elevation-prominent` = `var(--dsw-elevation-stroke), 0 3px 8px 0 #0000000a, 0 0 20px 0 #0000000d`
  - `--dsw-elevation-1` = (no definition found)

### Top files
| file | shadow | shadow(tok) | gradient | text-shadow | drop-shadow | backdrop |
|---|---|---|---|---|---|---|
| machines/machines.module.css | 0 | 1 | 4 | 0 | 0 | 0 |
| machines/terminal.module.css | 0 | 5 | 0 | 0 | 0 | 0 |
| files/History.module.css | 0 | 4 | 0 | 0 | 0 | 0 |
| storage/HomeHero.module.css | 0 | 0 | 4 | 0 | 0 | 0 |
| views/trajectory.module.css | 0 | 2 | 2 | 0 | 0 | 0 |
| storage/StoreRows.module.css | 0 | 2 | 0 | 0 | 0 | 0 |
| ui/TabBar.module.css | 0 | 0 | 2 | 0 | 0 | 0 |
| exports/Export.module.css | 0 | 1 | 0 | 0 | 0 | 0 |
| logs/logs.module.css | 0 | 1 | 0 | 0 | 0 | 0 |
| machines/inspect-files.module.css | 0 | 1 | 0 | 0 | 0 | 0 |
| machines/log.module.css | 0 | 1 | 0 | 0 | 0 | 0 |
| projects/list.module.css | 1 | 0 | 0 | 0 | 0 | 0 |
| projects/setup/dialog.module.css | 0 | 1 | 0 | 0 | 0 | 0 |
| setup/setup.module.css | 0 | 1 | 0 | 0 | 0 | 0 |
| storage/MachineStores.module.css | 0 | 1 | 0 | 0 | 0 | 0 |

### Decorative box-shadow: examples (24)
- `exports/Export.module.css:267` `.chip` -> `box-shadow: var(--dsw-elevation-panel)`
- `files/History.module.css:378` `.tip` -> `box-shadow: var(--dsw-elevation-panel)`
- `files/History.module.css:462` `.mapControls` -> `box-shadow: var(--dsw-elevation-panel)`
- `files/History.module.css:530` `.finder` -> `box-shadow: var(--dsw-elevation-panel)`
- `files/History.module.css:662` `.detail` -> `box-shadow: var(--dsw-elevation-panel)`

### Gradients: examples (13)
- `machines/machines.module.css:1528` `.spaceSeg[data-part='unsplit']` -> `background: repeating-linear-gradient(135deg, var(--dsw-alias-border-l3) 0 3px, transparent 3px 6px)`
- `machines/machines.module.css:2461` `.sdSeg[data-part='unsplit']` -> `background: repeating-linear-gradient(135deg, var(--dsw-alias-border-l3) 0 3px, transparent 3px 6px)`
- `machines/machines.module.css:4200` `.stripMini[data-unknown]` -> `background: repeating-linear-gradient(
    90deg,
    var(--dsw-alias-border-l3) 0 4px,
    transparent 4px 8px
  )`
- `machines/machines.module.css:4308` `.mSpaceSeg[data-part='unsplit']` -> `background: repeating-linear-gradient(135deg, var(--dsw-alias-border-l3) 0 3px, transparent 3px 6px)`
- `storage/HomeHero.module.css:19` `.hero` -> `background: radial-gradient(60% 140% at 100% 0%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 70%),
    var(--dsw-alias-settings-card`

### text-shadow: examples (0)

### drop-shadow: examples (0)

### backdrop-filter: examples (0)

### Focus rings / spread-only (excluded): examples (32)
- `doctor/DoctorPage.module.css:127` `.homeItem[aria-current='page']` -> `box-shadow: 0 0 0 0.5px var(--dsw-alias-border-l4)`
- `machines/machines.module.css:1513` `.spaceBar` -> `box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l2)`
- `machines/machines.module.css:1555` `.spaceSwatch[data-part='free']` -> `box-shadow: inset 0 0 0 0.5px var(--dsw-alias-label-tertiary)`
- `machines/machines.module.css:2420` `.sdBar` -> `box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l2)`
- `machines/machines.module.css:2466` `.ovKey[data-part='free']` -> `box-shadow: inset 0 0 0 0.5px var(--dsw-alias-label-tertiary)`

### Hairline insets (excluded): examples (4)
- `machines/machines.module.css:2666` `.imgDiskBar > span + span` -> `box-shadow: inset 1px 0 0 var(--dsw-alias-settings-card-fill)`
- `views/sandbox.module.css:359` `.splitPane[data-on]` -> `box-shadow: inset 0 2px 0 var(--dsw-alias-state-business-primary)`
- `views/sandbox.module.css:364` `.item[data-in-split]` -> `box-shadow: inset 2px 0 0 var(--dsw-alias-state-business-primary)`
- `views/trajectory.module.css:1088` `.track + .track` -> `box-shadow: inset 0 0.5px var(--dsw-alias-border-l1)`

### Other filters: examples (1)
- `machines/terminal.module.css:1152` `.ideChanged:hover` -> `filter: brightness(0.96)`

## 4. Typography

### font-size values (literal px; "(tok)" = resolved from var())
| value | count |
|---|---|
| 12 | 441 |
| 13 | 171 |
| 12.5 | 100 |
| 14 | 27 |
| 11 | 24 |
| 13.5 | 18 |
| 16 | 16 |
| 11.5 | 15 |
| 13 (font shorthand) | 8 |
| 15 | 7 |
| 20 | 5 |
| 18 | 5 |
| 11 (font shorthand) | 4 |
| 24 | 3 |
| 12 (font shorthand) | 3 |
| other:inherit | 2 |
| 10 | 2 |
| other:clamp(24px, 2.4vw, 28px) | 1 |
| 14.5 | 1 |
| 22 | 1 |
| 28 | 1 |
| 26 | 1 |
| 9 | 1 |
| 10.5 | 1 |

font-size tokens: 

`font:` shorthand values: `inherit` x110; `var(--dsw-font-xs-13)` x7; `11px/17px var(--dsw-font-s-14-font-family, inherit)` x3; `var(--dsw-font-xxs-12)` x2; `12px/18px var(--dsw-font-s-14-font-family, inherit)` x1; `11px/16px var(--dsw-font-s-14-font-family, inherit)` x1; `var(--dsw-font-xs-strong-13)` x1

### Small sizes 11-13.5px per file (total 784; spec body is 14-16, titles 18)
| file | 11 | 11.5 | 12 | 12.5 | 13 | 13.5 | total |
|---|---|---|---|---|---|---|---|
| machines/machines.module.css | 0 | 4 | 70 | 31 | 47 | 2 | 154 |
| storage/Storage.module.css | 1 | 0 | 35 | 11 | 27 | 7 | 81 |
| machines/terminal.module.css | 8 | 0 | 35 | 4 | 5 | 0 | 52 |
| projects/setup/dialog.module.css | 2 | 0 | 32 | 0 | 8 | 0 | 42 |
| views/trajectory.module.css | 3 | 1 | 16 | 3 | 10 | 0 | 33 |
| logs/logs.module.css | 3 | 0 | 21 | 0 | 8 | 0 | 32 |
| files/History.module.css | 0 | 1 | 22 | 5 | 1 | 0 | 29 |
| files/Files.module.css | 0 | 0 | 18 | 7 | 1 | 0 | 26 |
| storage/StorePage.module.css | 2 | 0 | 18 | 0 | 5 | 0 | 25 |
| ui/ui.module.css | 0 | 1 | 9 | 3 | 12 | 0 | 25 |
| setup/setup.module.css | 0 | 0 | 18 | 1 | 3 | 0 | 22 |
| doctor/DoctorPage.module.css | 0 | 0 | 6 | 8 | 5 | 1 | 20 |
| ui/peek.module.css | 0 | 1 | 9 | 4 | 5 | 0 | 19 |
| storage/StorageVisuals.module.css | 0 | 0 | 17 | 0 | 1 | 0 | 18 |
| storage/Nav.module.css | 0 | 2 | 7 | 3 | 2 | 3 | 17 |
| storage/ProjectTable.module.css | 0 | 0 | 10 | 3 | 2 | 1 | 16 |
| storage/StoreRows.module.css | 0 | 0 | 8 | 5 | 2 | 1 | 16 |
| views/sandbox.module.css | 0 | 0 | 13 | 0 | 3 | 0 | 16 |
| machines/inspect-files.module.css | 3 | 0 | 8 | 3 | 1 | 0 | 15 |
| storage/PgDialogs.module.css | 0 | 2 | 7 | 3 | 3 | 0 | 15 |
| storage/HomeHero.module.css | 0 | 1 | 4 | 1 | 6 | 1 | 13 |
| machines/sandbox-list.module.css | 1 | 1 | 6 | 1 | 1 | 1 | 11 |
| projects/list.module.css | 2 | 0 | 9 | 0 | 0 | 0 | 11 |
| exports/Export.module.css | 1 | 0 | 7 | 0 | 1 | 0 | 9 |
| exports/ExportDialog.module.css | 0 | 0 | 5 | 0 | 2 | 0 | 7 |
| machines/log.module.css | 0 | 0 | 7 | 0 | 0 | 0 | 7 |
| picker/picker.module.css | 0 | 0 | 5 | 0 | 2 | 0 | 7 |
| hero/hero.module.css | 0 | 0 | 4 | 0 | 2 | 0 | 6 |
| projects/manage.module.css | 2 | 0 | 3 | 0 | 1 | 0 | 6 |
| files/States.module.css | 0 | 1 | 0 | 1 | 3 | 0 | 5 |
| storage/MachineStores.module.css | 0 | 0 | 2 | 1 | 2 | 0 | 5 |
| storage/HomeCards.module.css | 0 | 0 | 1 | 1 | 2 | 0 | 4 |
| ui/command-block.module.css | 0 | 0 | 4 | 0 | 0 | 0 | 4 |
| views/views.module.css | 0 | 0 | 2 | 0 | 1 | 0 | 3 |
| doctor/Doctor.module.css | 0 | 0 | 1 | 0 | 1 | 0 | 2 |
| projects/workspaces.module.css | 0 | 0 | 1 | 0 | 1 | 0 | 2 |
| storage/UpgradePanel.module.css | 0 | 0 | 1 | 0 | 1 | 0 | 2 |
| ui/TabBar.module.css | 0 | 0 | 1 | 0 | 0 | 1 | 2 |
| ui/dialog.module.css | 0 | 0 | 1 | 0 | 1 | 0 | 2 |
| storage/HomeOverview.module.css | 0 | 0 | 0 | 0 | 1 | 0 | 1 |
| storage/PgPanels.module.css | 0 | 0 | 0 | 1 | 0 | 0 | 1 |
| storage/Signal.module.css | 0 | 0 | 1 | 0 | 0 | 0 | 1 |

Examples:
- 11px: `exports/Export.module.css:268` `.chip` (`11px`)
- 11.5px: `files/History.module.css:386` `.tip b` (`11.5px`)
- 12px: `doctor/Doctor.module.css:48` `.where` (`12px`)
- 12.5px: `doctor/DoctorPage.module.css:37` `.mono, .root code` (`12.5px`)
- 13px: `doctor/Doctor.module.css:10` `.bar` (`13px`)
- 13.5px: `doctor/DoctorPage.module.css:268` `.msg` (`13.5px`)

### font-weight values (resolved)
| value | count |
|---|---|
| 500 | 176 |
| 400 | 38 |
| 600 | 28 |
| 400 (font shorthand) | 14 |
| 650 | 1 |
| 550 | 1 |
| 700 | 1 |
| 500 (font shorthand) | 1 |

font-weight examples outside 400/500/600/700:
- `650`: `views/trajectory.module.css:521` `.kind`
- `550`: `views/trajectory.module.css:1109` `.delta_added, .delta_removed, .delta_changed`

## 5. Colours

- Literal colour values outside var() (any property, incl. custom-property definitions): **89** in 6 files; colour literals used only as var() fallbacks: 8.
- Saturated/neon-looking literals (HSL s>0.5, chroma>0.3, or oklch C>0.1): **33**

### Literal colours per file (top 15)
| file | literal colours | saturated |
|---|---|---|
| ui/tones.module.css | 80 | 30 |
| ui/TabBar.module.css | 4 | 0 |
| ui/brand.module.css | 2 | 2 |
| machines/terminal.module.css | 1 | 0 |
| projects/list.module.css | 1 | 0 |
| storage/HomeHero.module.css | 1 | 1 |

Most frequent literal colours: `#fff` 10, `#000` 5, `#6fc884` 3, `#f5ad53` 3, `#de635d` 3, `#6796ee` 3, `#82878c` 3, `rgba(0, 0, 0, 0.08)` 1, `#4d6bfe` 1, `#93b1e0` 1, `#2f5bb5` 1, `#2e6e3f` 1, `#45a465` 1, `#eff9f0` 1, `#c5e2ca` 1, `#2e8046` 1, `#29733f` 1, `#884f0f` 1, `#cd801c` 1, `#fff5e1` 1, `#f2d5a5` 1, `#985e00` 1, `#895500` 1, `#a52e2e` 1, `#bd3d3b` 1

### Saturated literal examples
- `#4D6BFE` `storage/HomeHero.module.css:90` `.lockup` (--dsh-ink)
- `#93B1E0` `ui/brand.module.css:4` `:global(body)` (--lfs-light)
- `#2F5BB5` `ui/brand.module.css:5` `:global(body)` (--lfs-dark)
- `#884f0f` `ui/tones.module.css:19` `:global(body)` (--lf-tone-warning-fg)
- `#cd801c` `ui/tones.module.css:20` `:global(body)` (--lf-tone-warning-dot)
- `#f2d5a5` `ui/tones.module.css:22` `:global(body)` (--lf-tone-warning-border)
- `#985e00` `ui/tones.module.css:23` `:global(body)` (--lf-tone-warning-solid)
- `#895500` `ui/tones.module.css:24` `:global(body)` (--lf-tone-warning-solid-hover)
- `#f5ad53` `ui/tones.module.css:26` `:global(body)` (--lf-tone-warning-dot-inverse)
- `#a52e2e` `ui/tones.module.css:30` `:global(body)` (--lf-tone-danger-fg)
- `#bd3d3b` `ui/tones.module.css:31` `:global(body)` (--lf-tone-danger-dot)
- `#bc3737` `ui/tones.module.css:34` `:global(body)` (--lf-tone-danger-solid)

### Text `color:` declarations by token (light-mode resolved value)
Spec text colours: #181818 (primary) / #6A6A6A (secondary).
| token | uses | resolved (light) |
|---|---|---|
| `--dsw-alias-label-secondary` | 379 | `#61666b` |
| `--dsw-alias-label-tertiary` | 366 | `#81858c` |
| `--dsw-alias-label-primary` | 242 | `#0f1115` |
| `--lf-tone-danger-fg` | 93 | `#a52e2e` |
| `--lf-tone-warning-fg` | 66 | `#884f0f` |
| `--lf-tone-success-fg` | 29 | `#2e6e3f` |
| `--dsw-alias-link` | 25 | `#4176e6` |
| `--dsw-alias-state-business-primary` | 25 | `#4176e6` |
| `--lf-tone-info-fg` | 12 | `#2c5ab2` |
| `--dsw-alias-label-caption` | 9 | `#adb2b8` |
| `--lf-tone-neutral-fg` | 9 | `#5b5f66` |
| `--ov-ink-primary` | 8 | `#0f1115` |
| `--dsw-alias-label-primary-inverted` | 4 | `#fff` |
| `--ov-ink-secondary` | 4 | `#61666b` |
| `--dsw-static-deepseek-600` | 3 | `#4868b2` |
| `--lf-tone-success-dot` | 2 | `#45a465` |
| `--lane` | 2 | `<--lane?>` |
| `--callout-accent` | 2 | `#a52e2e` |
| `--traj-model` | 2 | `color-mix(in srgb, #4176e6 60%, #bd3d3b)` |
| `--lf-tone-warning-on-solid` | 1 | `#fff` |
| `--img-hue` | 1 | `#4176e6` |
| `--dsw-alias-border-l4` | 1 | `#00000029` |
| `--lfs-ink` | 1 | `color-mix(in oklab, #2F5BB5 82%, #0f1115)` |
| `--dsh-ink` | 1 | `#4D6BFE` |
| `--storage-stored-ink` | 1 | `#7c3aed` |
| `--chip-fg` | 1 | `#61666b` |
| `--lf-tone-warning-dot` | 1 | `#cd801c` |
| `--lf-tone-danger-dot` | 1 | `#bd3d3b` |
| `--lf-tone-info-dot` | 1 | `#4174d6` |
| `--lf-tone-neutral-dot` | 1 | `#8e9398` |
| `--dsw-alias-label-dimmed` | 1 | `#e1e5ee` |
| `--lf-tone-danger-on-solid` | 1 | `#fff` |

### Text `color:` without a var (24)
| value | count |
|---|---|
| `inherit` | 23 |
| `currentColor` | 1 |

Examples of literal text colours:

## 6. Borders used as dividers

Totals: border 1px (full box): **153**, border-top: **90**, border-bottom: **53**, border-left/right/inline: **24**, border-block: **1**

| file | border-top | border-bottom | block-start/end | inset hairline | border-left/right | full 1px border |
|---|---|---|---|---|---|---|
| machines/machines.module.css | 26 | 5 | 0 | 0 | 3 | 24 |
| storage/Storage.module.css | 16 | 3 | 1 | 0 | 2 | 12 |
| views/trajectory.module.css | 1 | 10 | 0 | 0 | 3 | 9 |
| machines/terminal.module.css | 4 | 6 | 0 | 0 | 2 | 13 |
| files/Files.module.css | 2 | 5 | 0 | 0 | 5 | 4 |
| setup/setup.module.css | 6 | 0 | 0 | 0 | 0 | 9 |
| logs/logs.module.css | 3 | 2 | 0 | 0 | 0 | 6 |
| machines/sandbox-list.module.css | 0 | 5 | 0 | 0 | 0 | 3 |
| files/History.module.css | 3 | 1 | 0 | 0 | 4 | 3 |
| projects/setup/dialog.module.css | 2 | 2 | 0 | 0 | 0 | 14 |
| storage/StorePage.module.css | 3 | 1 | 0 | 0 | 0 | 3 |
| storage/StoreRows.module.css | 3 | 1 | 0 | 0 | 0 | 2 |
| views/sandbox.module.css | 2 | 2 | 0 | 0 | 5 | 5 |
| doctor/DoctorPage.module.css | 2 | 1 | 0 | 0 | 0 | 3 |
| machines/inspect-files.module.css | 1 | 2 | 0 | 0 | 0 | 2 |

Examples:
- `doctor/DoctorPage.module.css:177` `.head` -> `border-bottom: 0.5px solid var(--dsw-alias-border-l2)`
- `doctor/DoctorPage.module.css:216` `.rowWrap + .rowWrap .row` -> `border-top: 0.5px solid var(--dsw-alias-border-l2)`
- `doctor/DoctorPage.module.css:304` `.problem + .problem` -> `border-top: 0.5px solid var(--dsw-alias-border-l2)`
- `exports/Export.module.css:207` `.inline` -> `border-top: 0.5px solid var(--dsw-alias-border-l2)`
- `files/Files.module.css:81` `.sideHead` -> `border-bottom: 0.5px solid var(--dsw-alias-border-l2)`
- `files/Files.module.css:368` `.tabsRow` -> `border-bottom: 0.5px solid var(--dsw-alias-border-l2)`

## 7. font-family and corner-shape

- font-family declarations: **116** in 30 files. Values: `var(--dsw-font-s-14-font-family, inherit)` x106; `inherit` x10
- corner-shape declarations: **60** in 24 files. Values: `round` x60
  - `doctor/Doctor.module.css:24` `.dot`
  - `doctor/DoctorPage.module.css:47` `.dot`
  - `files/History.module.css:828` `.legendTrunk`
  - `files/History.module.css:863` `.legendMerge`

## 8. Hover / focus-within reveal (opacity 0 -> 1)

- Rules setting opacity:1 (or visibility:visible) under :hover/:focus-within/:focus-visible: 14; of those, descendant reveals paired with an opacity:0 base rule in the same file: **8**.

| file:line (reveal) | revealed class | base opacity:0 at | selector |
|---|---|---|---|
| doctor/DoctorPage.module.css:248 | `.rowVerify` | line 246 | `.rowWrap:focus-within .rowVerify` |
| hero/hero.module.css:280 | `.optionGear` | line 273 | `[role="menuitem"]:hover .optionGear` |
| projects/list.module.css:191 | `.iconButton` | line 174 | `.projectRow:hover .iconButton` |
| projects/setup/dialog.module.css:695 | `.pickGear` | line 693 | `.pick:hover .pickGear` |
| projects/setup/dialog.module.css:1551 | `.tileTagBtn` | line 1544 | `.tileWrap:hover .tileTagBtn` |
| setup/setup.module.css:546 | `.treeActions` | line 544 | `.treeLine:hover .treeActions` |
| ui/command-block.module.css:91 | `.actions` | line 86 | `.block:hover .actions` |

Related partial-dim patterns (secondary affordance dimmed, not hidden, brightened on hover): `storage/StorePage.module.css:145` `.chipGo` opacity 0.6 -> 1 on `.chipButton:hover` (line 123); `storage/StorageVisuals.module.css:313` `.bar` 0.6 -> 1 on `.barSlot:hover` (329); `views/trajectory.module.css:313` bars/ticks -> 1 on hover. `ui/peek.module.css:60/69/76` reveals the resize-edge line `.edge::after` on hover/focus/drag (a handle, not a row action). Hover-only rules live inside `@media (hover: hover)` in hero, projects/list, setup/dialog `.pickGear`, setup `.treeActions`, command-block; on touch those stay visible (base opacity:0 is also inside the media query for dialog `.pickGear`, setup `.treeActions`, command-block `.actions`), while DoctorPage `.rowVerify`, projects/list `.iconButton`, and dialog `.tileTagBtn` set opacity:0 unconditionally and rely on :focus-within / :has(:focus-visible) / data attributes for keyboard and touch.

## 9. corner-shape lint rule and its gap

- Rule: `test/status-tones.test.mjs:169-195`, test name "lint: every circular (50%/100%) or pill (999px/radius-full) border-radius in src/client declares corner-shape: round". Runs under `npm test` (`node --test test/*.test.mjs`); no stylelint/eslint config exists in the repo.
- What it checks: walks `src/client` for .css/.ts/.tsx. For CSS it strips comments and splits into innermost `selector { body }` blocks (`iterCssBlocks`, regex `([^{}]+)\{([^{}]*)\}`, line 24). If a block body matches `/border-radius\s*:\s*[^;]*(?:50%|100%|999+px|radius-full)/`, the same block must contain `/corner-shape\s*:\s*round\b/`. For TS/TSX it finds inline `borderRadius: 50%|100%|999px` and requires `cornerShape: 'round'` within 120 chars before / 160 after.
- Why it matters: dsh-client-ui-theme sets `--dsw-corner-shape: superellipse(1.5)` on every element (README: full-round shapes must pair `corner-shape: round` with the radius, as a superellipse deforms them).
- **Gap:** the regex looks for `radius-full`, but the plugin pill token is `--lf-radius-pill` (999px, `ui/radius.module.css`). The 21 literal `50%` blocks all pass; of 90 blocks using `var(--lf-radius-pill)`, **52 do not declare corner-shape: round** and the lint does not flag them (the 60 corner-shape declarations cover 21 circles + 38 pill blocks + 1 other).

| file | pill blocks without corner-shape |
|---|---|
| machines/machines.module.css | 14 |
| machines/terminal.module.css | 9 |
| storage/Storage.module.css | 4 |
| ui/peek.module.css | 4 |
| views/trajectory.module.css | 3 |
| exports/Export.module.css | 2 |
| hero/hero.module.css | 2 |
| storage/HomeCards.module.css | 2 |
| storage/Nav.module.css | 2 |
| storage/ProjectTable.module.css | 2 |
| storage/StorageVisuals.module.css | 2 |
| storage/StorePage.module.css | 2 |
| logs/logs.module.css | 1 |
| storage/HomeHero.module.css | 1 |
| ui/TabBar.module.css | 1 |
| views/sandbox.module.css | 1 |

All of them:
- `exports/Export.module.css:132` `.bar`
- `exports/Export.module.css:142` `.bar > span`
- `hero/hero.module.css:140` `.bar`
- `hero/hero.module.css:150` `.barFill`
- `logs/logs.module.css:746` `.familyChip, .opChip`
- `machines/machines.module.css:1044` `.tag`
- `machines/machines.module.css:1509` `.spaceBar`
- `machines/machines.module.css:1928` `.ovBar`
- `machines/machines.module.css:1939` `.ovDiskBar`
- `machines/machines.module.css:1947` `.ovDiskMeter`
- `machines/machines.module.css:2418` `.sdBar`
- `machines/machines.module.css:2568` `.sdMini`
- `machines/machines.module.css:2658` `.imgDiskBar`
- `machines/machines.module.css:2869` `.imgSizeBar`
- `machines/machines.module.css:2876` `.imgSizeBar > span`
- `machines/machines.module.css:2900` `.imgBar`
- `machines/machines.module.css:3046` `.sbovBar`
- `machines/machines.module.css:4183` `.stripMini`
- `machines/machines.module.css:4280` `.mSpaceBar`
- `machines/terminal.module.css:183` `.starterChip`
- `machines/terminal.module.css:701` `.recentChip`
- `machines/terminal.module.css:773` `.changes`
- `machines/terminal.module.css:903` `.sideCount`
- `machines/terminal.module.css:974` `.sideBadge`
- `machines/terminal.module.css:1031` `.capacity`
- `machines/terminal.module.css:1115` `.ideBranch`
- `machines/terminal.module.css:1141` `.ideChanged`
- `machines/terminal.module.css:1193` `.chip`
- `storage/HomeCards.module.css:26` `.bar`
- `storage/HomeCards.module.css:36` `.bar > span`
- `storage/HomeHero.module.css:370` `.tab[data-active]::after`
- `storage/Nav.module.css:338` `.jobsTrack`
- `storage/Nav.module.css:348` `.jobsFill`
- `storage/ProjectTable.module.css:264` `.share`
- `storage/ProjectTable.module.css:272` `.share > span`
- `storage/Storage.module.css:197` `.jobBar, .bar`
- `storage/Storage.module.css:208` `.jobFill, .barFill`
- `storage/Storage.module.css:1495` `.ssBar`
- `storage/Storage.module.css:1535` `.mvNum`
- `storage/StorageVisuals.module.css:138` `.track`
- `storage/StorageVisuals.module.css:160` `.share`
- `storage/StorePage.module.css:812` `.projectShare`
- `storage/StorePage.module.css:820` `.projectShare > span`
- `ui/TabBar.module.css:79` `.indicator`
- `ui/peek.module.css:58` `.edge::after`
- `ui/peek.module.css:232` `.meter`
- `ui/peek.module.css:239` `.meter > span`
- `ui/peek.module.css:394` `.count`
- `views/sandbox.module.css:253` `.itemChanged`
- `views/trajectory.module.css:664` `.badge`
- `views/trajectory.module.css:715` `.opCount`
- `views/trajectory.module.css:957` `.tab[aria-selected='true']::after`
