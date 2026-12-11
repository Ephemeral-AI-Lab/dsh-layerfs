// The write class of LayerFS main 746cff81b5 (`help --json` `form.writes`, calls.json v28
// `writes`), for tests that make call log lines and receipts by hand. Importing this sets it
// as the table in use (`setWriteClass`), as the host does once its CLI is discovered.
import { setWriteClass, writesCall } from '../src/shared/logs.ts'

export const WRITE_CALLS = new Set([
  'home.init', 'home.clear_log', 'home.move',
  'project.init', 'project.delete', 'project.hide_path',
  'branch.fork', 'branch.merge', 'branch.publish', 'branch.remove',
  'file.write', 'file.edit', 'file.rm', 'file.mkdir', 'file.mv', 'file.cp', 'file.apply',
  'sandbox.create', 'sandbox.remove',
  'workspace.mount', 'workspace.exec', 'workspace.cancel', 'workspace.commit', 'workspace.unmount',
  'machine.load_image', 'machine.prune', 'machine.start', 'machine.stop', 'machine.create', 'machine.remove', 'machine.update',
  'store.create', 'store.connect', 'store.disconnect', 'store.attach', 'store.detach', 'store.move', 'store.remove',
  'store.compact', 'store.upgrade', 'store.repair_mount_holders',
  'backup.connect', 'backup.disconnect', 'backup.create', 'backup.restore', 'backup.test_write',
])

setWriteClass(WRITE_CALLS)

/** Table rows (`help --json` `calls`) carrying the write class, for a fake discovery. */
export const writeRows = () => [...WRITE_CALLS].map((name) => {
  const [family, call] = name.split('.')
  return { family, call, args: [], options: [], form: { writes: true } }
})

/** A hand-made line or op with the `writes` mark the host gives it. */
export const marked = (line) => writesCall(line.argv?.length >= 2 ? line.argv : String(line.operation ?? '').split('.')) ? { ...line, writes: true } : line

export { writesCall }
