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
}

export interface PromptOptions {
  /** Whether turn checkpoints are on (`checkpoints: turn`). */
  checkpoints: boolean
  /** Whether the agent is a subagent sharing its parent's Branch. */
  subagent?: boolean
}

const q = (value: string | undefined, missing = 'not set yet') => value ? JSON.stringify(value) : `(${missing})`

/** The `## LayerFS project session` block for a bound (or binding) project session. */
export function projectContext(b: PromptBinding, options: PromptOptions): string {
  const lines = [
    '## LayerFS project session',
    'This conversation works on a LayerFS project. The project\'s files are **not** in the local working directory: they live in LayerFS, on the session Branch. Local commands such as `ls`, `cat` or `git status` see only the local working directory.',
    '',
    '| Setting | Value | In bash |',
    '| --- | --- | --- |',
    `| Project | ${q(b.project)} | \`$DSH_LAYERFS_PROJECT\` |`,
    `| Machine | ${q(b.machine, 'unknown')} | \`$DSH_LAYERFS_MACHINE\` |`,
    `| Session Branch (the project as this conversation has it) | ${q(b.branch)} | \`$DSH_LAYERFS_BRANCH\` |`,
    `| Local working directory (scratch, never saved) | ${q(b.scratch)} | \`pwd\` |`,
    '| LayerFS command / Node SDK | | `$DSH_LAYERFS_CLI` / `$DSH_LAYERFS_SDK` |',
    '',
    '- **Load the `dsh-layerfs` skill before your first LayerFS call.** It has the commands, the Node SDK, history, Branches, Sandboxes, subagents, conflicts and limits.',
    '- **Files:** read, search and change them with `file` calls on the session Branch (`file read`, `file grep`, `file edit`, `file write`, `file apply`); each change is saved at once. Use a command instead only for a batch change with logic (a codemod, a formatter, a generator).',
    '- **Commands** (build, test, install, git) run in a Workspace mounted on the session Branch. dsh mounts nothing for you: where it runs is your choice (a Sandbox you create, or another place the skill describes). Mount, exec, commit, unmount. Use paths relative to the Workspace root, never its mount path.',
    '- **Installs and caches** (`node_modules`, `.venv`, Cargo\'s home and `target/`, tool caches) go inside the Workspace and are committed, so the next mount has them: never install into `HOME` or `/tmp`.',
    options.checkpoints && options.subagent
      ? '- **Checkpoints:** your `file` changes and Workspace Commits are saved on the session Branch at once; the main agent\'s turn end marks the checkpoint. Your own turns record none.'
      : options.checkpoints
      ? '- **Checkpoints:** your `file` changes and Workspace Commits are saved on the session Branch at once. At the end of every turn in which it moved, dsh records the Branch\'s head as a checkpoint the user can restore; uncommitted Workspace changes are not in it. After a restore the session Branch has a new name, shown here.'
      : '- **Checkpoints are off:** your `file` changes and Workspace Commits are still saved on the session Branch; no restore points are recorded.',
    options.subagent
      ? '- **You are a subagent:** you share this project and Branch with the agent that started you. Work only on the files and Branch you were given, run commands where you were told to, and report what you changed and committed.'
      : '- **Subagents** you start share this project and Branch. Give each one its own files, Branch and Workspace names, and tell it where to run commands, as the skill describes.',
    '- **Local working directory:** the user\'s folder, possibly shared with other sessions. Use it for notes and temporary files only and never clear it; nothing in it reaches the project. Never draft project files there to upload later, and never build or test the project on the local machine: write files on the Branch with `file` calls and build in a Workspace.',
    '- **Clean up what you made:** unmount every Workspace you mounted before your turn ends, and close the Sandboxes you created once you no longer need them; dsh closes nothing for you. Work only in this project; machines, Stores, backups and other projects are the user\'s. The LayerFS paths the file policy lists as writable are for the LayerFS command itself: never read, write or `cd` into them directly.',
  ]
  return lines.join('\n')
}
