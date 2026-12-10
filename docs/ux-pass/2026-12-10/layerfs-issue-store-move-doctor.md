# Draft LayerFS issue: after a host → machine `store move`, `project doctor` reports "no project record"

**LayerFS:** 2.0.0, the default home `~/.layerfs/home`.

**Where it showed:** in the dsh-layerfs verification pass on 2026-12-11. The Store page's Check integrity runs `project doctor` and showed the error. The CLI alone reproduces it.

## Repro

```bash
layerfs store create uxv-store2 --machine docker        # SQLite Store on docker
layerfs project init uxv-store2/uxv-p2 <dir>
layerfs project doctor uxv-store2/uxv-p2                # ok
layerfs store move uxv-store2 macos-host
layerfs project doctor uxv-store2/uxv-p2                # ok
layerfs store move uxv-store2 uxv-vm                    # a Lima machine
layerfs project doctor uxv-store2/uxv-p2                # error
```

The error reads:

```text
project.manifest: its manifest, as the machine uxv-vm holds it, is not complete: no project record
```

Moving the Store back to this computer and then to docker gives the same error, now "as the machine docker holds it".

## What holds

- `layerfs store verify uxv-store2` reports 0 problems.
- `layerfs project list` shows the project ready.
- A project created while its Store already sits on the machine passes doctor.

So the failure follows any move from this computer to a machine, whatever the target.

## Cause (read from the code)

- **What the doctor asks:** `project doctor`'s `project.manifest` probe asks the machine's worker for the project's manifest. The worker answers from `layerfs-inspect/src/doctor/probe/store/worker.rs` `manifest()`, which reads the project's entry in the worker's own root via `discovery::project` (`<root>/store/<store>/project/<name>/`). If that folder is absent, the answer is `NoSuchProject: no project record`.
- **What creates that entry:** only `project init` does, through `data/project/init/sqlite.rs` `make_entry` + `save_entry`, run where the Store sits.
- **What `store move` does** (`backend/sqlite/move_phases.rs`): from this computer to a machine, it sends and installs only the Store file. `complete_records` repairs records in this computer's home only. In the other direction, `retire` uses `StoreStep::Remove`, which deletes the Store's folder under the worker's root "with the project entries a worker keeps there". So entries are dropped when a Store leaves a machine, but never written when it arrives.
- **Confirmed on a second Store:** `tutorial` (moved host → docker on 2026-12-11) fails the same way for `tutorial/tiny-site`.

## Proposed fix

1. **The move:** in `move_phases.rs`, after `install` and before `record`, when the target is `Executor::Worker`, add one step that writes each project's entry on the target. For example a new `StoreStep::Entries`, carrying each project's `manifest`/`installed` from this computer's records (completed first by `complete_records`); the worker runs `make_entry` + `save_entry` under its root for each. Machine → this computer needs nothing new: `complete_records` already covers that side.
2. **Stores already moved:** they need a repair path, because moving back and forth does not help. Either give the `project.manifest` probe a fix that runs the same step, or run it from `store verify --repair`.
3. **Tests:** a move test (host → worker), then `project doctor` passes; and a repair test for a Store moved before the fix.

Not yet checked: whether anything besides doctor (a Sandbox mount on that machine) reads these entries. If something does, mounts of moved projects may fail too, which would make this more than a false positive.

## Expected

After `store move`, the project passes `project doctor` on its new machine. Or, if the record is meant to be rebuilt lazily, doctor does not report an error before that happens.

## Clean-up

The test Stores were removed.
