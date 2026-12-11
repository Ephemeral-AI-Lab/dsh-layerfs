# Doctor

> **Where:** no page of its own. Doctors start from buttons and menu items on Home, a machine page, a Store page and a machine's Workspaces tab, and their answer shows in Center's **doctor bar** at the top of the page · **Source:** see the end

LayerFS has a doctor for each kind of thing it keeps: the home, a machine, a Store and a
Sandbox. A doctor checks its thing and everything under it, and says what it found. Here
you press the button beside the thing you want checked, and you stay on its page while the
doctor runs. When it ends, the doctor bar shows LayerFS's answer: no problems, or each
problem in LayerFS's own words. Opening a page never runs a doctor, except the home check
described under [Home checks](#home-checks).

![Where the home's doctor starts: 1 Diagnose this host, 2 Refresh](img/health-overview.png)

| # | Component | What it is |
|---|---|---|
| 1 | **Diagnose this host** | On `LayerFS › Home`, Machines tab, at the right end of the tab bar: runs the home's doctor |
| 2 | Refresh | In the head card: reads Home again and runs the home's doctor again |

## Starting a doctor

Each button runs one doctor, one attempt, through the host (`POST /api/doctor/runs`). A
thing already being checked is not checked twice: a second press follows the run already
going. The button shows a spinning dot and is off until its run ends.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| **Diagnose this host** | A check mark and its label, on Home's Machines tab ([Home › Machines](home.md#machines)) | Press → the home's doctor runs; the doctor bar says **Diagnosing This host…**, then its answer | `home doctor --detail --full --progress` | a spinning dot while it runs; its tip names why a press was refused |
| Refresh | A circular arrow in Home's head card ([Home › Head card](home.md#head-card)) | Press → Home reads its Stores, projects and machines again and the home's doctor runs again; no doctor bar | the Home reads and `home doctor --detail --full --progress` | a dot and **Home checks are running** while it runs; its tip ends with **Checked *ago*** |
| **Diagnose** (machine) | An item in a machine page's ⋯ menu (**Machine actions**, [Components › Machine menu](components.md#machine-menu)); **Run diagnostics** on the host machine's Overview, and in a machine's Peek on Home when the machine needs you | Press → that machine's doctor runs; the doctor bar names **Machine *name*** | `machine doctor --detail --full --progress -- <machine>` | as above |
| **Check integrity** | A link after **Health** in a Store page's head ([Store](store.md)) | Press → that Store's doctor runs; the doctor bar names **Store *name*** | `store doctor --detail --full --progress -- <store>` | as above |
| **Diagnose** (Sandbox) | An item in a Sandbox's ⋯ menu (**More for *sandbox***: **Mount a Workspace**, **Diagnose**, **Delete**), on a machine page's Workspaces tab ([Machine › Workspaces](machine.md#workspaces)) | Press → that Sandbox's doctor runs; the doctor bar names **Sandbox *name*** | `sandbox doctor --detail --full --progress -- <sandbox>` | as above |
| **Diagnose *machine*** | A [fix button](components.md#fix-buttons) where LayerFS's fix for a machine is to run its doctor | Press → that machine's doctor runs, as **Diagnose** | `machine doctor --detail --full --progress -- <machine>` | — |

A doctor only reads. It changes nothing, and nothing here runs a fix: where LayerFS names a
fix, the page that shows the problem carries it (see [Fix buttons](components.md#fix-buttons)).

## Doctor bar

![The doctor bar (1) after Check integrity (2) on a Store page](img/health-store.png)

The bar sits under the [nav bar](components.md#nav-bar) on every Center page. It shows the
newest doctor started from this window, so a new press replaces it, and it stays while you
move between Center pages until you close it.

| Component | What it shows | Interaction → result | LayerFS call | States |
|---|---|---|---|---|
| 1 Doctor bar | A dot and one line: **Diagnosing *what*…**, then ***what*: no problems found.**, ***what*: 1 problem.** or ***what*: *n* problems.** Under a count, one line per problem: the node it is about (`store:lab`, `machine:docker`, …) and LayerFS's message | — | the run's `doctor-run` events (no call of its own) | grey with a moving dot while it runs; green with no problems; amber with problems; red when a problem is an error |
| ***what*: the doctor gave no answer (*reason*).** | Red: the doctor ended without an answer, with why (it timed out, was stopped, or LayerFS refused) | Press the button again to retry | — | — |
| × | **Close** | Press → the bar goes away; the run's answer is still the host's last for that thing | — (local) | — |
| 2 **Check integrity** | The button that started this run | see [Starting a doctor](#starting-a-doctor) | `store doctor` | — |

*What* is **This host** for the home's doctor, or the kind and the name (**Store hostmode-demo**,
**Machine docker**, **Sandbox box**) for the others.

## Home checks

Home runs the home's doctor once by itself, when the host has no answer from it yet (the
first time Home opens after the host starts), and again on each press of the head card's
Refresh. That run shows no doctor bar: its only signs are the Refresh button's dot while it
runs and **Checked *ago*** in its tip. Problems a page can show on its own (a failed job, a
machine that is not answering, a broken Store) are on the
[head card's status line](home.md#head-card) whether or not a doctor ran.

## Variants

- **A doctor that takes too long** is stopped by the host and reported as no answer, with
  its reason. Press again to retry.
- **Several doctors at once.** The host runs up to four doctor calls at a time; the bar
  follows the newest one you started.

## Modals opened here

None. A doctor asks nothing before it runs, and the bar is not a dialog.

## States and signals

- **A spinning dot on a Diagnose button**: its doctor is running; the button is off until it ends.
- **The doctor bar, grey**: running. **Green**: nothing found. **Amber** or **red**: read each
  line; the thing's own page has its fix, if LayerFS names one.
- **Refresh with a dot**: the home checks are running.

## Where next

- [Home](home.md): **Diagnose this host** and Refresh.
- [Machine](machine.md): ⋯ › **Diagnose**, and the Workspaces tab's Sandbox menu.
- [Store](store.md): **Check integrity**.
- [Logs](logs.md): the doctor calls a press ran.

## Source

`src/client/doctor/Doctor.tsx` (the Diagnose button, the doctor bar), `use-doctor-count.ts`
(the home checks), `locale.ts`. Buttons: `src/client/storage/HomeOverview.tsx`,
`StorePage.tsx`, `StoreSummary.tsx`, `MachineWorkspaces.tsx`, `src/client/machines/MachineDetail.tsx`,
`Board.tsx`. Host: `src/host/routes/doctor.ts`. Shared: `src/shared/doctor.ts`. Shots:
`tools/guide/shots/health.mjs`.
