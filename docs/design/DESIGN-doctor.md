# DESIGN-doctor: the Doctor page

> Replaces the earlier tabbed design (tabs, dot strips, a check list of the page's own).
> Issue: #76. Mockup: [doctor-mockup.html](doctor-mockup.html). Open it in a browser and click the left rail.

## 1. Source

The page shows only what LayerFS answers. It keeps no check list, no wording per check code and
no fix of its own. Every call uses the long form (`--detail`).

| Need | Call |
| --- | --- |
| Rail and child rows | `home get --with tree`; `machine tree`, `sandbox tree`, `store tree` for one node |
| Check one node and what is below it | `home doctor`, `machine doctor`, `store doctor`, `sandbox doctor`, `workspace doctor`, `project doctor`, `backup doctor`, with `--full` |
| Verify data | `store verify`, `project verify`, with `--progress` |

Opening the page runs no doctor. It reads the tree and the last results the host kept.

## 2. Layout

Two panes: a rail of places on the left and the selected place on the right.

```text
┌ rail ────────────────────┐  ┌ pane ──────────────────────────────────────────────┐
│ ⌂ Home  ~/.layerfs/home ●│  │ ▢ docker                      ● 2 errors  [Check]  │
│ Machines                 │  │   Docker Desktop · running                         │
│   macos-host           ● │  ├────────────────────────────────────────────────────┤
│   docker               ● │  │ This machine                                       │
│ Stores                   │  │ ● docker     running                          OK   │
│   lab    postgresql    ● │  │ Sandboxes                                          │
│   local  sqlite · mac  ● │  │ ● work       3 Workspaces              1 error  ›  │
│ Sandboxes                │  │ ● dev        2 Workspaces              1 error  ›  │
│   work                 ● │  │ Stores here                                        │
│ Buckets                  │  │ ● scratch    sqlite · 2 projects            OK  ›  │
│   r2-main              ● │  └────────────────────────────────────────────────────┘
└──────────────────────────┘
```

### 2.1 Rail

- Home first, as a card with its path and version. Then four groups in a fixed order:
  **Machines, Stores, Sandboxes, Buckets**. There are no other groups and no tabs.
- Stores holds PostgreSQL and sqlite Stores together. A sqlite Store's subtitle names its
  machine (`sqlite · docker`).
- Each item has one dot: that node's rollup (§4).
- A group lists what the tree lists. A list cut at 20 ends with "N more" (`<kind>_count`),
  which loads the rest with that kind's `tree` call.

### 2.2 Pane

The header holds:

- the icon and the name;
- one line of tree facts: engine or provider, state, image, counts;
- the rollup in words (§4);
- `Verify data`, on Stores only;
- `Check` (the primary button).

The body has these sections, in order:

| Selected | Sections |
| --- | --- |
| Home | Problems, This home |
| Machine | This machine, Worker, Sandboxes, Stores here (sqlite Stores whose `machine` is this one), Reaches (`store_reaches`) |
| Store | This Store, Reached from (its `store_reach` nodes), Projects |
| Sandbox | This Sandbox, Daemons, Workspaces |
| Bucket | This bucket |

- **This <kind>** is one row: the node's own verdict. A node answers its first failing check.
- **Problems** (Home only) lists every node whose status is `error` or `warning`, and every
  `not_checked` node that has a `reason`, from the last result. Each entry is a path of links
  (`Sandbox work › Workspace ft-src`) and the message. Blocked nodes are left out, because their
  blocker is listed.
- Rows for machines, Stores and Sandboxes link to that item (`›`). Rows for workers, daemons,
  Workspaces, projects and reaches are leaves.
- A project row shows `Verify data` on hover and on focus.
- A section with nothing in it shows "None."

## 3. Row

```text
●  name   facts   check.code                      Status  ›
```

- **Dot:** the node's status, or its rollup when the node has children.
- **Facts:** muted tree fields, such as state, Branch, image or counts.
- **Status:** a coloured word on the right.
- **`check`:** shown in mono for `notice`, after the facts.
- **`warning` and `error`:** a finding box under the row (§5).
- **`not_checked`:** one muted line instead of facts:
  - "Not checked: blocked by <dependency>", from `blocked_by`, linked to the dependency;
  - or the `reason`: timeout, busy, lost, incomplete or cancelled.

  The answer leaves out the children of a blocked node, and the section says so in one line.

## 4. Status

| Status | Dot | Word | Light | Dark |
| --- | --- | --- | --- | --- |
| `ok` | filled | OK | `#15803D` | `#22C55E` |
| `notice` | filled | Notice | `#3767D6` | `#7AAAFF` |
| `warning` | filled | Warning | `#B45309` | `#F5A524` |
| `error` | filled | Error | `#D41414` | `#F76A6A` |
| `not_checked` | hollow ring | Not checked | `#73787F` | `#ADB2B8` |

- **Rollup:** the worst status in a node's subtree, the node itself included. From worst:
  error, warning, not_checked, notice, ok.
- **Header words:** the worst status with its count, such as "2 errors", "1 warning" or
  "1 notice". Otherwise "OK".
- **No result yet:** a hollow dot and "Not checked".

## 5. Finding

A box under the row, tinted by status: red for `error`, amber for `warning`. A `notice` gets no
box; its message stays in the row.

1. `message`, one line.
2. `check` in mono, then the `evidence` values joined with `·`. Each value's key is its tooltip.
3. Then one of these:
   - **A remedy.**
     - **The button:** its label joins the steps' call verbs ("Settle and release"). Next to it
       is the remedy's safety, the worst of its steps.
     - **`read` and `safe`:** the step runs on click.
     - **`disruptive` and `destructive`:** the box itself turns into a confirmation. It shows the
       safety word and `impact`, then Cancel and the action button (amber for disruptive, red
       for destructive). There is no modal.
     - **How steps run:** in order, as calls (`call`, `args`), through the host route. The shell
       `fix` line is never run. After the last step, that node's doctor runs again.
   - **No remedy:** "No fix yet: <`no_fix_reason`>".

## 6. Check and Verify

- **Check** runs the selected node's doctor with `--full`.
  - The header shows its progress: "Checking · sandboxes · 4 of 9" and Stop.
  - Rail dots and rows update as each progress event names a finished `node`.
  - Home's header line shows the last run: "checked 2 min ago in 3.1 s" (`observed_at`,
    `took_ms`).
- **Verify data** is on a Store's header and on project rows.
  - The header shows its progress: "Verifying · <layer> · done of total" and Cancel.
  - The result adds a Verify section to the pane:
    - each layer (physical, structural, content) is a row with its status;
    - each problem is a finding box with `check`, the object and `reached_by` (project ·
      Branch);
    - "N more" closes the list (`problems_count`).
  - `not_checked` (cancelled, or `amcheck` missing) is shown hollow with its reason, never as
    corruption.
- The host keeps the last result per node, so a reopened page shows it without running
  anything.

## 7. Visual

- **Surfaces:** DSH theme tokens.
  - Canvas: `var(--dsw-alias-bg-layer-1)` (`#F7F6F2` / `#111214`).
  - Rail card and pane: `var(--dsw-alias-settings-card-fill)`, border
    `var(--dsw-alias-settings-card-stroke)`, radius `var(--dsw-radius-xl)`.
  - Row rules: `var(--dsw-alias-border-l2)`.
  - Never pure black or pure white canvas.
- **Type:** the system sans stack (`--ds-font-family-base`).
  - Title: 20/28, weight 500.
  - Rows: 14/20.
  - Facts and section labels: 12–13 px, muted.
  - Mono for check codes, names of Workspaces and projects, and evidence: 12–12.5 px.
  - Numbers use `tabular-nums`.
- **Size:**
  - Rail: 268 px.
  - Rail item: 34 px tall; the Home card is 52 px.
  - Row: at least 42 px.
  - Pane padding: 22 px.
  - Buttons: 32 px, or 26 px small.
- **Motion:** 150 ms colour and background transitions, no hover scale. Turned off under
  `prefers-reduced-motion`.
- **Icons:** one per kind (home, machine, store, sandbox, bucket), 16 px line icons. No emoji.

## 8. Removed

- The tabs (Machines, Stores, Projects, Sandboxes, Backups) and the dot strips.
- The page's own check list (`src/client/doctor/checks.ts`, the copy of `calls.json`).
- The "N notice, N OK · N not checked" banner and "Check all".
- The expandable detail panel with its command line, Copy, and shell `fix` buttons.
