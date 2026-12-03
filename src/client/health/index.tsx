/**
 * Health area of dsh-layerfs: the Center's Health page is the Doctor page
 * (../doctor/DoctorPage.tsx): the home as places from LayerFS's `tree`
 * answers (`GET /api/doctor/tree`), with what LayerFS's doctors and verify
 * last said about each node (`/api/doctor/runs`, `/api/doctor/results`,
 * `/api/doctor/verifies`). Opening it runs no doctor.
 */
import type { ReactNode } from 'react'
import type { LayerfsApi } from '../api.ts'
import { DoctorPage } from '../doctor/DoctorPage.tsx'
import type { DoctorT } from '../doctor/locale.ts'
import type { StorageT } from '../storage/locale.ts'

/** The Health page's body, shown as a Center page (`health`). */
export function HealthView({ api, t, ts, refreshKey }: {
  api: LayerfsApi
  t: DoctorT
  ts: StorageT
  refreshKey?: number
}): ReactNode {
  return <DoctorPage api={api} t={t} ts={ts} refreshKey={refreshKey ?? 0} />
}
