// Shots for docs/guide/health.md: Center's Doctor page (rail of places, the selected place's pane).
// It runs one read-only doctor (`store doctor guide-notes`) when the Store has no result yet, so its
// pane shows checked rows. No remedy is pressed and no data is verified.
const STORE = 'guide-notes'

const pane = (p) => p.locator('section[aria-labelledby="doctor-pane-title"]')
const rail = (p) => p.getByRole('navigation', { name: 'Places' })

/** Center's Doctor page, from Center's navigation bar (its tool group), on Home. */
async function doctor(page, h) {
  await h.home()
  await page.locator('header[aria-label="Home navigation"]').getByRole('button', { name: 'Doctor', exact: true }).click()
  await rail(page).waitFor({ timeout: 20000 })
  await rail(page).getByRole('button', { name: /^Home/ }).click()
  await h.wait(1200)
}

/** guide-notes selected and checked (once, only when it has no result yet). */
async function storeChecked(page, h) {
  await doctor(page, h)
  const item = rail(page).getByRole('group', { name: 'Stores' }).getByRole('button', { name: new RegExp(`^${STORE}`) })
  await item.click()
  await h.wait(800)
  // the rail item's name ends with its rollup in words
  if (/Not checked$/.test((await item.textContent()) ?? '')) {
    await pane(page).getByRole('button', { name: 'Check', exact: true }).click()
    await pane(page).getByRole('button', { name: 'Stop', exact: true }).waitFor({ state: 'detached', timeout: 60000 }).catch(() => {})
    await h.wait(2000)
  }
}

export default [
  {
    file: 'health-overview',
    run: doctor,
    callouts: [
      (p) => rail(p),
      (p) => rail(p).getByRole('button', { name: /^Home/ }),
      (p) => pane(p).locator('#doctor-pane-title'),
      (p) => pane(p).getByRole('button', { name: 'Check', exact: true }),
    ],
  },
  {
    file: 'health-store',
    run: storeChecked,
    callouts: [
      (p) => pane(p).locator('#doctor-pane-title'),
      (p) => pane(p).getByRole('button', { name: 'Verify data', exact: true }),
      (p) => pane(p).getByRole('button', { name: 'Check', exact: true }),
    ],
    clip: (p) => pane(p),
    pad: 24,
  },
]
