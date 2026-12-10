---
name: dsh-layerfs
description: Use in every LayerFS project session before the first LayerFS call. The project's files live in LayerFS, not in the local folder; this is how to read, change, run, save, branch and review them with the `layerfs` command ($DSH_LAYERFS_CLI) or the Node SDK ($DSH_LAYERFS_SDK).
---

# LayerFS: your project filesystem

This conversation works on one LayerFS project. Its files are in LayerFS, not in the
local folder you are in.

1. **Read and change files with `file` calls** on the session Branch. Each change is
   saved at once as a Commit.
2. **Run commands** (build, test, install, git) in a Workspace mounted on the session
   Branch, in the session's Sandbox: mount, exec, commit, unmount.
3. **Look at history** with `commit`, `branch` and `file history` calls.

Write project files straight onto the Branch. Don't draft them in the local folder,
and don't build or test on the local machine: nothing there is saved, and its
toolchain is not the Sandbox's.

## What you already have

Every bash call has these variables; there is nothing to install or configure.

| Variable | What it is |
| --- | --- |
| `DSH_LAYERFS_CLI` | The LayerFS command, bound to this app's LayerFS home |
| `DSH_LAYERFS_SDK` | The Node SDK (`@layerfs/node`), same home. Empty: use the command |
| `DSH_LAYERFS_PROJECT` | The project, `<store>/<project>` |
| `DSH_LAYERFS_BRANCH` | The session Branch: the project as this conversation has it. Empty: the project is not active; tell the user |
| `DSH_LAYERFS_MACHINE` | The machine the project runs on |
| `DSH_LAYERFS_SANDBOX` | The name of this conversation's Sandbox for commands ([the session Sandbox](#the-session-sandbox)) |
| `DSH_LAYERFS_CALLER`, `DSH_LAYERFS_TAG` | Who is calling and the log tag. Keep them: never `env -i` or override them |

## The command and the SDK

Start every bash call that uses the command with this line (shell variables don't
survive between bash calls). Never run a bare `layerfs` from `PATH`: it may be
another build, bound to another home.

```bash
layerfs() { "$DSH_LAYERFS_CLI" "$@"; }; P=$DSH_LAYERFS_PROJECT B=$DSH_LAYERFS_BRANCH M=$DSH_LAYERFS_MACHINE SB=$DSH_LAYERFS_SANDBOX
```

The SDK makes the same calls with the same results and refusals, in one Node process:
use it for loops and for calls that depend on earlier results. Load it only with
`await import(...)` in ESM, never `require` or a package name:

```bash
node --input-type=module <<'EOF'
const { default: layerfs } = await import(process.env.DSH_LAYERFS_SDK);
const P = process.env.DSH_LAYERFS_PROJECT, B = process.env.DSH_LAYERFS_BRANCH;
const page = await layerfs.file.glob(P, B, "src/**/*.ts", "/", { limit: 1000 });
for (const path of page.items) console.log(path);
EOF
```

- Command: positionals, then `--kebab-case` options; content on stdin or `--from <file>`;
  readable text on stdout, one line of JSON with `--json` (pass it when a script parses
  the answer). SDK: positionals, then one `{ snake_case }` object.
- A refusal: `{"error","message","fix?"}` on stderr and exit 125 (SDK: throws
  `LayerFSError` with `error`, `message`, `fix`). Exit 2: wrong arguments, nothing ran.
  Read `error` before your next call; nothing retries for you.
- `layerfs help <family> [<call>]` shows a call's arguments. List calls are paged:
  `--limit` (≤ 1000) and `--cursor` while the answer has `next_cursor`.
- **Paths:** `file` calls take project paths (`/src/app.js`). Inside a Workspace use
  paths relative to its root (`src/app.js`), never its mount path.
- Commit ids: the full id or a prefix of 8+ characters. `-m "<text>"` names a Commit:
  say the change or the step and its result (`"npm test (exit 1)"`).

## Which call for which job

| Job | Call |
| --- | --- |
| Read, list, find files | `file read`, `file list`, `file glob`, `file stat` on `$B` |
| Search text | `file grep "$P" "$B" '<text>' /src` (plain text; pass a narrow path or `--exclude node_modules`) |
| Change one or a few files | `file edit`, `file write`, `file mkdir`, `file mv`, `file cp`, `file rm` on `$B` |
| Change many files at once, all or nothing | `file apply` on `$B` |
| A codemod, a formatter, a generator, `npm install` | a command in a Workspace |
| An older version, another Branch or `main` | `file …` with `--at <commit>`, a Branch name or `main` |
| History | `commit list "$P" "$B"`, `commit get`, `commit diff`, `file history`, `file blame` |
| Try something apart, or parallel subagents | `branch fork`, [parallel work](references/rules/parallel.md); 4+ workers: [team runs](references/rules/team.md) |
| Publish to `main` | `branch publish`, **only when the user asks** ([branch](references/methods/branch.md#branch-publish)) |

`file` calls see what is saved on the Branch: every `file` write and Workspace Commit,
never a mounted Workspace's uncommitted changes.

```bash
layerfs file read "$P" "$B" /src/app.js --text            # 2000 lines or 48 KiB a call; next_line continues
layerfs file edit "$P" "$B" /src/cart.js --old-string 'retries = 3' --new-string 'retries = 1' -m "one retry"
layerfs file write "$P" "$B" /src/tax.js -m "add the tax table" <<'EOF'
export const TAX = 0.08;
EOF
```

- `file edit` replaces one exact, unique piece of text: read the lines first.
- A write needs its folder (`file mkdir`, or a `mkdir` change in `file apply`).
  `file apply` takes a JSON list (`{op:"write",path,content}`, `mkdir`, `mv`, `rm`)
  and makes one Commit.
- A Workspace shows `file` writes made after its mount only after its next Commit:
  make the writes a command needs before you mount for it.

## The session Sandbox

Commands run in a Workspace, and a Workspace lives in a Sandbox. This conversation has
one Sandbox, named `$SB` (`$DSH_LAYERFS_SANDBOX`). Create it the first time you need
to run a command, and keep using it in every later turn:

```bash
layerfs sandbox get "$SB" >/dev/null 2>&1 || layerfs sandbox create "$SB" --machine "$M" >/dev/null || exit 1
```

- **Keep it for the whole conversation.** Never remove it at the end of a turn or a
  task: the next turn reuses it. The user removes it, or asks you to.
- It starts with the machine's image: check your tools once (`command -v python3`).
  It never starts a machine: if the machine is down (`Unavailable`), tell the user.
- Refused `Failed` or `Unavailable` by host policy: don't retry; tell the user and use
  `file` calls.
- Another Sandbox only when `$SB` is full (16 Workspaces) or a team lane needs its own
  ([team runs](references/rules/team.md)); remove those extra ones when their work is done.

## Running commands

One Workspace per bash call: mount, exec, commit, unmount, all in that call.

```bash
ws=$SB:test-cart
layerfs workspace mount "$P" "$B" --sandbox "$SB" --name test-cart >/dev/null || exit 1
trap 'layerfs workspace unmount "$ws" >/dev/null' EXIT
layerfs workspace exec "$ws" 'timeout 110 npm test 2>&1' --stream; code=$?
layerfs workspace commit "$ws" -m "npm test (exit $code)" >/dev/null
```

- Name each Workspace for its step (`--name test-cart`); its handle is `$SB:<name>`.
  `Exists`: that name is still mounted.
- **Commit before you unmount**, a failing step too: what the commands wrote is saved
  by that Commit only. An unmount with changes left is refused `Dirty`. Unmount every
  Workspace you mounted before your turn ends.
- `--stream` prints the output and exits with the command's code (125: LayerFS
  refused). A non-zero exit is a result, not a refusal.
- No timeout of its own: wrap long commands in `timeout 110` (on `macos-host`:
  `perl -e 'alarm shift; exec @ARGV' 110 <command>`). Output arrives when the command
  ends; start, probe and stop a server in one exec.
- **Installs and caches go inside the Workspace** (`node_modules`, `.venv`, tool
  caches) and are committed, so the next mount has them; never into `HOME` or `/tmp`.
  Per-tool settings, the `docker` Sandbox's `PATH` and its small `/tmp`:
  [workspace](references/methods/workspace.md#the-sandboxs-environment).

## Checkpoints and restores

At the end of every main-agent turn in which `$B` moved, dsh records `$B`'s head as a
checkpoint the user can restore. A restore or a fork moves the session to a new
Branch: always use `$B` as it is now. A Workspace still on the old Branch saves
nothing for the session: commit it, unmount it, mount `$B` again.

## Rules

- **Leave dsh's Branches alone:** never name a Branch `dsh.…`, never write to a
  `dsh.…` Branch other than `$B` (forking from `$B` is fine).
- **Only this project.** Don't list or touch other projects, Stores, machines or
  backups. Never unmount another agent's Workspace or remove a Sandbox you didn't create.
- **A refusal is information.** One writer at a time per Store, so a write can be
  refused while another agent writes:
  - `Busy`, or `Failed` saying `busy before effect` / `Storage(Busy)`: nothing
    happened. `sleep $((2 + RANDOM % 6))` and run it again, at most 5 times.
  - `Unknown`: it may or may not have happened. Look first (`commit list`,
    `file stat`, `workspace status`, `sandbox get`), act again only if it did not land.
  - `Unresolved`: an earlier `Unknown` is still open; clear it through `fix`.
- **A merge conflict belongs to whoever merged or committed:** resolve or report it,
  never delete markers to pass ([conflicts](references/rules/conflicts.md)).
- **Generated files merge by `/.lww`:** in a new project, make sure `/.lww` holds
  `%include .gitignore` ([/.lww](references/rules/lww.md)).
- Keep secrets out of command lines: they are recorded in the call log.

## Reference pages

Read a page only when you need a call or a topic it covers.

| Page | Covers |
| --- | --- |
| [project](references/methods/project.md), [branch](references/methods/branch.md), [commit](references/methods/commit.md) | `project get/stats`; `branch list/get/fork/merge/publish/remove`; `commit list/get/diff` |
| [file](references/methods/file.md) | every `file` call, its options, results and refusals |
| [sandbox](references/methods/sandbox.md), [workspace](references/methods/workspace.md) | Sandbox and Workspace calls, exec limits, the Sandbox's environment |
| [parallel work](references/rules/parallel.md), [team runs](references/rules/team.md) | side Branches, subagents, many workers |
| [conflicts](references/rules/conflicts.md), [/.lww](references/rules/lww.md), [Rust and Cargo](references/rules/cargo.md) | conflicts, merge rules for generated files, Cargo |
