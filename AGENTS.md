# dsh-layerfs — agent notes

LayerFS Connect's Machines and Storage, and ordinary DSH sessions that bind the
LayerFS projects their own calls use (0..n, `docs/specs/sessions-bind-by-use.md`):
every session belongs to a DSH workspace and keeps DSH's own tools; project files
live in LayerFS and are reached through `$DSH_LAYERFS_CLI`. The plugin ships no
preset and no skill: agents read LayerFS's own `develop-in-layerfs`.
Conversations keep their logs in DSH's own session store (stock persistence) with
additive records under `<state>/sessions/<id>/` (the DSH x LayerFS home, default `~/.layerfs/dsh`;
dev must override; `docs/specs/stock-session-logs.md`), the LayerFS session store
and trajectory checkpoints, as a DeepSeek Harness (DSH) cordis plugin bundle.
Current specs: `docs/specs/sessions-bind-by-use.md`, `docs/specs/project-sessions.md` (receipts, tags, callers, storage; its ownership sections are superseded), `docs/specs/layerfs-folder.md` for
where things live (the LayerFS folder `~/.layerfs`, LayerFS's root `LAYERFS_ROOT`: the LayerFS
home found in it (`~/.layerfs` while it holds `layerfs.json`, else `~/.layerfs/home`), which
holds LayerFS's records and secrets (builds live beside their CLI, not in the home), and `~/.layerfs/dsh`, this plugin's state; DSH_HOME
only gets the `layerfs.json` pointer), and `docs/specs/homes.md` for the runtime, secrets and
storage state in the home. Earlier design docs:
`../layerfs-connect/docs/dsh-layerfs/`.
A change that also touches LayerFS (its call surface: `calls.json`, answer
shapes, refusals) starts with LayerFS's
[multi-repo guide](https://github.com/Ephemeral-AI-Lab/layerfs/blob/main/docs/recursive_development/references/postgresql/multi-repo.md): the contract
first, the LayerFS pull request merges first, then this repository's.

## Hard rules

- **Never modify DeepSeek Harness. Everything is a cordis plugin.** dsh-layerfs
  is a DSH cordis plugin bundle and nothing else: every feature, host or client,
  is a cordis plugin in this repo, loaded through the bundle and built only on
  DSH's public plugin seams — services, slots, Remote namespaces, events, client
  registration, and the bundle patch (`cordis.patch.yml`, which may only
  disable/insert/configure rows). No exceptions: not for a one-line fix, a
  temporary hack, a local-only experiment or "just to unblock a test".
  - Do not edit, fork, vendor or patch DSH source or packages anywhere: not
    `../deepseek-harness` (its code or its installed profiles'
    `node_modules`), `../deepseek-harness-source`, nor
    `node_modules/@deepseek-ai/*` here (no `patch-package`, postinstall
    rewrites, copied-and-edited DSH files, or local DSH builds swapped in).
  - Do not import DSH internals (`@deepseek-ai/<pkg>/src|lib|dist/...`) or
    monkey-patch DSH objects/prototypes at runtime; use exported entry points only.
  - Replacing a stock row is done by disabling it in `cordis.patch.yml` and
    inserting our own row (subclassing or wrapping the stock export), as
    `layerfs-sandbox-policy` does.
  - New behaviour is a new cordis plugin (a host row inserted by
    `cordis.patch.yml`, a client plugin registered from `src/client/`), never a
    change outside this repo.
  - If a feature needs a seam DSH does not expose, stop and report it (what seam,
    why) instead of working around it; a change to DSH is the user's call, and
    until they make it the feature waits.
- Never modify `../layerfs-connect` or `../layerfs` either (read-only references).
  Never edit the user's LayerFS home (`~/.layerfs`) by hand, and never point a dev
  server or test at it: they always use a private folder (`DSH_LAYERFS_FOLDER`). Only
  the app (3080) and the CLI change it.
- **The LayerFS build tracks the latest LayerFS `main`.** The pinned CLI, daemon
  and Linux bundle are built from the tip of
  [`main`](https://github.com/Ephemeral-AI-Lab/layerfs/tree/main)
  (`git -C ../layerfs fetch origin main`, then build `origin/main` in a registered
  LayerFS worktree, see "LayerFS build" under Commands), not from an older commit.
  LayerFS 2.0 moved from `layerfs_v2_0_0` to `main` (2026-12-02); that branch is
  no longer the source. Building there is allowed; editing its sources is not.
- **Every result ends up on DSH's default port 3080.** That is the user's DeepSeek
  Harness (`dsh web --port 3080`, run from `../deepseek-harness` with
  `DSH_HOME=../deepseek-harness/state`); its `web` profile links dsh-layerfs from
  one checkout (`link:` in `state/profiles/web/package.json`, currently
  `../dsh-layerfs-integrate`). You may develop and verify in your own worktree and
  on a side server, but work is not done until it is merged into the checkout 3080
  links and checked on 3080 (see "Shared server on 3080"). Change 3080's state only
  through the app, the host API and `dsh plugin` commands, never by hand-editing
  or deleting files under `state/`.
- Node 24: `export PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH"`.

## Shared server on 3080 (multiple agents)

Several agents may work on this repo at the same time; each funnels its results
into the one 3080 server. That is expected; coordinate instead of competing for it.

1. **Develop and verify on the side.** Work in your own git worktree and/or on a
   private side server (`scripts/dev.mjs` with a `.dev*/` dir on a non-3080 port).
   Run the build, typecheck, unit tests and whichever e2e tests cover your change
   there (fake-llm e2e and store import need a private home, so they always run on a
   side server). Kill only your own side server (match its
   `.dev*/overlay.yml` path) and stop it when done.
2. **Merge into the 3080 checkout.** Once verified, merge your work into the
   checkout 3080 links (find it with
   `grep dsh-layerfs ../deepseek-harness/state/profiles/web/package.json`). Merge,
   never overwrite: other agents' work may already be there, uncommitted included,
   so keep it, resolve conflicts with both sides intact, and do not reset, stash
   or check out over it. If another agent is merging at the same moment, wait for
   it to finish.
3. **Check it on 3080.** Rebuild in that checkout (`node scripts/build.mjs`; client
   changes hot-reload for everyone) and confirm your change works on 3080 together
   with everyone else's. Host changes need a 3080 restart: first check no other
   agent is mid-test there and tell them, then restart it exactly as it was started
   (cwd `../deepseek-harness`, same `DSH_HOME`,
   `node node_modules/@deepseek-ai/dsh/lib/bin.js web --host 127.0.0.1 --port 3080 --no-open`).
   Never kill it silently and never re-link the profile to another checkout.

- Find the other agents (ListAgents / linked sessions) at the start and tell them
  what you are about to merge or restart.
- On 3080, name everything you create with a prefix unique to you (Stores,
  projects, sessions, machines), remove only your own when done, and leave the
  LayerFS home alone.
- Kept example (owner, 2026-12-10; never remove): Store `hostmode-demo`, project
  `hostmode-demo/notes` mounted in host mode as `host:hostmode-demo-notes` (Branch
  `on-host`) and in Sandbox `hostmode-demo-box` as `hostmode-demo-box:notes` (Branch
  `in-sandbox`): one project in both modes, for the Sandbox list's Host mode tag.
- The 3080 page needs its authenticated URL: pass it to `tools/shot.mjs <url>` /
  `openDev({ url })`; do not write the token into tracked files or chat.

## Layout

- `src/host/` host half (ESM, bundled to `lib/index.js`)
  - `remote.ts` the hand-written `layerfs` Remote (`call {op,args}` + `events` stream)
  - `service.ts` `ctx.layerfs` (pinned CLI/daemon, the LayerFS folder and home, events, JSON state)
  - `layerfs/cli.ts` pinned-CLI SDK (`ctx.layerfs.lfs.<family>.<call>(...)`), port of Connect `host/cli`
  - `routes/` Connect's host HTTP API served as op `http` `{method,path,body}` -> `{status,body}`
  - `sessions/` binding by use (`bindings.ts`: a traced agent call that names `<store>/<project>`
    and ends `success`/`unknown` binds it to the root session; one table `<state>/bindings.json`,
    a row `{session, project, created, branch, last}` per root, project and project creation time
    (a project is known by its `created_at`: a removed or re-made name shows `removed`);
    `session.projects` and `sessions.list {project}` are its two filters; old per-root
    `projects.json` files are converted at host start, then deleted), per-Branch checkpoints (`entries`), the legacy migration (old project
    sessions bind their `dsh.<id>` Branches; `unhide()` lists them in DSH's workspaces again),
    the `layerfs:cli` system-prompt note, LayerFS session store (mirror, discover, import, sync)
  - `sessions/record-store.ts` the `layerfsRecords` service: owners and deletion records in
    `<state>/sessions/index.json`, the project catalog, and `binding.json` (with the one
    checkpoint list) + `calls.jsonl` in `<state>/sessions/<id>/`; reached through `SessionRecords`
    (`sessions/records.ts`). DSH's stock persistence keeps every log; `sessions/layout3.ts` moved
    layout-2 logs there once, and `sessions/layout4.ts` removes the retired binding-event files and
    the checked layout-2 leftovers
  - `folder.ts` the LayerFS folder, home and state resolution (`dsh.json` with the install id and `layout`)
  - `layerfs/caller.ts` who a call is (`LAYERFS_CALLER`): `dsh_<root>`, `dsh_<root>_agent_<sub>`
    for a subagent, `dsh-admin` outside sessions
  - `layerfs/tracing.ts` execution-scoped receipts: one receipt id and log tag
    (`LAYERFS_LOGS_TAG=<toolCallId>:<receiptId>`, host work `host.<kind>:<receiptId>`) per call, SDK receipts, the managed
    `bin/layerfs` wrapper (a bash script; LayerFS writes the call log line, outputs teed to
    `<state>/trace/outputs/raw/`), receipts rebuilt from tagged `home log` lines (no spool);
    `workspace.exec` never gets checkpoint links
  - `layerfs/call-words.ts` a call's rendered words and saved fields (receipts, outputs)
  - `logs/` `logs.list` / `logs.reset` ops on LayerFS's `home log` / `home clear-log` (`source.ts`),
    lines labelled with session, turn and checkpoint (`Checkpoint.receipt`), `logs` event
  - `routes/project-exports.ts` project exports to a local folder (`project.export`, pinned Commit,
    progress, stop), docs/specs/project-exports.md
  - `sandbox-policy.ts` the `layerfs-sandbox-policy` row (`lib/sandbox-policy.js`)
- `src/client/` browser half (React 18, CSS Modules, bundled to `lib/client.js` in
  DSH's `__ModuleLoader__` factory format)
  - `api.ts` `LayerfsApi` (`call(method,path,body)`, `op(name,args)`, `onEvent`)
  - `exports/` project export views (Home dialog and row cell, History inspector and dock chip)
  - `machines/`, `storage/`, `logs/`, `session/`, `picker/`, `hero/`, `views/` areas, each
    `register<Area>(ctx, api)`; `picker/` owns the shared `NewProjectForm` + locale,
    `hero/` puts the project choice on the New Session row (`conversation.hero.options`
    + the `session.place` op), `views/` adds the Files/History/Sandbox conversation
    tabs for project sessions (`conversation.view`, docs/specs/conversation-views.md)
    and replaces their Trajectory tab with the LayerFS trajectory while a project
    session is on screen (LayerFS mode: same id, lower priority, and the stock
    `ui-trajectory` browser entry suspended through the cordis Loader so the tab
    shows once; DSH sessions keep the stock one; tool calls → LayerFS calls →
    versions, `session.trajectory`, docs/specs/layerfs-trajectory.md),
    `session/` only marks project rows (there is no LayerFS side panel).
    Add-workspace flows are stock DSH folder picking.
  - `reference/` LayerFS projects in the composer's `@` menu (an `inputTriggers` source; the
    chip's codec sends `@[<key>](layerfs-project:<key>)`) and the sent `@<store>/<project>`
    shown as a project in the transcript; the host's `sessions/project-reference.ts`
    (`agent/pre-step`) makes it readable and adds the project block. Binds nothing
    (docs/specs/sessions-bind-by-use.md §4)
- `src/shared/remote-spec.ts` Remote descriptors shared by both faces.
- Backups (owner 2026-12-12, phase 1): Home › Buckets lists the buckets (`home get --with tree`)
  with Connect bucket (secret key on stdin) and Disconnect; a SQLite Store page's Backups card shows
  each copy as a Store ⇄ copy pair whose arrow points from the newer side, with one action per state
  (`src/client/storage/backups.ts` `PAIR`: Back up, Restore, Keep both…, Check). Routes
  `/api/buckets…`, `/api/stores/:id/backup`, `/api/storage/check` (`routes/storage.ts`). The Doctor
  page still has no bucket doctor and refuses backup remedies (`backupsOff`, `routes/util.ts`).
  Phase 2: the bucket page `bucket:<name>` (`BucketPage.tsx`: figures, one table of every file led by
  the file, a filter instead of sections, Restore as… in each row's ⋯, a same-history note from
  LayerFS's `heads_sha256`) and Keep both… as a choice (a new file, or the copy as a new Store).
  docs/guide/bucket.md, home.md#buckets, store.md#backups.

## Commands

- Build: `node scripts/build.mjs` (both faces). Typecheck: `npx tsc -p tsconfig.json`.
- Tests: `node --test test/*.test.mjs` (`routes.test.mjs` incl. a live pinned-CLI case;
  `sessions.test.mjs` placeOf, pre-step guarantee, persistence row). The full suite runs
  with `DSH_LAYERFS_CLI=<build>/bin/layerfs` set: without it the call-table and other
  contract and live tests skip (each on a private `LAYERFS_ROOT`, never `~/.layerfs`).
- Side server (for verification before merging into 3080, see above):
  `node scripts/dev.mjs [--port N]` with `DSH_LAYERFS_DEV_DIR=<abs dir>`
  for a private DSH_HOME + LayerFS home (default `.dev/`, port 3091). It installs
  this checkout into the private `web` profile with `dsh plugin add link:` and writes
  the authenticated URL to `<dev dir>/url.txt`. Client rebuilds hot-reload; host
  changes need a server restart. The pinned CLI comes from `DSH_LAYERFS_CLI` (the
  `bin/layerfs` of a build folder; the host daemon `bin/layerfs-daemon` and the Linux
  bundle `bundle/linux-<arch>/` beside it are the ones LayerFS runs); unset, there is
  no runtime (`scripts/runtime-pin.mjs` looks nowhere else).
  There are no daemon or bundle pins (docs/specs/homes.md §3). Set `DSH_LAYERFS_CLI` to
  test your own build; the SDK needs its install (`DSH_LAYERFS_SDK_DIR` or `.layerfs-sdk/`).
- LayerFS build (latest `main`): fetch it, check out
  `origin/main` in a LayerFS worktree registered with `tools/worktree.py`
  (`docs/general/parallel-worktrees.md` in that repo), then build the host pair with
  `python3 tools/worktree.py build --resources <R> --platform macos` (it prints the
  sealed bundle holding `layerfs` and `layerfs-daemon`) and the Linux bundle with
  `python3 tools/linux_bundle.py daemon|worker|helper|seal --resources <R>`; put them in one
  build folder (`<build>/bin/layerfs`, `<build>/bin/layerfs-daemon`,
  `<build>/bundle/linux-<arch>/`) and point `DSH_LAYERFS_CLI` at `<build>/bin/layerfs`.
  Record the commit you built, and rebuild when the branch moves.
- Or develop inside LayerFS (LayerFS's
  [recursive development skill](https://github.com/Ephemeral-AI-Lab/layerfs/blob/main/docs/recursive_development/SKILL.md), [node.md](https://github.com/Ephemeral-AI-Lab/layerfs/blob/main/docs/recursive_development/references/postgresql/node.md)):
  this repository is one LayerFS project with `node_modules` and `lib/`
  committed and `/.lww` = `%include .gitignore` (`.lww` listed in the clone's
  `.git/info/exclude`). Follow `develop-in-layerfs`'s rule 8 (owner, 2026-12-11):
  read and edit with `layerfs file` calls and run commands with `workspace exec`
  in a Docker Sandbox; a host mount only for git, the pull request, or a check
  that needs macOS (esbuild's binary is platform-specific, so a `node_modules`
  installed in a Linux Sandbox does not run on macOS and the reverse: keep the
  macOS install for those checks). Point `DSH_LAYERFS_CLI` at the
  `bin/layerfs` of the LayerFS task Branch's build folder, with a private
  `DSH_LAYERFS_DEV_DIR` and port as for any side server.
- A git worktree of this repo needs its own `node_modules` (`cp -cR ../dsh-layerfs/node_modules .`
  clones it on APFS). A symlink makes DSH resolve `dsh-layerfs/client` by package
  self-reference from the main checkout, so the browser runs the other checkout's client.
  Use `dev/fake-llm.overlay.yml` directly in each worktree. `scripts/dev.mjs` resolves
  the fake model to that worktree's `dev/fake-llm/index.js` when it writes the patch.
- Browser: `node tools/shot.mjs dev /tmp/x.png [--size 1280x820] [--steps steps.mjs]`
  (system Chrome via playwright-core; step modules `export default async (page) => {}`;
  `tools/ui.mjs` has `dismiss`/`openPanel`). `node tools/op.mjs <op> '<json>'` calls a
  host operation through a real page (`window.__dshLayerfs`, enabled by the
  `dsh-layerfs:debug` localStorage flag the tools set).

## Verification

- Keep each loop's checks scoped to the change, and save restarts and UI checks
  on 3080 for what the change touched: `docs/test-speed.md`.
- `node scripts/build.mjs && npx tsc -p tsconfig.json && DSH_LAYERFS_CLI=<build>/bin/layerfs node --test test/*.test.mjs`
- End to end with the keyless scripted model (`dev/fake-llm`): start the dev server with
  `DSH_LAYERFS_DEV_OVERLAY=$PWD/dev/fake-llm.overlay.yml node scripts/dev.mjs`, then
  `node test/e2e-sessions.mjs` (bind by use, `docs/specs/sessions-bind-by-use.md` §10: an
  unused session is stock DSH, a refused call binds nothing, `"$DSH_LAYERFS_CLI"` writes on a
  task Branch bind the project (project tabs, picker, Files), a second project listed second,
  per-Branch checkpoint entries, restore to `<branch>.r1`, a subagent binds its root, DSH's
  Chat fork and Branch at a checkpoint, the project's Storage side panel newest call first,
  plain folder sessions; cleans up unless `--keep`), `node test/e2e-project-bindings.mjs`
  (reads make no Sandbox, Workspace or Branch; a session keeps its project, Branches and
  checkpoints through the project's removal and name reuse) and `node test/e2e-agent-env.mjs`
  (every session's bash has `$DSH_LAYERFS_CLI`/`_SDK`/`_CALLER`/`_TAG`, the `layerfs:cli`
  note, an SDK call tagged with the session binds its project, no LayerFS preset or
  `dsh-layerfs` skill; needs an SDK in `.layerfs-sdk/` or `DSH_LAYERFS_SDK_DIR`).
- `node test/e2e-project-reference.mjs` (same server): `@` + part of a project's name in a new
  session's composer lists it, the picked chip sends, the log's user message reads
  `@<store>/<project>` followed by the `layerfs-project-reference` block, the transcript shows
  the project chip, and `session.projects` stays `[]`.
- `node test/e2e-trajectory.mjs` (same server): a session whose own `"$DSH_LAYERFS_CLI"`
  calls fork and write a task Branch gets the LayerFS Trajectory (tool call → LayerFS calls →
  version with its Branch, `+` chip, project tag, inspector, Only LayerFS writes, chip opens
  History on that commit, a subagent's trajectory); a session with no LayerFS call keeps
  DSH's stock one and no project tabs; one Trajectory tab either way; four widths.
- Session store across two DSH servers: a second server sharing the LayerFS folder
  (`DSH_LAYERFS_DEV_DIR=$PWD/.dev-import DSH_LAYERFS_FOLDER=$PWD/.dev/layerfs ... --port 3096`),
  then `A_DIR=$PWD/.dev B_DIR=$PWD/.dev-import node test/e2e-store-import.mjs`. The store
  archives only legacy project sessions, so today it checks that a session bound by use is
  NOT archived (no `dsh.session.*` Branch; the other server neither lists nor opens it),
  that both servers read one call log, and that a folder session is never stored; the
  import/continue/open-by-id parts are printed as SKIP until the owner decides on archiving.
- `node test/e2e-crawl.mjs` (read-only crawl of every LayerFS page, tab, panel and dialog,
  lfs-check before/after; seeds Store `e2ecrawl` and one session bound to two projects
  itself on first run; `--sizes 1280x820 --schemes light` for one pass).
- `node tools/cleanup-dev.mjs` removes leftover `e2e*`/`imp*` Stores through the host API.
- After side verification passes, merge into the 3080 checkout and check it on 3080
  (see "Shared server on 3080"); that is the last step of every task.

## UI rules (match DSH)

Follow DSH's `docs/web-styling.md` (in `../deepseek-harness-source`): CSS Modules +
`clsx`, only `--dsw-alias-*` semantic tokens (no literal colors, no Tailwind),
0.5px hairline neutral borders, elevated surfaces use `--dsw-elevation-*` shadows,
hover styles under `@media (hover: hover)`, reuse `@deepseek-ai/dsh-client-ui-primitives`
(runtime-shared module) before writing a control, all copy in locale dictionaries.

## Data loading rules (UI)

Host reads are CLI processes queued one per Store behind agent work, and during a team
run events arrive many times a second. Every view follows these:

- **Never drop a read for a refresh.** An event or tick queues one more read after the
  running one; only a change of what is shown (project, Branch, pinned version, filters)
  replaces it. Use `useQuery(load, deps, { refresh: [tick] })` (`src/client/files/use-query.ts`),
  never a `live = false` cleanup keyed on a tick.
- **Keep what is on screen.** A refresh rereads in the background; a spinner shows only
  when there is nothing to draw yet. Pass `cache: '<key>'` so a remount (a tab switch)
  draws the last answer at once, then reads again.
- **Load progressively, most useful first.** Draw as soon as one piece can be shown: History
  draws lanes from the Branch list, then main's and the session Branch's Commits, then
  the rest in batches as they land; Files draws the session Branch's folder tree at its
  tip without waiting for the Branch list.
- **Debounce and filter events.** Act only on events for the view's own session or
  project, coalesced (≥ 500 ms; heavy reads such as log scans 3 s, and only while the
  page is visible). Don't refetch a whole payload per `logs` or `layerfs-operation` event.
- **Reread only what moved.** A Branch whose head is unchanged keeps its pages; a page read
  at a named Commit never changes.
- **Host side:** polling reads go through the SDK client's kept answers (`KEPT_READS` in
  `src/host/layerfs/cli.ts`), and no request handler re-reads or re-parses a whole file
  per call.
- **Follow LayerFS's changes, not timers.** The host follows LayerFS's call log
  (`src/host/layerfs/changes.ts`): a write by any client clears the kept answers at once
  and reaches the pages as the events they already follow (`storage`,
  `layerfs-workspaces-changed`) or as `layerfs-changed` (`src/client/changes.ts`, filter it
  by family). A page's reads (`http` GETs, `projects.catalog`, `sessions.list`, run in
  `pageRead`) keep records answers for `PAGE_KEEP_MS` while the log is followed, so a
  page timer costs no CLI process while nothing changes. Session work never runs in
  `pageRead`. A new background poll needs a reason no call shows (a VM that died).
