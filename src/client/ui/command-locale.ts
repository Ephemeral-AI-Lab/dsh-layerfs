/**
 * Copy of the command blocks (CommandBlock.tsx): a Workspace's live terminal
 * and the commands the agents ran there. Spread into the shared files
 * dictionaries, so every area that draws them translates them.
 */
export const commandEn = {
  cb_commandLine: 'Command line {n}',
  cb_signal: '{signal}',
  cb_exit: 'exit {code}',
  cb_noExit: 'no exit code',
  cb_running: 'Running',
  cb_failed: 'Failed',
  cb_done: 'Done',
  cb_copy: 'Copy',
  cb_copied: 'Copied',
  cb_noOutput: 'No output',
  cb_collapse: 'Show less',
  cb_collapseAria: 'Show less output',
  cb_expand: 'Show {n} more lines',
  cb_expandAria: 'Show {n} more lines of output',
  cb_rerun: 'Run again',
  cb_cancel: 'Cancel',
  cb_sandbox: 'Sandbox: {text}',
  cb_ok: 'ok',
}

export const commandZh: typeof commandEn = {
  cb_commandLine: '命令第 {n} 行',
  cb_signal: '{signal}',
  cb_exit: '退出码 {code}',
  cb_noExit: '无退出码',
  cb_running: '运行中',
  cb_failed: '失败',
  cb_done: '完成',
  cb_copy: '复制',
  cb_copied: '已复制',
  cb_noOutput: '无输出',
  cb_collapse: '收起',
  cb_collapseAria: '收起输出',
  cb_expand: '展开另外 {n} 行',
  cb_expandAria: '展开另外 {n} 行输出',
  cb_rerun: '再次运行',
  cb_cancel: '取消',
  cb_sandbox: 'Sandbox：{text}',
  cb_ok: '成功',
}
