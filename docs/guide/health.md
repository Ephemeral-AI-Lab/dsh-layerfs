# Doctor

> **Where:** `LayerFS › Doctor` · **Opens from:** the Doctor button (shield icon) in the [Center nav bar](components.md#nav-bar); **Diagnose** on a machine, Store or Sandbox page · **Source:** see the end

![1 Doctor, 2 Logs and 3 Settings (isolated fixture data)](img/home-navigation.png)

*Isolated fixture data.*

The Doctor page shows the LayerFS home as places (the home, its machines, Stores, Sandboxes
and buckets) and what LayerFS's doctors last said about each node in them. Every finding shows
its cause, its evidence and a safe next step. The page keeps no check list of its own: what it
shows comes from LayerFS's `tree`, `doctor` and `verify` answers
([DESIGN-doctor.md](../design/DESIGN-doctor.md)). Opening the page runs no doctor.

Screenshots of this page are to be regenerated (`tools/guide/shots/health.mjs`).

## Layout

Two panes: a rail of places on the left and the selected place on the right.

| Part | What it is |
|---|---|
| Rail | **Home** (its folder), then **Machines**, **Stores** (PostgreSQL and sqlite together; a sqlite Store names its machine), **Sandboxes** and **Buckets**. Each place has one dot: its rollup, the worst status under it. A list LayerFS cut at 20 ends with ***n* more** |
| Header | The place's icon and name, its tree facts (engine or platform, state, counts), the rollup in words (**2 errors**, **1 warning**, **OK**, **Not checked**), **Check**, and **Verify data** on a Store. The home's header also says when it was last checked and how long it took |
| **This *kind*** | One row: the node's own verdict |
| Children | By kind. Machine: **Worker**, **Sandboxes**, **Stores here**, **Reaches**. Store: **Reached from**, **Projects**. Sandbox: **Daemons**, **Workspaces**. Home: **Problems** |

Machines, Stores and Sandboxes in a list link to their place (`›`). Workers, daemons,
Workspaces, projects and reaches are rows of their place.

## Rows and statuses

`● name  facts  check  Status ›`

| Status | Dot | Means |
|---|---|---|
| **OK** | filled green | Checked; nothing found |
| **Notice** | filled blue | Worth knowing (a stopped machine); its check and message stay in the row |
| **Warning** | filled amber | A finding box under the row |
| **Error** | filled red | A finding box under the row |
| **Not checked** | hollow ring | *Not checked: blocked by* a dependency (linked), or its reason: timed out, busy, answer lost, incomplete, cancelled |

A place's dot is its rollup, worst first: error, warning, not checked, notice, OK. Before any
result a place reads **Not checked**.

**Problems** (Home) lists every error and warning, and every node not checked for a reason,
from the last results: a path of links to its place and LayerFS's message. A node blocked by
another is left out; its blocker is listed.

## Findings and remedies

A finding box shows LayerFS's `message`, its `check` and its `evidence` values (hover one for
its key), then one of:

| Next step | What happens |
|---|---|
| A remedy button | Its label is its steps' verbs (**Settle and release**), its safety beside it. **read** and **safe** run on the press. **disruptive** and **destructive** turn the box into a confirmation with the remedy's impact, **Cancel** and the action (amber, or red for destructive); no modal |
| **No fix yet: *reason*** | LayerFS proved no remedy; its reason says what to do by hand |

A remedy's steps run in order as calls of LayerFS's call table, through the host
(`POST /api/doctor/remedies`). The shell `fix` line is never run. After the last step the
node's doctor runs again. A refused step ends it with LayerFS's words; a lost reply may have
worked, so nothing runs it again: check before trying again.

## Check and Verify data

| Control | Press → | LayerFS call | While it runs |
|---|---|---|---|
| **Check** | The selected place's doctor and everything under it | `<kind> doctor --detail --full --progress` (`workspace`, `project` without `--full`; a bucket's is `backup doctor`) | **Checking · *phase* · *done* of *total*** and **Stop**; dots change as each node finishes. **Stop** keeps what it reached (**Stopped: what it reached is shown.**) |
| **Verify data** | A Store's (header) or a project's (row, on hover or focus) data, read and checked; nothing changes | `store verify --progress`, `project verify --progress` | **Verifying · *layer* · *done* of *total*** and **Cancel**. Then each layer (**Physical**, **Structural**, **Content**), each problem with its check, object and the Branches that reach it, and how many more there are. A layer not reached is **Not checked**, never a problem |

The host keeps the last result of each place, so a reopened page shows it without running
anything.

| Route | LayerFS call |
|---|---|
| `GET /api/doctor/tree` | `home get --with tree --detail` (records only) |
| `GET /api/doctor/tree/<kind>/<name>` | `machine tree`, `store tree`, `sandbox tree` with `--full --detail` |
| `GET /api/doctor/results` | none: what the host keeps |
| `POST /api/doctor/runs`, `/runs/<id>/stop` | the doctors; Stop sends SIGTERM |
| `POST /api/doctor/remedies` | the remedy's steps, then the node's doctor |
| `POST /api/doctor/verifies`, `/verifies/<id>/stop` | `store verify`, `project verify`; Cancel sends SIGTERM |

States: **Reading the home…**; **Could not read the home** with **Try again**; **This LayerFS
has no doctor tree** (a LayerFS without `machine tree`, `store verify` and `workspace doctor`).

## Where next

- [Machine](machine.md), [Store](store.md), [Sandbox](sandbox.md), [Bucket](bucket.md):
  their **Diagnose** starts that place's doctor and opens this page on it.
- [Logs](logs.md): the doctor, verify and remedy calls this page ran.

## Source

`src/client/doctor/`: `DoctorPage.tsx` (rail, header, sections), `Row.tsx` (rows, finding box,
remedy confirmation, Problems, Verify), `model.ts` (verdicts, rollups, sections),
`use-doctor.ts` (calls and events), `Doctor.tsx` (the Diagnose buttons), `locale.ts`. Host:
`src/host/routes/doctor.ts`. Shared: `src/shared/doctor.ts`.
