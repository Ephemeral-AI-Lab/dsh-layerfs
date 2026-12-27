// A LayerFS --json refusal follows any progress frames on stderr. Current
// builds call the code "error", older fixtures and builds called it "code".
export function cliRefusal(stderr) {
  try {
    const frame = JSON.parse(String(stderr ?? '').trimEnd().split('\n').at(-1))
    const code = frame?.error ?? frame?.code
    return typeof code === 'string' ? { ...frame, code } : null
  } catch { return null }
}
