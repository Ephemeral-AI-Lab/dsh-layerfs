# Sessions bind LayerFS projects by use

Status: **proposed** (owner decisions, 2026-12-11). Supersedes the session
ownership model in `project-sessions.md` §1–§2 and §7, the New Session project
control and sidebar view in `layerfs-workspaces.md`, and answers the open
questions of `session-ownership-ui.md`. Nothing here is built yet.

## 1. Decision

Every conversation is an ordinary DSH session: it belongs to a DSH workspace
(a local folder), uses whatever preset the person picks, and keeps DSH's own
tools. LayerFS is something a session **uses**, through the LayerFS CLI or the
Node SDK, not a mode it is opened in.

A session is bound to every project it has used. Binding is derived from the
session's own LayerFS calls; nothing is chosen before the first turn.

| Before (project sessions) | After (bind by use) |
| --- | --- |
| A session is either a project session or a normal session, chosen before the first turn | One kind of session |
| A project session belongs to exactly one project | A session is bound to 0..n projects |
| The `layerfs` preset is forced on project sessions | Any preset; LayerFS reaches the agent through its skill and `$DSH_LAYERFS_CLI` |
| dsh makes the session Branch `dsh.<session>` | The agent forks its own task Branches (the `develop-in-layerfs` rule) |
| The sidebar's LayerFS view groups sessions by project | Dropped; DSH's workspace list is the only session list |
| The New Session row has a project control (**No project**) | Dropped |

Why (owner, 2026-12-11):

- Agents work best with their own tools and a local scratch folder, and reach
  for LayerFS when the task is in a LayerFS project; forcing a bash-only preset
  fights that (dsh-layerfs#9) and still does not stop agents editing local
  copies.
- Setup (machines, Sandbox images, the first build) and work stop being two
  modes or two presets: both are CLI calls in an ordinary session, with the
  skill saying what to ask the person first.
- One conversation often uses several projects (source and build output, two
  Stores). The one-project model cannot show that.
- Remote projects work the same way: the CLI reaches any Store or machine, with
  no host mount.

## 2. Binding

### 2.1 What binds a project

A project is bound to a session when a call made in that session's trace
context names it and completes with `success` or `unknown`. The receipts that
`project-sessions.md` §5 already records carry what is needed: `project`,
`caller` (`dsh_<root>` or `dsh_<root>_agent_<sub>`), `operation`, `outcome`.

- A refusal before any effect does not bind (a mistyped project name must not
  appear).
- Calls of a subagent bind to the **root** session, as views already resolve
  the root (`conversation-views.md` §2).
- Host calls made for the session (`host.view`, `host.checkpoint`) never bind
  by themselves.
- Read and write both bind. The picker orders projects by first use (§3.2).

A **mention** is weaker: a project named through `@` (§4) or found as
`<store>/<project>` in the person's message is listed as *mentioned* until a
call uses it. A mention never changes what the agent may do.

### 2.2 The binding record

One record per root session, kept beside the receipts in
`<state>/sessions/<id>/` (the DSH × LayerFS home):

```jsonc
{
  "projects": [
    { "project": "lab/layerfs", "first": "<receipt id>", "at": "<ts>",
      "branches": ["fix12-src"], "mentioned": false },
    { "project": "build/layerfs-target", "first": "…", "at": "…",
      "branches": ["rtb"], "mentioned": false }
  ]
}
```

- `branches`: Branches the session's callers wrote (a `file` write, a
  `workspace commit`, a `branch fork`/`merge`/`publish` target), newest last.
- The record is derived: it can be rebuilt from the receipts, and from
  LayerFS's call log (`logs.list { by: "dsh_<root>_" }`) when receipts are
  missing. A rebuild never removes a project the person can still see.
- One read model serves every consumer (tab row, picker, Stats, Doctor): a
  `session.projects` op plus a `layerfs-session` event carrying the session id,
  coalesced to at most one per 500 ms (the store `session-ownership-ui.md`
  asked for).

### 2.3 Unknown and unreachable

`session.projects` has three answers per session: bound projects, none, or
unknown (the read failed). Unknown keeps the last answer on screen with a
visible Retry. A bound project whose Store or machine is unreachable stays
listed, greyed, with LayerFS's reason; History and Stats show what was last read.

## 3. The conversation view

### 3.1 Tabs

The tab row splits into session tabs and project tabs (`conversation-views.md`
keeps the pages; this changes what they read).

| Tab | Reads | 0 projects | 1..n projects |
| --- | --- | --- | --- |
| Chat | the session | stock | each LayerFS call shows a small project tag |
| Trajectory | the session | only its non-LayerFS records | one timeline, a colour per project, filter by project |
| Workspaces | the session | hidden | every Workspace the session's callers mounted, grouped by machine and Sandbox; each row names its project and Branch |
| Files | the active project | hidden | the project's tree on a Branch: the session's Branches first (newest written), then `main` |
| History | the active project | hidden | Commits on the Branch, "by this session" on by default |
| Stats | the session, then the active project | hidden | §3.3 |

Project tabs are hidden while nothing is bound, so a session that never uses
LayerFS looks like stock DSH. They appear on the first binding call.

### 3.2 The project picker

A compact menu at the right end of the tab row, shown when at least one project
is bound:

- The button shows the active project's colour dot, its `<store>/<project>`
  (ellipsised), its position (`1/3`) when there are several, and a chevron.
- The default active project is the **first** one bound. The person's choice is
  kept per session; it never follows later calls on its own.
- The menu lists bound projects (dot, name, newest Branch, a check on the
  active one), then mentioned projects below a divider; picking a mentioned one
  only makes it active for viewing, it does not bind it.
- **Open project page** at the bottom opens the project's own page (§5).
- One active project drives Files, History and the project half of Stats;
  switching it on one tab switches all three.
- Routes carry it: `…/session/<id>/<tab>/<store>/<project>[/<branch>/<path>]`.
- A click on a call in Chat or Trajectory, or on a Workspace row, makes that
  call's project active and opens the matching tab.

### 3.3 Stats

Two levels, because a session and a project are different questions:

1. **This session, all projects:** saves, projects written, packed bytes added,
   and the snapshots → new unique → packed funnel summed over every Branch the
   session wrote; one row per project.
2. **The active project:** today's page (share of the project's packed data,
   `main`'s size, imports, publications, packed bytes over history,
   **View Store usage**), titled with the project's name.

## 4. Pointing a session at a project

There is no project control before the first turn. To steer a session the
person names the project in the message. Optionally, LayerFS projects join the
composer's `@` menu (`@lab/layerfs`) as a reference provider beside DSH's file
and session references (the `dsh-session-reference` pattern). The reference
adds the project's name, Store, machine and the skill pointer to the turn's
context and records a mention (§2.1). If DSH's reference seam cannot take a
plugin provider, this waits for that seam; plain text naming works without it.

## 5. Projects outside a session

- The sidebar's LayerFS view (projects with their sessions underneath) and its
  `+` are removed.
- The Storage pages stay the project inventory: `StoragePage`, `StorePage`,
  `ProjectPage` (`src/client/storage/`), reached from the app's navigation.
  `ProjectPage` is where a project's whole-project Files, History, Stats,
  Store usage and setup live, and where **Open project page** lands.
- Project setup (machine, Sandbox image, first build, `PROJECT.md`) is done
  there by the person, or by an agent in any session that the person asks; the
  skill says which steps need the person's yes (§6).

## 6. What the agent gets

- Every session's bash calls get `DSH_LAYERFS_CLI`, `DSH_LAYERFS_SDK` and
  `DSH_LAYERFS_CALLER`, not only project sessions. `DSH_LAYERFS_PROJECT`,
  `_BRANCH`, `_MACHINE` and `_SANDBOX` are dropped: the agent names the project
  in each call, as the CLI requires.
- The `dsh-layerfs` skill is offered in every session and loaded when the agent
  first touches LayerFS or the person names a project. It becomes a thin dsh
  layer (the variables, the caller, receipts, checkpoints, the broker) over the
  repository skill `develop-in-layerfs`, which keeps the general rules: setup,
  Sandboxes, builds, `file` calls first (its rule 11), safety.
- The skill states plainly: when a project lives in LayerFS, its files are
  there, not in the session's folder; the folder and the agent's own tools are
  for notes, scripts and throwaway output.
- The agent forks its own task Branch before writing (`branch fork <project>
  <task> main`), names Sandboxes and Workspaces per the repository skill, and
  never writes `main`.
- Safety stays where it is: the skill's rules (never publish, remove, compact or
  upgrade without the person) and the broker (`sandbox create`, `sandbox
  remove`, `workspace mount` stay brokered and visible). Brokering `machine
  start`, `machine create` and `branch publish` as well, so the person confirms
  them in the UI, is proposed as a follow-up.

## 7. Checkpoints

Today a checkpoint is the session Branch's head at a turn's end
(`project-sessions.md` §5). With no session Branch:

- At the end of every main-agent turn, for each Branch the session's callers
  wrote in that turn, dsh records `{project, branch, head, receipt}`. A turn's
  checkpoint is the set of those entries; a turn that wrote nothing records
  none.
- Restore stays out of the views, as now (`conversation-views.md` §4). The host
  op `checkpoints.restore` takes a checkpoint and one or all of its entries and
  forks each `<branch>` at its recorded head into `<branch>.r<n>`; it never
  moves or overwrites the original Branch. The new names go into the next
  turn's context.
- Subagents' turns record none, as today.

## 8. What is removed

- Session kinds: `sessions.choose`, `state.pending`, placements, the
  `placedDraft` logic, and the rule that a project session leaves the folder
  workspaces after its first turn.
- Forced presets: `selectPreset`, `keepProjectPreset`, `presetChanged`,
  `enforceFolderPreset` (`src/host/sessions/service.ts`). The `layerfs` preset
  entry in `cordis.patch.yml` stays available as an ordinary preset for people
  who want bash only.
- The `layerfs-sandbox-policy` subclass: every session uses DSH's stock policy.
- Per-session `dsh.<session>` Branches for new sessions.
- The New Session project control (`src/client/hero/HeroProject.tsx`), the
  sidebar LayerFS view and its row adapter (the `RowMark` and the
  `[data-layerfs-project-owned]` hiding rule, `session-ownership-ui.md`).

## 9. Migration

- Existing project sessions keep their history. On first open after the
  change, their `dsh.<session>` Branch (and any restore Branches) are entered
  in the binding record as that project's Branches, and their checkpoints are
  converted to one-entry checkpoints. They then behave like any other session.
- Sessions that were hidden from DSH's workspace list reappear there, under the
  workspace they were opened in (the Scratch workspace when none).
- No Branch, Sandbox or Workspace is removed by the migration.

## 10. Acceptance

1. A new session with no LayerFS call shows stock DSH: no picker, no project tabs.
2. The first successful call on `<store>/<project>` shows the picker with that
   project active and the project tabs, within one event.
3. A refused call on a mistyped project binds nothing.
4. A session that writes two projects lists both; the picker's default is the
   first one bound; switching it changes Files, History and Stats together.
5. A subagent's calls bind to its root session.
6. A turn that wrote two Branches records one checkpoint with two entries;
   restoring it creates `<branch>.r<n>` for each and moves neither original.
7. An old project session opens with its project and Branch bound and its
   checkpoints listed.
8. With the Store unreachable, the bound project stays listed with the reason;
   with `session.projects` failing, the last answer stays with Retry.

## 11. Open points

- The `@` reference seam (§4): confirm DSH lets a plugin add a reference
  provider; otherwise plain naming only.
- Whether the Trajectory of a session with no LayerFS calls keeps its tab at
  all, or falls back to DSH's own.
- Brokering machine and publish calls (§6), with their confirmation UI.
