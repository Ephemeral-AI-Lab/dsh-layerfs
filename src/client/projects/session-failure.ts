/**
 * Localized PostgreSQL & Store failure descriptions for session lists, project
 * rows, and ProjectDialog (issues #199 / #203). Every Store-side failure points
 * to the Store page (`store:<name>`), never the non-existent "Storage page".
 */
import { classifyPgFailure, missingPrivilege, type PgFailureKind, type SessionFailure, type SessionFailureCode } from '../../shared/pg-failure.ts'
import type { StoreRow } from '../storage/types.ts'

export const SESSION_FAILURE_EN = {
  sfOpenStore: 'Open Store',
  sfShortNoLogin: 'No password',
  sfShortOutdated: 'Outdated record',
  sfShortWrongLogin: 'Wrong password',
  sfShortPrivilege: 'Missing privilege',
  sfShortUnreachable: 'Server unreachable',
  sfShortDaemonDns: 'Address not resolved',
  sfShortStoreMismatch: 'Wrong database',
  sfShortBroken: 'Store broken',
  sfShortRemoved: 'Store removed',
  sfShortBusy: 'Store busy',
  sfShortMachine: 'Machine blocked',
  sfPgNoLogin: 'Store {store} has no saved password. Give one with Edit connection on its Store page.',
  sfPgOutdated: 'Store {store}’s record is outdated. Check or reconnect it on its Store page.',
  sfPgWrongLogin: 'PostgreSQL rejected the user or password for Store {store}. Fix them with Edit connection on its Store page.',
  sfPgPrivilege: 'The PostgreSQL user for Store {store} lacks {privilege}. Grant it, or change the user with Edit connection on its Store page.',
  sfPgPrivilegeGeneric: 'The PostgreSQL user for Store {store} lacks required database privileges. Grant access, or change the user with Edit connection on its Store page.',
  sfPgUnreachable: 'Cannot reach the PostgreSQL server for Store {store}. Check the server and connection on its Store page.',
  sfPgDaemonDns: 'The LayerFS daemon could not resolve the PostgreSQL host for Store {store}. Check the server address on its Store page (on Linux, prefer 127.0.0.1 over localhost).',
  sfPgStoreMismatch: 'The PostgreSQL database does not match Store {store}. Check its connection on the Store page.',
  sfStoreRemoved: 'Store {store} was removed from this LayerFS home.',
  sfStoreMissingFile: 'The file of Store {store} is missing. Check it on its Store page.',
  sfStoreBroken: 'Store {store} is broken. Check and repair it on its Store page.',
  sfStoreBusy: 'Store {store} is busy with another operation. Try again once it finishes.',
  sfStoreUnresolved: 'LayerFS cannot verify Store {store} right now. Check it on its Store page.',
  sfMachineBlocked: 'Machine {machine} is not available right now. Check it on the Machines page.',
  sfShortOtherBuild: 'Other LayerFS build',
  sfMachineOtherBuild: 'Machine {machine} runs LayerFS build {worker}; dsh’s CLI is build {expected}. Start it with this build on Machines › {machine} (Start with this build), which closes {closes}.',
  sfMachineBlockedOutdated: 'Machine {machine} runs another LayerFS build than dsh’s CLI. Start it with this build on Machines › {machine} (Start with this build), which closes the Sandboxes on it.',
  sfBuildUnknown: 'unknown',
  sfClosesMany: 'the {n} Sandboxes on it',
  sfClosesOne: 'the Sandbox on it',
  sfClosesNone: 'any Sandbox on it (none now)',
  sfClosesSome: 'the Sandboxes on it',
}

export const SESSION_FAILURE_ZH: typeof SESSION_FAILURE_EN = {
  sfOpenStore: '打开 Store',
  sfShortNoLogin: '缺少密码',
  sfShortOutdated: '记录已过时',
  sfShortWrongLogin: '密码错误',
  sfShortPrivilege: '缺少权限',
  sfShortUnreachable: '连不上服务器',
  sfShortDaemonDns: '地址无法解析',
  sfShortStoreMismatch: '数据库不匹配',
  sfShortBroken: 'Store 损坏',
  sfShortRemoved: 'Store 已移除',
  sfShortBusy: 'Store 忙碌',
  sfShortMachine: '机器不可用',
  sfPgNoLogin: 'Store {store} 没有已保存的密码。请在其 Store 页面通过“编辑连接”填写。',
  sfPgOutdated: 'Store {store} 的记录已过时。请到 Store 页面检查或重新连接。',
  sfPgWrongLogin: 'PostgreSQL 拒绝了 Store {store} 的用户或密码。请在其 Store 页面通过“编辑连接”修改。',
  sfPgPrivilege: 'Store {store} 的 PostgreSQL 用户缺少 {privilege} 权限。请授予权限，或在其 Store 页面通过“编辑连接”更换用户。',
  sfPgPrivilegeGeneric: 'Store {store} 的 PostgreSQL 用户缺少所需数据库权限。请授予权限，或在其 Store 页面通过“编辑连接”更换用户。',
  sfPgUnreachable: '无法连接到 Store {store} 的 PostgreSQL 服务器。请到 Store 页面检查服务器和连接。',
  sfPgDaemonDns: 'LayerFS 守护进程无法解析 Store {store} 的主机名。请到 Store 页面检查地址（Linux 上建议使用 127.0.0.1 而非 localhost）。',
  sfPgStoreMismatch: '连接的 PostgreSQL 数据库与 Store {store} 不匹配。请到 Store 页面检查连接。',
  sfStoreRemoved: 'Store {store} 已从当前 LayerFS 主目录中移除。',
  sfStoreMissingFile: 'Store {store} 的文件丢失。请到 Store 页面检查。',
  sfStoreBroken: 'Store {store} 已损坏。请到 Store 页面检查并修复。',
  sfStoreBusy: 'Store {store} 正忙于其他操作，请稍后重试。',
  sfStoreUnresolved: 'LayerFS 目前无法验证 Store {store}。请到 Store 页面检查。',
  sfMachineBlocked: '机器 {machine} 当前不可用。请到“机器”页面检查。',
  sfShortOtherBuild: '其他 LayerFS 构建',
  sfMachineOtherBuild: '机器 {machine} 运行的是 LayerFS 构建 {worker}；dsh 的 CLI 是构建 {expected}。请在“机器 › {machine}”中“用此构建启动”，这会关闭{closes}。',
  sfMachineBlockedOutdated: '机器 {machine} 运行的 LayerFS 构建与 dsh 的 CLI 不同。请在“机器 › {machine}”中“用此构建启动”，这会关闭其上的 Sandbox。',
  sfBuildUnknown: '未知',
  sfClosesMany: '其上的 {n} 个 Sandbox',
  sfClosesOne: '其上的 Sandbox',
  sfClosesNone: '其上的 Sandbox（当前没有）',
  sfClosesSome: '其上的 Sandbox',
}

export type SessionFailureKey = keyof typeof SESSION_FAILURE_EN
export type SessionFailureT = (key: SessionFailureKey, params?: Record<string, string | number>) => string

export interface LocalizedFailure {
  code: SessionFailureCode
  short: string
  message: string
  store?: string
  openStore: boolean
  openMachines: boolean
}

function codeFromPgKind(kind: PgFailureKind | null, raw: string): SessionFailureCode | null {
  switch (kind) {
    case 'record': return /outdated/i.test(raw) ? 'pg_outdated' : 'pg_no_login'
    case 'login': return 'pg_wrong_login'
    case 'privilege': return 'pg_privilege'
    case 'server': return 'pg_unreachable'
    case 'daemon_dns': return 'pg_daemon_dns'
    case 'store': return 'pg_store_mismatch'
    default: return null
  }
}

/** Infer a structured failure from a StoreRow when it is unavailable or all checked PostgreSQL reaches failed. */
export function pgStoreFailure(store: StoreRow | undefined): SessionFailure | null {
  if (!store || store.kind !== 'postgresql') return null
  if (store.state === 'broken') {
    if (store.postgresql?.passwordSaved === false) {
      return { code: 'pg_no_login', store: store.name, reason: store.reason ?? undefined, detail: store.message ?? undefined }
    }
    if (store.reason === 'outdated') return { code: 'pg_outdated', store: store.name, reason: 'outdated', detail: store.message ?? undefined }
    const kind = classifyPgFailure(undefined, store.message ?? undefined)
    const code = codeFromPgKind(kind, store.message ?? '') ?? 'store_broken'
    return { code, store: store.name, reason: store.reason ?? undefined, detail: store.message ?? undefined }
  }
  if (store.state === 'blocked') {
    const machine = store.blockedBy?.machine
    if (machine) return { code: 'machine_blocked', store: store.name, machine, reason: store.blockedBy?.reason, detail: store.message ?? undefined }
    return { code: 'store_unresolved', store: store.name, detail: store.message ?? undefined }
  }
  if (store.state === 'busy') return { code: 'store_busy', store: store.name, detail: store.message ?? undefined }
  if (store.state !== 'ready') return { code: 'store_unresolved', store: store.name, detail: store.message ?? undefined }
  // the host's own check first, then the attached machines when none of them reached the database
  const host = store.postgresql?.host
  const rows = store.attached ?? []
  const first = host && !host.ok ? host : !rows.some((c) => c.reached === 'ok') ? rows.find((c) => c.reached === 'failed')?.reach ?? undefined : undefined
  if (first) {
    const err = first.error ?? undefined
    const kind = classifyPgFailure(undefined, err)
    const code = codeFromPgKind(kind, err ?? '') ?? 'pg_unreachable'
    return { code, store: store.name, detail: err }
  }
  return null
}

/** Infer a SessionFailure from a raw/legacy error string when structured `failure` is absent. */
export function inferSessionFailure(raw: string | null | undefined, store?: string | null, storeRow?: StoreRow, kind?: string | null): SessionFailure | null {
  const text = (raw ?? '').trim()
  // PostgreSQL wording only for a PostgreSQL Store, or one of unknown kind (neither its row nor its kind given)
  const storeKind = storeRow?.kind ?? kind
  const allowPg = !storeKind || storeKind === 'postgresql'
  if (text) {
    if (allowPg) {
      const kind = classifyPgFailure(undefined, text)
      const code = codeFromPgKind(kind, text)
      if (code) return { code, store: store ?? storeRow?.name ?? undefined, detail: text }
    }
    if (/was removed from this LayerFS home/i.test(text)) return { code: 'store_removed', store: store ?? undefined, detail: text }
    if (/file of Store\s+.+\s+is missing/i.test(text)) {
      return { code: 'store_missing_file', store: store ?? undefined, detail: text }
    }
    if (/is busy/i.test(text)) return { code: 'store_busy', store: store ?? undefined, detail: text }
  }
  if (storeRow && (!text || /file of Store|outdated|PostgreSQL|SQLSTATE|lacks\s+|Storage page|Store page/i.test(text))) {
    return pgStoreFailure(storeRow)
  }
  return null
}

/** Format a structured (or inferred) session/Store failure in the active UI locale. */
export function formatSessionFailure(
  failure: SessionFailure | null | undefined,
  rawError: string | null | undefined,
  t: SessionFailureT,
  fallbackStore?: string,
  storeRow?: StoreRow,
  /** The Store's kind where its row is not at hand (a project table row). */
  kind?: string | null,
): LocalizedFailure | null {
  const f = failure ?? inferSessionFailure(rawError, fallbackStore, storeRow, kind)
  if (!f) return null
  const store = f.store || fallbackStore || storeRow?.name || '?'
  const machine = f.machine || '?'
  switch (f.code) {
    case 'pg_no_login':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortNoLogin'), message: t('sfPgNoLogin', { store }) }
    case 'pg_outdated':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortOutdated'), message: t('sfPgOutdated', { store }) }
    case 'pg_wrong_login':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortWrongLogin'), message: t('sfPgWrongLogin', { store }) }
    case 'pg_privilege': {
      const priv = missingPrivilege(f.detail ?? rawError ?? undefined)
      return {
        code: f.code, store, openStore: true, openMachines: false,
        short: t('sfShortPrivilege'),
        message: priv ? t('sfPgPrivilege', { store, privilege: priv.privilege }) : t('sfPgPrivilegeGeneric', { store }),
      }
    }
    case 'pg_unreachable':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortUnreachable'), message: t('sfPgUnreachable', { store }) }
    case 'pg_daemon_dns':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortDaemonDns'), message: t('sfPgDaemonDns', { store }) }
    case 'pg_store_mismatch':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortStoreMismatch'), message: t('sfPgStoreMismatch', { store }) }
    case 'store_removed':
      return { code: f.code, store, openStore: false, openMachines: false, short: t('sfShortRemoved'), message: t('sfStoreRemoved', { store }) }
    case 'store_missing_file':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortBroken'), message: t('sfStoreMissingFile', { store }) }
    case 'store_broken':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortBroken'), message: t('sfStoreBroken', { store }) }
    case 'store_busy':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortBusy'), message: t('sfStoreBusy', { store }) }
    case 'store_unresolved':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortBroken'), message: t('sfStoreUnresolved', { store }) }
    case 'machine_blocked':
      // a machine LayerFS marked `outdated` blocks its Stores: its worker is of another build, which a person's Start with this build replaces (#92)
      if (f.reason === 'outdated') return { code: f.code, store, openStore: false, openMachines: true, short: t('sfShortOtherBuild'), message: t('sfMachineBlockedOutdated', { machine }) }
      return { code: f.code, store, openStore: false, openMachines: true, short: t('sfShortMachine'), message: t('sfMachineBlocked', { machine }) }
    case 'machine_other_build': {
      const n = f.sandboxes
      const closes = n == null ? t('sfClosesSome') : n === 0 ? t('sfClosesNone') : n === 1 ? t('sfClosesOne') : t('sfClosesMany', { n })
      return {
        code: f.code, store, openStore: false, openMachines: true, short: t('sfShortOtherBuild'),
        message: t('sfMachineOtherBuild', { machine, worker: f.worker || t('sfBuildUnknown'), expected: f.expected || t('sfBuildUnknown'), closes }),
      }
    }
    case 'store_unknown':
      return { code: f.code, store, openStore: true, openMachines: false, short: t('sfShortBroken'), message: t('sfStoreBroken', { store }) }
  }
}
