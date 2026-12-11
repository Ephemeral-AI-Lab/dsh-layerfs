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
| The `layerfs` preset is forced on project sessions | No LayerFS preset at all; any preset works |
| The plugin ships its own `dsh-layerfs` skill | No plugin skill: the agent reads LayerFS's own skill, `develop-in-layerfs` |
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
- Only calls through `$DSH_LAYERFS_CLI` or `$DSH_LAYERFS_SDK` are traced and so
  can bind. A bare `layerfs` from `PATH` carries no session caller and is
  refused by LayerFS for that reason, so it cannot change a project unseen.
- Read and write both bind. The picker orders projects by the session's
  latest call, newest first (§3.2).

Naming a project in a message binds nothing and lists nothing: only calls bind
(mentions were dropped, owner 2026-12-11).

### 2.2 The bindings table

One table for every session, `<state>/bindings.json` in the plugin's state
folder (the DSH × LayerFS home), written by this host alone and replaced
atomically (a temporary file, then a rename). One row per root session,
project and project creation time:

```jsonc
{
  "version": 1,
  "rows": [
    { "session": "<root id>", "project": "lab/layerfs",
      "created": "2026-12-01T09:00:00Z", "branch": "fix12-src", "last": "<ts>" },
    { "session": "<root id>", "project": "build/layerfs-target",
      "created": "2026-11-20T10:00:00Z", "branch": null, "last": "<ts>" }
  ]
}
```

- `created`: the project's creation time as `project list --detail` reports it
  (`created_at`); null while it is unknown (filled by the next call that learns
  it). The host lists the projects once and keeps that answer until LayerFS's
  call log shows a project or Store change (a `project create/remove/rename`,
  a Store removal, by any client), so a binding call costs no extra CLI call.
- `branch`: the Branch the session last wrote there (a `file` write, a
  `workspace commit`, a `branch fork`/`merge`/`publish` target, a restore);
  null for read-only use. Earlier Branches stay in the checkpoints (§7).
- `last`: the session's latest call on the project. A call that only moves
  `last`, within a minute of the saved time, is not written to disk; the pages
  still hear of it.
- `removed` (only rows the migration could not match, §9): `renamed` or `gone`.
- Both directions are filters of this one table: `session.projects {sessionId}`
  answers that session's rows, newest `last` first; `sessions.list {project}`
  answers the rows of that project whose `created` is the live project's,
  newest `last` first. There are no per-session files and nothing to merge or
  rebuild.
- A traced agent call that binds (§2.1) upserts its row and sends
  `layerfs-session {sessionId, projects: true}`, coalesced to at most one per
  500 ms per root. Deleting a session deletes its rows (and tells its projects'
  pages, `layerfs-workspaces-changed`).
- One read model serves every consumer (tab row, picker, Stats, Doctor).

### 2.2.1 A project is known by its creation time

A project name can be removed and made again; the new project is another
project. A row whose `created` differs from the live project's (`renamed`), or
whose project LayerFS no longer lists while its Store is not reported down
(`gone`), is **removed**:

- `session.projects` still lists it, `state: "removed"` with its `reason`, so
  the session keeps its history (greyed in the picker, §3.2);
- `sessions.list {project}` leaves it out, so the new project never lists the
  old project's sessions;
- restoring a checkpoint whose entry wrote it is refused (`ProjectIdentityChanged`
  or `NotFound`); a checkpoint entry records the project's `created`;
- a call on the new project of that name adds a new row.

Bound-by-use work never mints or claims a `dsh.project.<uuid>` identity Branch.
The older paths that still read such markers (legacy project sessions, the
session store archive) only read them.

### 2.3 Unknown and unreachable

`session.projects` has three answers per session: its rows (bound or removed),
none, or unknown (the read failed). Unknown keeps the last answer on screen with a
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
| Stats | the active project | hidden | §3.3 |

Project tabs are hidden while nothing is bound, so a session that never uses
LayerFS looks like stock DSH. They appear on the first binding call.

### 3.2 The project picker

A compact menu at the right end of the tab row, shown when at least one project
is bound:

- The button shows the active project's colour dot, its `<store>/<project>`
  (ellipsised), its position (`1/3`) when there are several, and a chevron.
- The default active project is the one of the session's **newest call** that
  is still there (the first row not removed). The person's choice is kept per
  session; it never follows later calls on its own.
- The menu lists the session's rows newest call first (dot, name, the Branch it
  last wrote, a check on the active one); a removed row is greyed with its
  reason ("this name now names another project", "no longer exists") and can
  still be picked to read its history.
- **Open project page** at the bottom opens the project's own page (§5).
- One active project drives Files, History and the project half of Stats;
  switching it on one tab switches all three.
- Routes carry it: `…/session/<id>/<tab>/<store>/<project>[/<branch>/<path>]`.
- A click on a call in Chat or Trajectory, or on a Workspace row, makes that
  call's project active and opens the matching tab.

### 3.3 Stats

The active project's page (share of the project's packed data, `main`'s size,
imports, publications, packed bytes over history, **View Store usage**),
untitled: the picker in the session header names the project. A first level over every project the session wrote
(saves, projects written, one row per project) was dropped (owner 2026-12-11).

## 4. Pointing a session at a project

There is no project control before the first turn. To steer a session the
person names the project in the message, as plain text or as an `@` reference.

**The `@` reference (built, 2026-12-12).** LayerFS projects join the composer's
`@` menu (`@lab/layerfs`) beside DSH's file and session references, the
`dsh-session-reference` pattern, entirely on DSH's public seams:

- **Menu** (`src/client/reference/`): an `@` source registered with
  `ctx.inputTriggers.registerSource` (`@deepseek-ai/dsh-client-ui-input-trigger`,
  `InputTriggerSource`). The trigger registry gives each source its own group in
  one menu (sorted by `order`; ours is 10, after DSH's file/session group), so
  the two coexist. Rows are the `projects.catalog` rows whose `<store>/<project>`
  contains the typed text (a name or key prefix first; removed projects left out;
  at most 50), under the heading "LayerFS projects", with the Store's engine and
  machine as secondary text (`unavailable` when the Store is not reachable). The
  catalog is read when a session's composer warms and kept 30 s, or until a
  `projects`/`storage`/`layerfs-workspaces-changed` event; a failed reread keeps
  the last answer. An open quoted `@"…` token is a file path and gets no rows.
- **Chip and send**: a pick inserts a `ReferenceInsert`
  `{source: 'layerfs-project', ref: <key>, label: <key>, clipboardText: '@<key>'}`.
  On send the source's `ReferenceCodec.serialize` writes the canonical mention
  `@[<key>](layerfs-project:<key>)` (`src/shared/project-reference.ts`), as DSH's
  session reference writes `@[label](dsh-session:…)`.
- **Turn context** (`src/host/sessions/project-reference.ts`): a listener on
  DSH's `agent/pre-step` waterfall (the event `dsh-session-reference` uses)
  rewrites each mention in a direct user message to readable `@<key>` and puts
  one context message right after that message. Its source is this plugin's own
  kind (`MessageSourceMap` is merge-extensible): `{kind:
  'layerfs-project-reference', form: 'notice', summary, projects}`. Its text
  names each project with its Store (engine), machine and Branches (plumbing
  `dsh.project.*`/`dsh.session.*` left out, at most 8, read within 4 s or left
  out), says that a reference binds nothing, and points at `"$DSH_LAYERFS_CLI"`
  and `develop-in-layerfs`. A key the catalog does not list is described as
  such. A failure sends the message as written: the reference is context, never
  a gate. DSH's inbox record (`agent/inbox/spliced`) keeps the queued input with
  the raw mention, as it does for session mentions; committed messages do not.
- **Transcript**: a `ctx.uiConversation.userText` rule (order 20, ahead of DSH's
  file rule) and a `conversation.user.text.node` renderer show a sent
  `@<store>/<project>` of a listed project as the project (LayerFS mark), not as
  a file chip. The rule follows the catalog: a changed key set registers a new
  rule, so open transcripts re-read.
- **Nothing binds** (§2.1). The reference adds context only; the host's
  message-mention binding stays removed, and `session.projects` stays `[]`
  until a call uses the project.

Checked by `test/project-reference.test.mjs` (mention form, candidate list and
filter, insert payload, codec, kept catalog, the pre-step projection, the
sent-text rule) and `test/e2e-project-reference.mjs` (type `@` + part of a
project's name, pick, send with the scripted model; the log's user message reads
`@<key>`, the `layerfs-project-reference` message follows it, the transcript
shows the project chip, `session.projects` is `[]`).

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
- `ProjectPage` has a **Sessions** tab (after Workspaces): the sessions that
  used the project, from `sessions.list {project}`, the same read and rows as
  the project's side panel (Peek). Each row shows the title, the state (Active
  while DSH's session catalog says it runs a turn, else Idle, Interrupted or In
  Store), the Branch it last wrote in the project and the time of its latest
  call on the project; running sessions come first, then the latest call,
  newest first, in the tab and the Peek alike (`storage/project-sessions.ts`).
  A row opens its session (`sessions.open`); with none the tab says "No session
  has used this project yet".
- **New session** (the page's header, the Sessions tab's header, the Peek's
  footer beside Export) starts an ordinary DSH session and opens it with a
  composer draft naming the project ("Work on LayerFS project
  `<store>/<project>`: ", in the locale dictionaries) for the person to edit.
  It uses DSH's public `uiWorkspace.startSession(workspaceId, { prompt,
  whenDraftExists: 'append' })` (the draft is prepared through
  `conversation.input.requestDraftInitialization` before navigation shows the
  session), in the workspace of the conversation on screen, else the Scratch
  workspace (`sessions.prepareScratch`). Nothing is sent and nothing is bound:
  the session binds the project once the person sends and the agent's own call
  uses it (§2); naming it in the sent message makes it mentioned.

## 6. What the agent gets

The plugin adds **no preset and no skill** (owner, 2026-12-11). The `layerfs`
preset and the `dsh-layerfs` skill are removed (§8).

- **Every session's bash calls** get `DSH_LAYERFS_CLI`, `DSH_LAYERFS_SDK`,
  `DSH_LAYERFS_CALLER` and `DSH_LAYERFS_TAG`, bound or not (today the
  `shellEnv` resolver returns nothing until a session is bound,
  `src/host/sessions/index.ts`). Their descriptions carry the only dsh-specific
  instructions: run LayerFS as `"$DSH_LAYERFS_CLI"` (or import
  `$DSH_LAYERFS_SDK`), never a bare `layerfs`; keep the caller and tag.
  `DSH_LAYERFS_PROJECT`, `_BRANCH`, `_MACHINE` and `_SANDBOX` are removed: the
  agent names the project in each call, as the CLI requires.
- **How to work in LayerFS** comes from LayerFS's own skill,
  `develop-in-layerfs` (the LayerFS repository's `skills/develop-in-layerfs`),
  a CLI-only skill whose `references/cli.md` lists every call, and which already covers setup, Sandboxes, builds, `file` calls first (its rule 8), the caller a harness sets, and safety. It reaches a session the stock
  way: installed into a workspace or the user's skills with `@layerfs/skills`,
  where DSH's skill catalog finds it. The plugin does not copy or rewrite it.
- The agent forks its own task Branch before writing (`branch fork <project>
  <task> main`), names Sandboxes and Workspaces per that skill, and never
  writes `main`.
- Safety stays in that skill's rules (never publish, remove, compact or upgrade
  without the person) and in the broker (`sandbox create`, `sandbox remove`,
  `workspace mount` stay brokered and visible). Brokering `machine start`,
  `machine create` and `branch publish` as well, so the person confirms them in
  the UI, is proposed as a follow-up.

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

## 8. What is removed, and what stays

### 8.1 Removed

Host (`src/host/`):

- [ ] Session kinds and placement: `sessions.choose`, `session.place`,
  `state.pending`, `placedDraft` (`sessions/index.ts`, `sessions/state.ts`,
  `sessions/service.ts`), and the rule that a project session leaves the folder
  workspaces after its first turn.
- [ ] Forced presets: `selectPreset`, `keepProjectPreset`, `presetChanged`,
  `enforceFolderPreset` (`sessions/service.ts`) and their hook in
  `sessions/index.ts`.
- [ ] New `dsh.<session>` Branches and the per-session `run-<id>` Sandbox name
  (`sessionSandboxName`, `sessions/prompt.ts`).
- [ ] `DSH_LAYERFS_PROJECT`, `_BRANCH`, `_MACHINE`, `_SANDBOX` (`sessions/index.ts`,
  `sessions/prompt.ts`, `sessions/service.ts`) and the session prompt table that
  shows them.
- [ ] The skill provider `src/host/skills.ts` (`dsh-layerfs/skills`).
- [ ] `retireLegacySandbox`, once §9 has run on every home.

Client (`src/client/`):

- [ ] The sidebar's LayerFS view: `projects/ProjectList.tsx`, `ManageSidebar.tsx`,
  `SearchResults.tsx`, `WorkspacesView.tsx`, `view-mode.ts`, their styles and
  locale, and the session rows under it (`session-actions.tsx`,
  `session-failure.ts`, `session-readiness.ts`, `session-visibility.ts`).
- [ ] The New Session project control `hero/HeroProject.tsx` and the project-mode
  scratch picker `hero/ScratchPicker.tsx`.
- [ ] The picking half of the project dialog (`picker/index.tsx`);
  `NewProjectForm.tsx` moves to the Storage pages.
- [ ] The row mark and the hiding of project sessions from DSH's list
  (`session/index.tsx` `RowMark`, `session/adapters.ts`,
  `[data-layerfs-project-owned]` in `session/session.module.css`).
- [ ] The one-project header of the conversation views (`views/`), replaced by
  the picker (§3.2).

Bundle, skill and docs:

- [ ] `preset-layerfs` in `cordis.patch.yml`, with its `layerfs-skills` row.
- [ ] `skills/dsh-layerfs/` (the skill and its `references/`).
- [ ] `MANDATORY_READ_LAYERFS_INVOCATION_GUIDE.txt` (stale: "Sandbox bound to one
  project").
- [ ] Specs rewritten or retired with the code: `project-sessions.md` §1–§2 and
  §7, the sidebar and New Session parts of `layerfs-workspaces.md`,
  `session-ownership-ui.md`, and `dsh-sidebar-sections-seam.md` if it serves
  only the sidebar view.

### 8.2 Kept, changed

- **`src/host/sandbox-policy.ts` stays.** It is not only the scratch root: it
  keeps the LayerFS home's call-log folders, Store and Sandbox records writable,
  so `$DSH_LAYERFS_CLI` works under DSH's `workspace-write` mode. It applies to
  **every** session and grants only those paths; the bound-session rule that
  made the scratch folder the write root goes.
- Receipts, tags, callers and the broker (`layerfs/caller.ts`,
  `layerfs/tracing.ts`, `layerfs/broker.ts`) apply to every session: they are
  the source of binding (§2).
- Checkpoints stay, per Branch written (§7).
- The Storage pages (`StoragePage`, `StorePage`, `ProjectPage`) become the
  project inventory and take project creation and import (§5).

## 9. Migration

- Existing project sessions keep their history. At host start each one with no
  row gets one on its newest `dsh.<session>` Branch, and their checkpoints are
  converted to one-entry checkpoints. They then behave like any other session.
- Every earlier per-session record `<state>/sessions/<root>/projects.json` is
  converted into rows at host start (mentions dropped; the row's Branch is the
  record's newest one), then deleted; there is no fallback reader. An entry
  whose project was created at or before its first use is the same project
  (that `created`); a project created after it means the name was reused
  (`removed: renamed`); a project LayerFS no longer lists, its Store not down,
  is `removed: gone`; when nothing can be listed `created` stays unknown. Its
  fork source and Workspace mounts move to `state.json`. Running it again adds
  nothing.
- Sessions that were hidden from DSH's workspace list reappear there, under the
  workspace they were opened in (the Scratch workspace when none).
- No Branch, Sandbox or Workspace is removed by the migration.

## 10. Acceptance

1. A new session with no LayerFS call shows stock DSH: no picker, no project tabs.
2. The first successful call on `<store>/<project>` shows the picker with that
   project active and the project tabs, within one event.
3. A refused call on a mistyped project binds nothing.
4. A session that writes two projects lists both, newest call first; the
   picker's default is the newest; switching it changes Files, History and
   Stats together.
5. A subagent's calls bind to its root session.
6. A turn that wrote two Branches records one checkpoint with two entries;
   restoring it creates `<branch>.r<n>` for each and moves neither original.
7. An old project session opens with its project and Branch bound and its
   checkpoints listed.
8. With the Store unreachable, the bound project stays listed with the reason;
   with `session.projects` failing, the last answer stays with Retry. With the
   project removed, or its name made anew, the session lists it removed and the
   new project does not list the session.
9. A session that has never used LayerFS still has `$DSH_LAYERFS_CLI` in bash,
   and a `workspace-write` session's first `"$DSH_LAYERFS_CLI" project list`
   succeeds (the policy grants the home's paths).
10. No preset or skill from this plugin appears in DSH's preset list or skill
    catalog; with `develop-in-layerfs` installed in the workspace, the catalog
    lists it.
11. Typing `@` and part of a project's name lists it in the composer's menu;
    sending the picked chip adds the project block after the message and binds
    nothing (`session.projects` stays `[]`).

## 11. Open points

- Whether the Trajectory of a session with no LayerFS calls keeps its tab at
  all, or falls back to DSH's own.
- Brokering machine and publish calls (§6), with their confirmation UI.
- Whether DSH shows `shellEnv` variable descriptions to the agent. If it does
  not, the one dsh-specific rule ("use `$DSH_LAYERFS_CLI`") needs another
  carrier, such as a line in `develop-in-layerfs`'s harness notes.
