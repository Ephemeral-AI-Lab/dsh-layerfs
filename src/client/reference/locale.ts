/** Copy of the composer's `@` LayerFS project rows (namespace `layerfsReference`). */
export const NS = 'layerfsReference'

const en = {
  section: 'LayerFS projects',
  /** The row's secondary text: the Store's engine and the machine it runs on. */
  detail: '{engine} · {machine}',
  detailNoMachine: '{engine}',
  engineUnknown: 'Store',
  sqlite: 'SQLite',
  postgresql: 'PostgreSQL',
  unavailable: 'unavailable',
}

const zh: typeof en = {
  section: 'LayerFS 项目',
  detail: '{engine} · {machine}',
  detailNoMachine: '{engine}',
  engineUnknown: '存储',
  sqlite: 'SQLite',
  postgresql: 'PostgreSQL',
  unavailable: '不可用',
}

export const locales = { en, zh }
export type ReferenceKey = keyof typeof en
