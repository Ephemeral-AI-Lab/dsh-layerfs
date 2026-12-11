/**
 * Copy of the sidebar's LayerFS surfaces (namespace `layerfsProjectList`): the
 * Center fold action and the "opening the conversation" pill. The sidebar's
 * project list is gone (docs/specs/sessions-bind-by-use.md §5).
 */
export const NS = 'layerfsProjectList'
const en = {
  foldCenter: 'Fold sidebar with LayerFS Center open',
  openingConversation: 'Opening the conversation',
}
const zh: typeof en = {
  foldCenter: '保持 LayerFS 中心打开并折叠侧栏',
  openingConversation: '正在打开对话',
}
export const locales = { en, zh }
export type ListT = (key: keyof typeof en, params?: Record<string, string | number>) => string
