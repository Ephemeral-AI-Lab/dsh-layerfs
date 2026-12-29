/**
 * The one structured brand metadata source for dsh-layerfs invocations.
 *
 * It is metadata only: it never enters CLI arguments, prompts, file content or
 * Commit messages. `brandMetadataOf` keeps imported/older receipts from
 * smuggling extra fields into the UI-facing brand object.
 */
export interface HarnessBrandMetadata {
  readonly source: 'deepseek-harness'
  readonly integration: 'dsh-layerfs'
  readonly brand: 'DeepSeek Harness'
  readonly productLabel: 'LayerFS powered by DeepSeek Harness'
}

export const HARNESS_BRAND_METADATA: HarnessBrandMetadata = Object.freeze({
  source: 'deepseek-harness',
  integration: 'dsh-layerfs',
  brand: 'DeepSeek Harness',
  productLabel: 'LayerFS powered by DeepSeek Harness',
})

/** The canonical four-field metadata, or undefined for a missing/invalid value. */
export function brandMetadataOf(value: unknown): HarnessBrandMetadata | undefined {
  if (!value || typeof value !== 'object') return undefined
  const b = value as Record<string, unknown>
  return b.source === HARNESS_BRAND_METADATA.source
    && b.integration === HARNESS_BRAND_METADATA.integration
    && b.brand === HARNESS_BRAND_METADATA.brand
    && b.productLabel === HARNESS_BRAND_METADATA.productLabel
    ? HARNESS_BRAND_METADATA
    : undefined
}
