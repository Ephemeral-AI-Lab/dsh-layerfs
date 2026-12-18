# Two homes: DSH_HOME and LAYERFS_HOME

Status: implementation specification. §2–§6 are built in dsh-layerfs; §7 lists
what LayerFS itself has to adopt (item 4 answered: builds beside the CLI), and
§8 the decisions still open.

> Since LayerFS `f83bc8cd8b`, LayerFS has no `LAYERFS_HOME`: callers name a root
> (`LAYERFS_ROOT`, default `~/.layerfs`) and the home is found in it (the root
> while it holds `layerfs.json`, else `<root>/home`). Read `LAYERFS_HOME` below
> as "the home found in the root"; where things live is `layerfs-folder.md`.

## 1. The rule

DSH uses LayerFS; it does not contain it. There are two homes, each owned by
one side:

- **`LAYERFS_HOME`** is LayerFS's. It holds everything any LayerFS client needs:
  the records (machines, Stores, buckets) and the secrets the records
  reference. It holds no builds: a LayerFS build is a folder the user keeps
  anywhere, and a CLI runs the daemon and bundle beside itself (§3). Any client (dsh-layerfs, Connect, the bare CLI) can use
  it, and removing a DSH install never breaks it.
- **`DSH_HOME`** is DSH's. dsh-layerfs keeps only what belongs to this DSH
  install under `$DSH_HOME/layerfs`.

dsh-layerfs changes LayerFS records only through the CLI. The only files it writes into the LayerFS home itself
are in `secret/`, `job/` and `stat/` (§4–§5), folders whose layout this spec
fixes and LayerFS should adopt (§7). It never writes into `runtime/` (§3). None is named after a client:
any client of the home (dsh-layerfs, Connect, the CLI) uses the same folders.

## 2. Layout

```text
LAYERFS_HOME  (default ~/.layerfs)       LayerFS's
  layerfs.json  layerfs.lock             identity and lock (LayerFS)
  machine/  store/  backup/  trace/  log/   records (LayerFS); trace/calls.jsonl is LayerFS's
                                         own call log (#659), read only through `layerfs logs`
  runtime/<version>-<sha12>/             old dsh-layerfs copies; dsh never reads, lists or
                                         cleans them (the migration removes them, §3)
  secret/                                (0700) files that file: references name (§4)
    bucket-<name>.key
    pg-<store>--<random>.pw  pg-<store>--<machine>--<random>.pw
  job/                                   (0700) storage jobs about this home (§5)
    storage-jobs.json                    push, pull, move, backup, restore, compact and
                                         upgrade jobs
    doctor-jobs.json                     home check reports
  stat/                                  (0700) storage statistics about this home (§5)
    storage-observations/                Store statistics journals
    project-storage/                     per-project storage ledgers (Stats tab)
    store-sizes.json                     the last size each Store was read at
    project-stats.json                   project stats answers kept by Commit (and the
                                         LayerFS build their partial answers belong to)

<a build folder>/                        anywhere: a release, a build output, ~/layerfs-bundles/<commit>/
  bin/layerfs                            the CLI dsh's Settings -> Runtime names
  bin/layerfs-daemon                     the host daemon (macOS)
  bundle/linux-<arch>/                   Linux bundle: bundle.json, worker, Sandbox daemon, image

DSH_HOME                                 DSH's
  sessions/                              normal DSH sessions (stock)
  layerfs.json                           pointer to the LayerFS folder; dsh-layerfs's own state is
                                         the DSH x LayerFS home ~/.layerfs/dsh (layerfs-folder.md)
```

The LayerFS home's folders are owner-only (0700): LayerFS's `doctor` reports
anything else as an error. When dsh-layerfs is the first to create the home
(saving a key before LayerFS ran), it creates it 0700. LayerFS adopts a home
that already holds `runtime/` and `secret/`, and its `doctor` does not report
them (checked against the 2.0 CLI).

## 3. The runtime is a build folder beside its CLI (not in the home)

LayerFS "one root, builds beside their CLI" (lab spec `one-root-one-build.md`,
2026-12-09): a CLI runs the host daemon and the Linux bundle that sit beside it,
and the home holds records only.

```text
<build>/bin/layerfs            the CLI
<build>/bin/layerfs-daemon     the host daemon (macOS, macos-host): <dir of the CLI>/layerfs-daemon
<build>/bundle/linux-<arch>/   the Linux bundle: <dir of the CLI, links resolved>/../bundle/linux-<arch>/
```

- **Settings -> Runtime records one path.** `runtime.save` takes the CLI the
  user names (its absolute path, or its build folder, or the build's `bin/`
  folder), checks it with discovery, and saves only that CLI path in dsh's own
  `runtime.json` (`{ "cli": ... }`). There are no separate daemon or bundle
  pins and nothing is copied anywhere. A daemon or bundle beside it from
  another commit is refused `MixedBuild` (development may allow it,
  `DSH_LAYERFS_ALLOW_MIXED=1`).
- **No host daemon record.** dsh never runs `machine update --daemon` (LayerFS
  removed it): the host daemon is the one beside the CLI, and LayerFS moves it
  at the next host mount that finds no Workspaces on the old one (§3.4 of the
  lab spec). There is no "Use this daemon" fix.
- **The in-Node SDK** (`$DSH_LAYERFS_SDK`, `agent-sdk.ts`) runs in node, which is
  not a LayerFS CLI, so it sets `LAYERFS_BUILD=<the build folder>` (LayerFS
  derives the host daemon and the bundle from it). CLI calls (dsh's own and the
  managed `bin/layerfs` agents run) pass no `LAYERFS_BUNDLE`: the CLI finds its
  bundle beside itself. The SDK install is chosen by the CLI's commit and dirty
  flag (`scripts/install-sdk.mjs <sealed build>` into `.layerfs-sdk/<commit>/`,
  or `<commit>-dirty/` for a dirty build; `sdk.json` records `dirty`), so a
  dirty build never loads the clean SDK of its commit; a new build needs its
  SDK installed, or agents get no `$DSH_LAYERFS_SDK`. The
  host never loads the addon itself (agent shells import it), so a save needs
  no restart.
- **Choosing a runtime.** `runtime.json` `{cli}` is required: the real path
  of a build folder's `bin/layerfs` (`runtime.save` resolves links and refuses
  a CLI whose folder is not `bin`). Config `cli` and `DSH_LAYERFS_CLI` (dev
  servers, tests) name one too. Nothing else is read or looked for: no old
  `runtime`/`daemon`/`bundle` fields, no `<home>/runtime/<id>/`, no PATH. With
  none, or with a build folder missing its daemon or bundle, dsh says so
  plainly (Settings → Runtime names the CLI) and does nothing else.
- **Old `runtime/<id>/` folders** (what older dsh-layerfs versions copied into
  the home) are not read, listed, picked or cleaned: dsh has no install,
  cleanup or pin lease. The migration saves `{cli}` and removes them.
- **Moving to a new build:** put the build in a folder, save its
  `bin/layerfs` in Settings -> Runtime (`runtime.save {cli}`, an absolute
  path; a link is saved as its target) and install its SDK. The pin moves at once; no restart. Machines move at
  their next `machine start` (closing their Sandboxes), the host daemon at the
  next host mount with no Workspaces on the old one.
- **Prepared machine images** are not part of the runtime: LayerFS reads them
  from `$XDG_CACHE_HOME/layerfs/machine-images` when a Lima or Apple Container
  machine is created. The cache home is config `cacheHome`, then `runtime.json`,
  then `DSH_LAYERFS_CACHE_HOME`, else the CLI inherits the host's
  `XDG_CACHE_HOME`; it is passed as `XDG_CACHE_HOME` to every CLI call and is
  never copied into the home (a per-user cache shared by every home).
- **Machines and Sandboxes.** A session placement (`start: true` on a Sandbox
  create) runs `machine start` only on a *stopped* machine and never passes
  `--force`. A machine whose worker is of another build (#92) is never started
  by dsh: a Sandbox create (a session's, New Sandbox) or a session's readiness
  check on it is refused `Unavailable` in dsh's words naming both builds (12
  characters of the worker's and of dsh's CLI's bundle hash, `protocol N` for
  a worker run from no sealed bundle) and the fix, Machines › *machine* ›
  Start with this build, with the Sandboxes that closes; LayerFS's `detail`
  (`worker`, `expected`) is kept, with `machine` and `sandboxes` beside it, and
  a session row reads it from its `machine_other_build` failure. dsh asks
  LayerFS in the long form (`--detail`) for this, and keys on `detail`, never
  on LayerFS's words. Only a person's Start with this build replaces such a
  worker; its confirm names the build it starts (dsh's CLI's commit and bundle
  hash, the machines view's `build`), the build the worker runs now, and the
  Sandboxes it closes; the start's answer lists the Sandboxes it closed
  (`closed`). A host mount refused `Busy` by another build's daemon is shown
  with the Workspaces it names.
- **Seeing it after a bump.** The metrics sampler's live probe
  (`machine get --with live`), which already runs once per machine when dsh
  starts, is what finds such a worker: LayerFS records the machine `broken`
  with reason `outdated` and names the worker's build in `live.worker`. The
  Machines list row, the machine's Peek and page, Home's "needs you" head and a
  project row's trouble then say "*machine* runs another LayerFS build" with
  both builds and Start with this build (behind its confirm); no new read or
  timer is added. A start or stop from dsh drops that machine's kept probe, so
  the view shows the record the start wrote, not the old `outdated` probe.
- Dev servers and tests pin through `DSH_LAYERFS_CLI` (a build folder's
  `bin/layerfs`) and write nothing into any home but their private one.

## 4. Secrets live in the LayerFS home

Keys and passwords typed into the panel are written to owner-only files in the
secrets folder, and LayerFS is given only their `file:` references:

- Folder: config `secrets`, else `DSH_LAYERFS_SECRETS`, else **`<home>/secret`**
  (created 0700; files 0600).
- A bucket's keys are LayerFS's: dsh-layerfs passes them to `backup connect`
  (the secret on stdin) and writes no key file of its own. `bucket-<name>.key`
  files from earlier releases stay (the LayerFS CLI still reads them for its
  bucket records).
- PostgreSQL passwords keep their names (`pg-<store>--<random>.pw`, a new file
  per write). A machine's password counts as "saved by this host" only when it
  is a file in the secrets folder.
- `env:` references and `file:` references to files kept elsewhere still work;
  dsh-layerfs never copies those.
- Secret values never go into URLs, `buckets.json`, the views, logs or LayerFS
  records.

Consequence: a copy of the home carries its secrets. Copying, sharing or backing
up a home is now a sensitive act (§7).

## 5. Storage state lives in the LayerFS home

Everything the Storage page shows about a home comes from that home, so a
second client, or a fresh DSH install, pointed at it sees the same thing, and
switching homes never carries one home's state into another:

- **Buckets** are LayerFS's own records (`<home>/backup/`): the Storage view
  reads them with `home get --with tree` and each one's files with `backup list
  --bucket --detail`, and a Store's links from its `backups`. dsh-layerfs keeps
  only each bucket's last listing in memory. The Doctor page and the setup
  folder tree still leave buckets out (they are checked on Home › Buckets).
- **Jobs and statistics** are in client-neutral folders: `<home>/job/` (job
  tables, home check reports) and `<home>/stat/` (Store statistics, project
  ledgers, Store sizes, kept project stats), 0700, created with the home owner-only if it does not exist yet.
  They are named for what they hold, never for a client, so any service using
  the home reads and writes the same files.
- Limit: the job tables are rewritten whole by the host that owns the job, so
  two DSH servers using one home at the same time can drop each other's job
  history (never Stores, projects or backups). One server per home is the
  supported setup.

## 6. dsh-layerfs state

Superseded by `layerfs-folder.md`: the plugin's state is the DSH x LayerFS home
`~/.layerfs/dsh`.

## 7. What LayerFS has to adopt

dsh-layerfs cannot change LayerFS; these are changes to LayerFS's home design
(`layerfs/core/docs/proposals/host-platform-connections.md` §7.8 and §9):

1. Reserve `secret/`, `job/` and `stat/` in the home layout, with these file
   formats as the shared contract between clients. (`runtime/` is no longer
   dsh's: LayerFS answered with builds beside the CLI, item 4.)
2. Answered: `home get --with tree` lists the connected buckets without
   contacting them. Still asked (layerfs#1171): a bucket's URL and key id in a
   read.
3. Replace the guarantee "No secret is written to the home" with: secrets may
   live in `<home>/secret/` (0700, files 0600); reset, doctor and copying a home
   treat that folder deliberately.
4. Answered (2026-12-09, one root): no runtime install in the home. A CLI runs
   the host daemon and the Linux bundle beside itself; an in-process embedder
   names its build folder with `LAYERFS_BUILD`; machine records no longer name
   a daemon (`machine update --daemon` removed). dsh records only the CLI path
   (§3).

## 8. Open decisions

- **Moving an existing home.** LayerFS now has `layerfs home move <to>`; the
  home a server uses follows from its LayerFS folder (`layerfs-folder.md` §3).
- **Sharing with Connect.** Connect keeps its own home
  (`~/.layerfs-connect/home-2`). Pointing it at `~/.layerfs` is now a matter of
  pointing both at the same build folder (§3).
