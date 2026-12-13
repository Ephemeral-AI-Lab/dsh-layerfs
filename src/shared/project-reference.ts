/**
 * The `@` project reference's wire form (docs/specs/sessions-bind-by-use.md §4).
 *
 * The composer's `@` menu lists LayerFS projects beside DSH's file and session
 * references. A picked project is a reference chip; on send its codec writes
 * the canonical mention `@[<store>/<project>](layerfs-project:<store>/<project>)`
 * into the message, the way DSH's session reference writes
 * `@[label](dsh-session:…)`. The host's `agent/pre-step` listener turns each
 * mention back into readable `@<store>/<project>` text and adds one context
 * message naming the project, its Store, machine and how to work in it.
 * Nothing binds: a project joins the session only when a call uses it (§2.1).
 * Both faces share this module so the two halves agree on the form.
 */

/** The URI scheme of a project reference. */
export const PROJECT_REFERENCE_SCHEME = 'layerfs-project:'

/** The trigger source name; also the routing key of the reference's codec. */
export const PROJECT_REFERENCE_SOURCE = 'layerfs-project'

/** One project key, `<store>/<project>`: two non-empty segments without whitespace, brackets or parentheses. */
const KEY = /^[^\s/()[\]\\]+\/[^\s/()[\]\\]+$/u

/** Whether `key` is a `<store>/<project>` key the mention form can carry. */
export function isProjectKey(key: string): boolean {
  return KEY.test(key)
}

/**
 * The canonical mention the codec serializes a picked project to.
 * @param key - `<store>/<project>`.
 * @returns `@[<key>](layerfs-project:<key>)`.
 */
export function formatProjectMention(key: string): string {
  if (!isProjectKey(key)) throw new Error(`not a LayerFS project key: ${JSON.stringify(key)}`)
  return `@[${key}](${PROJECT_REFERENCE_SCHEME}${key})`
}

/** The readable text a mention leaves in the message, and the person's clipboard form. */
export function readableProjectMention(key: string): string {
  return `@${key}`
}

/** Text with its project mentions made readable, and the projects in first-mention order (deduplicated). */
export interface ParsedProjectMentions {
  readonly text: string
  readonly projects: readonly string[]
}

const MENTION = /@\[((?:\\.|[^\\\]])*)\]\(layerfs-project:([^\s)]*)\)/gu

/**
 * Find the project mentions in one message text. A mention whose URI is not
 * a project key stays as written (it is ordinary text, not a reference).
 * @param text - one user message's text block.
 * @returns readable text and the referenced project keys.
 */
export function parseProjectMentions(text: string): ParsedProjectMentions {
  const projects: string[] = []
  const out = text.replace(MENTION, (match, _label: string, key: string) => {
    if (!isProjectKey(key)) return match
    if (!projects.includes(key)) projects.push(key)
    return readableProjectMention(key)
  })
  return { text: out, projects }
}
