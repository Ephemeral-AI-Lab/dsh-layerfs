// What a LayerFS project session's agent is told about its project, in the runtime
// context (the `layerfs:workspace` system-prompt context). Kept apart so it can be
// tested without a host.

/** The binding fields the text names. */
export interface PromptBinding {
  project?: string
  machine?: string
  branch?: string
  scratch: string
  state?: string
  /** The session's Sandbox for commands ({@link sessionSandboxName}). */
  sandbox?: string
}

export interface PromptOptions {
  /** Whether turn checkpoints are on (`checkpoints: turn`). */
  checkpoints: boolean
  /** Whether the agent is a subagent sharing its parent's Branch. */
  subagent?: boolean
}

const q = (value: string | undefined, missing = 'not set yet') => value ? JSON.stringify(value) : `(${missing})`

/**
 * The name of a session's Sandbox for commands (`$DSH_LAYERFS_SANDBOX`): one per
 * root conversation, stable across turns, restores and subagents, so the agent
 * reuses it instead of creating and removing one every turn. Never `dsh-…` (the
 * retired session Sandboxes an earlier build made, which the host removes).
 */
export function sessionSandboxName(sessionId: string): string {
  return `run-${sessionId.replace(/^session-/, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase().slice(0, 12)}`
}

/** The `## LayerFS project session` block for a bound (or binding) project session. */
export function projectContext(b: PromptBinding, options: PromptOptions): string {
  const lines = [
    '## LayerFS project session',
    'The project\'s files are in LayerFS on the session Branch, **not** in the local working directory: local `ls`, `cat` or `git status` see only scratch.',
    '',
    '| Setting | Value | In bash |',
    '| --- | --- | --- |',
    `| Project | ${q(b.project)} | \`$DSH_LAYERFS_PROJECT\` |`,
    `| Machine | ${q(b.machine, 'unknown')} | \`$DSH_LAYERFS_MACHINE\` |`,
    `| Session Branch | ${q(b.branch)} | \`$DSH_LAYERFS_BRANCH\` |`,
    `| Sandbox for commands | ${q(b.sandbox)} | \`$DSH_LAYERFS_SANDBOX\` |`,
    `| Local working directory (scratch, never saved) | ${q(b.scratch)} | \`pwd\` |`,
    '| LayerFS command / Node SDK | | `$DSH_LAYERFS_CLI` / `$DSH_LAYERFS_SDK` |',
    '',
    '- **Load the `dsh-layerfs` skill before your first LayerFS call** (once per conversation).',
    '- **Files:** read, search and change them with `file` calls on the session Branch; each change is saved at once.',
    '- **Commands** (build, test, install, git) run in a Workspace on the session Branch, in the Sandbox above: create it the first time `sandbox get` does not find it, and keep it for the whole conversation (never remove it at the end of a turn). dsh mounts nothing for you: mount, exec, commit, unmount in one bash call, with paths relative to the Workspace root, never its mount path.',
    '- **Installs and caches** go inside the Workspace and are committed, never into `HOME` or `/tmp`.',
    options.checkpoints && options.subagent
      ? '- **Checkpoints:** the main agent\'s turn end records the session Branch\'s head; your own turns record none.'
      : options.checkpoints
      ? '- **Checkpoints:** at the end of every turn in which the session Branch moved, dsh records its head as a checkpoint the user can restore (uncommitted Workspace changes are not in it). After a restore or a fork the session Branch has a new name, shown here.'
      : '- **Checkpoints are off:** your `file` changes and Workspace Commits are still saved on the session Branch; no restore points are recorded.',
    options.subagent
      ? '- **You are a subagent:** you share this project, Branch and Sandbox with the agent that started you. Work only on the files and Branch you were given, and report what you changed and committed.'
      : '- **Subagents** you start share this project, Branch and Sandbox. Give each one its own files, Branch and Workspace names.',
    '- **Local working directory:** notes and temporary files only; never clear it, never draft project files or build the project there.',
    '- **Before your turn ends,** unmount every Workspace you mounted. Work only in this project. The LayerFS paths the file policy lists as writable are for the LayerFS command itself: never read, write or `cd` into them directly.',
  ]
  return lines.join('\n')
}
