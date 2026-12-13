// Shots for docs/guide/bucket.md: a bucket's page (Home › Buckets › <bucket>) and its Restore as… dialog.
// Taken on 3080's own home, read only: the page lists the bucket (`backup list`), menus and the dialog are
// opened, never submitted; nothing is backed up or restored.
// GUIDE_BUCKET: the bucket shown (default minio: linked copies, two that need a backup, files no Store uses).

const BUCKET = process.env.GUIDE_BUCKET ?? 'minio'
const tabs = (p) => p.locator('[class*=HomeHero_tabList][role=tablist]')
const page$ = (p) => p.locator(`[data-bucket-page="${BUCKET}"]`)
const table = (p) => page$(p).locator('[role=table]')
const firstOf = (p, sel) => table(p).locator(sel).first()

/** Home › Buckets › BUCKET, listed. */
async function bucketPage(page, h) {
  await h.home()
  await tabs(page).getByRole('tab', { name: /^Buckets\b/ }).click()
  await page.locator(`[data-bucket-row="${BUCKET}"]`).getByRole('button', { name: BUCKET, exact: true }).click()
  await page$(page).locator('[data-bucket-file]').first().waitFor({ timeout: 20000 })
  await h.wait(1500)
}

export default [
  {
    file: 'bucket-page', size: '1440x1000',
    run: bucketPage,
    callouts: [
      (p) => page$(p).locator('[data-bucket-head]'),
      (p) => page$(p).locator('[data-bucket-check]'),
      (p) => page$(p).locator('[data-bucket-facts]'),
      (p) => page$(p).locator('[data-bucket-filter]'),
      (p) => firstOf(p, '[data-bucket-file][data-state="store_changed"]'),
      (p) => firstOf(p, '[data-bucket-file][data-state="store_changed"] [data-backup-act]'),
      (p) => firstOf(p, '[data-bucket-file][data-state="unlinked"]'),
    ],
  },
  {
    file: 'bucket-file-menu', size: '1440x900',
    run: async (page, h) => {
      await bucketPage(page, h)
      const row = firstOf(page, '[data-bucket-file][data-state="unlinked"]')
      await row.scrollIntoViewIfNeeded()
      await row.getByRole('button', { name: /^Actions for / }).click()
      await page.getByRole('menuitem', { name: 'Restore as…' }).waitFor({ timeout: 5000 })
      await h.wait(400)
    },
  },
  {
    file: 'bucket-restore-as', size: '1440x900',
    run: async (page, h) => {
      await bucketPage(page, h)
      const row = firstOf(page, '[data-bucket-file][data-state="unlinked"]')
      await row.scrollIntoViewIfNeeded()
      await row.getByRole('button', { name: /^Actions for / }).click()
      await page.getByRole('menuitem', { name: 'Restore as…' }).click()
      await page.getByRole('dialog').waitFor({ timeout: 5000 })
      await h.wait(600)
    },
    clip: (p) => p.getByRole('dialog'),
    pad: 24,
  },
]
