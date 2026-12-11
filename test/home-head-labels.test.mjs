// Home's tablist and head-card tool group are named after what they hold:
// the tabs Projects, Stores and Machines (no Sandboxes tab), and the tools
// Logs, Settings and Refresh (no Doctor button), in both languages.
//   node --test test/home-head-labels.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { locales } from '../src/client/storage/locale.ts'

for (const [lang, t] of Object.entries(locales)) {
  test(`${lang}: the Home tablist names its three tabs, and only them`, () => {
    for (const key of ['ovProjects', 'ovStores', 'ovMachines']) assert.ok(t.ovTabs.includes(t[key]), `${t.ovTabs} names ${t[key]}`)
    assert.doesNotMatch(t.ovTabs, /Sandbox/)
  })
  test(`${lang}: the head card's tool group names Logs, Settings and Refresh, not Doctor`, () => {
    for (const key of ['navLogs', 'navSettings', 'refresh']) assert.ok(t.ovToolsLabel.includes(t[key]), `${t.ovToolsLabel} names ${t[key]}`)
    assert.doesNotMatch(t.ovToolsLabel, /Doctor|诊断/)
  })
}
