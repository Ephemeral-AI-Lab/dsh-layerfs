/**
 * One lane per agent (design spec: neutral, the name tells agents apart): the same name gets the same lane (`--lane-0` …
 * `--lane-5`, sandbox.module.css and terminal.module.css) in every list and
 * terminal, whatever order the agents appear in.
 */
export const LANES = 6

/** The lane of `key` (an agent's name or id): a small string hash, mod `LANES`. */
export function laneIndex(key: string): number {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0) % LANES
}

/** The lane colour of `key` as a CSS value. */
export const laneColor = (key: string): string => `var(--lane-${laneIndex(key)})`
