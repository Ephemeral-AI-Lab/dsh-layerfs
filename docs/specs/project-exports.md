# Project exports to a local folder

A project's committed tree, or one folder or file of it, at a Branch's head or
at a Commit, copied into a new folder (or file) on the computer DSH runs on, with
progress and a stop. Built on the pinned CLI's `project export <project>
<destination> [--branch B] [--at C] [--path P] [--progress]` and `project stats
[--path P]` (LayerFS #1175, #1179).

## Where it starts

- **Home › Projects**: a project row's `···` menu has **Export…**: a small
  dialog with the version (Branch, Commit, its message and age; main's head when
  it opens), the folder and Export. **Choose version…** grows the same dialog a
  bit into a picker: the project's History map (a Commit or a Branch tag selects
  that version) and a Files preview of the selected version (**View files**;
  choosing a Branch there selects its head). **Use this version** brings it back;
  Back, Cancel or Escape leave the version as it was. The dialog then shows the
  progress, Stop and **Run in background**, and the outcome. Its **What** row
  says **Whole project** or the path chosen (`/src/app`); **Choose** opens the
  Files preview at the version chosen, where a row's export button picks that
  folder or file (and its version) and Back returns to the form.
- **Project › Files**: every tree row has an export button (shown on hover,
  focus or selection), and the open file has one after Code, Blame and
  History. Each opens the same dialog on that path at the version Files shows
  (its saved Commit, so a Branch that moves changes nothing). A Commit opened
  from History shows its files pinned, so the same buttons export it. The
  project's `···` menu has **Export** for the whole project.
- **Project › History** (and a project session's History tab): the inspector of
  the selected version has **Export latest `<branch>`…** (a Branch head, or an
  empty Branch at its fork point) or **Export this version…** (any other Commit
  or Layer). The folder form and then the progress open inside the inspector.

All send one fixed Commit and its Branch, and a path when one was chosen.

## Host (`src/host/routes/project-exports.ts`)

| Route | Answer |
|---|---|
| `POST /api/project-exports { project, branch?, commit?, path?, folder, name? }` | the `queued` job |
| `GET /api/project-exports[?project=]` | `{ exports }`, newest first |
| `GET /api/project-exports/:id` | one job |
| `POST /api/project-exports/:id/stop` | the job, `stopping` |
| `POST /api/project-exports/:id/reveal` | shows a finished export in Finder (`open -R`) |
| `DELETE /api/project-exports/:id` | forgets an ended job |

Every change is a `project-export { export }` event; byte updates are coalesced
to one per 500 ms per job.

- **Version.** The Branch's head is read first (`branch get`) unless a Commit
  `C` is named, and `project.stats --branch B --at C --detail` counts that
  Commit's tree (kept by Commit and across restarts, `routes/project-stats.ts`:
  a version already counted walks nothing); the export then runs
  `--branch B --at <that Commit>`.
  A Branch that moves meanwhile changes nothing, and the size is the progress
  total (the CLI's progress reports bytes done, never a total). LayerFS refuses
  an `--at` outside the Branch's history (`NotFound`), so the Branch is always
  sent. `head` says the Commit was the Branch's head when the export started.
- **Path.** `path` (absolute; absent or `/` is the whole project) goes to both
  calls: `project.stats --path` counts only that folder or file, so a path
  export has its own total, and the export copies only it. LayerFS refuses a
  missing or hidden path `NotFound` before anything is written.
- **Destination.** `folder` must be an existing absolute folder outside the
  LayerFS home and this plugin's state. The export makes a new folder in it:
  `name` (default: the project's name for main's head, else
  `<project>-<branch>-<commit8>`; for a path, its last name, such as `app` or
  `README.md`), else `name-2`, `name-3`, … (`README-2.md` for a path: the
  extension stays) — never a folder that exists or that a running export holds.
  A file's export is that file itself.
- **Phases.** `queued` (until the CLI starts; the `jobs` lane may hold it),
  then the CLI's `prepare`, `export` (bytes), `finalize`; then `done`,
  `stopped` or `failed` (the refusal). `stopping` after a stop.
- **Stop.** The CLI's process group gets SIGTERM. LayerFS puts the folder in
  place only at `finalize`, so a stopped export leaves nothing. While it
  finalizes, a stop is refused (`Busy`: it is about to finish). A stop that
  reaches a queued job ends its process as soon as it spawns, or before the
  export runs at all. If a folder is there after a stop, the export finished
  first and is reported `done`.
- Ended jobs stay listed for 30 minutes or until dismissed. Running exports
  end when the plugin unloads.

## Client (`src/client/exports/`)

One page store (`model.ts`) fed by the list and the events, shared by:

- `ExportDialog` (Home, and the project page with `initial`: a version and a
  path): the small form, and the picker that reuses `ProjectHistory`
  (`onSelectionChange`, `inspectorAction`, `exportChip`) and `ProjectFiles`
  (`onVersionChange`, `onExport`). Closing leaves the export running.
- `ProjectFiles` `onExport`: the rows' and open file's export buttons; a chip
  and Stop name a path export by its last name (`exportLabel`).
- `ExportCell` (Home row's Size cell): a bar, the percent and a stop icon while
  it runs; the size with a check (click: show in Finder) or a warning after.
- `ExportInline` (History inspector) and `ExportChip` (History's dock: ring,
  percent, stop; the outcome for 5 minutes after).
- `ExportProgress`: the phase, a 4 px bar (a sliding segment while nothing is
  measurable), bytes and time left, **Stop** (greyed with "Almost done…" while
  it finalizes), and the outcome with its actions.

A stop from any view stops it for all of them.
