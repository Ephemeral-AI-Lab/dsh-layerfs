import { readFileSync } from 'node:fs'

// The generated patch lives in the dev directory, which may be outside this checkout.
// Expand only the fake model's marker, leaving custom overlays and !!js tags intact.
export function devOverlay(file, root = new URL('..', import.meta.url)) {
  if (!file) return '[]\n'
  return readFileSync(file, 'utf8').replace(/^([ \t]*name: )__DSH_LAYERFS_FAKE_LLM__$/m, (_, key) => {
    const plugin = new URL('dev/fake-llm/index.js', root)
    return key + JSON.stringify(plugin.href)
  })
}
