# Issues found recording tutorials 3–5 (2026-12-11)

Three agents did tutorials 3 (machines and Stores), 4 (code in and out) and 5 (parallel work)
for real on 3080, with PR #95 served. Tags show which tutorial hit each issue. Most severe first.

## Bugs

1. **Fork at a turn in Chat makes a non-LayerFS session** (T5). "Branch into a new conversation"
   on a turn opens a copy with no binding, no checkpoints, no `DSH_LAYERFS_*` env and no sidebar
   row; its agent wrote into the parent session's scratch folder, on no Branch.
2. **No fork at an earlier turn, no restore in the UI** (T5). Sidebar ⋯ › Fork always forks at the
   last turn; the Turn checkpoint inspector only offers "Open in History". The host has
   `checkpoints.restore` and `checkpoints.branch`, no client calls them.
3. **Workspace ✕ unmounts with `--discard --force`, no confirmation, then selects another
   agent's Workspace** (T4, T5). Labelled only "Close <name>"; the next ✕ lands on someone else's
   work. In Split view the same ✕ only hides the pane. The ⋯ menu has no Unmount.
4. **Mount from a machine's Workspaces tab never offers PostgreSQL Stores** (T3). "No Store is on
   t3-box" while t3-pg is attached and reachable there; on docker only SQLite Stores are listed.
   The project page's Mount dialog shows the same false warning but works.
5. **For a PostgreSQL project, "Where it runs" lists every Sandbox in the home** (T3), including
   machines not attached to the Store, with no machine names.
6. **Stats is stale right after a Commit** (T4): "1 saves" with 2 Commits 3 s after; correct 45 s
   later. The imported project's bytes count under "rest of the Store".
7. **Sizes disagree** (T3, T4): Stats "Store file 324 KB" vs Store page "Size 17.0 KB"; "Size 0 B"
   after compaction while the file is 268 KiB; "freed 49.2 KB" larger than the size before;
   Move dialog 538 KB vs header 431 B; counters show "0 Branches · 0 B" with Branches present.
8. **"Write layer 77.8 KB" is the same for every Workspace**, fresh or edited (T4, T5).
9. **Import › Browse opens a native macOS folder chooser on the host**, even from a headless
   browser, and fills the field with whatever it returns (T4).
10. **Export picker's map controls render outside the dialog**, bottom right over Home (T4).
11. **"Open on Sandbox page" does nothing**; Jump to a Sandbox lands on the machine's Workspaces
    tab (T5). "Include other branches" in file History changes nothing (T5).

## Wrong defaults and missing feedback

12. **Dialogs preselect other people's things** (T4, T5): Mount starts on another agent's
    `e2e-s94 · work-fork-ab`; Import starts on Store `tutorial` ("last used"); choosing New SQLite
    Store moves Machine from docker to macos-host.
13. **Detach** (T3): the disabled ✕ looks enabled and explains only in a native tooltip
    ("1 Sandboxes … close them"); an empty Sandbox blocks detach after its first mount but not
    before; once allowed, one click detaches with no confirmation or message.
14. **No feedback** after New Sandbox (dialog closes at ~4 s, row appears at ~8 s), Commit,
    Delete project (silently returns), or New Sandbox from a Store's machine row (T3, T4, T5).
15. **New Sandbox… does not continue into Mount** (T4); the list's + is labelled "Add", row ⋯
    "More" with no name.
16. **Add a machine** (T3): help line counts the VM being created among "your other VMs"; footer cut
    off; duplicate name gets no warning; inputs have no accessible labels.
17. **Import and open always opens a session draft**, so Home counts "1 session" nobody started (T4).
18. **History hides the original session Branch's tag** under its fork's (same start point);
    "Export latest dsh.…" overflows the inspector with the raw Branch name; the time axis lags (T5).
19. **Jump to ranks a Store's projects above the Store** ("t3-sqlite" ↵ opens project todo) (T3).
20. **Sidebar forks** take the parent's original auto-title, not its rename; join the sidebar only
    after their first message (T5).
21. **"Another client · if" / "Also running: if · this app"** flashes on a Workspace after Changes
    or Commit: DSH's own background exec, called both another client and this app (T4).

## Wording

22. Delete Sandbox dialog: "No uncommitted changes; nothing will be lost" under "Will be lost" with
    a red minus (T3, T4, T5).
23. "18 Store(s) on other machines can't mount here"; "1 saves"; "1 Sandboxes" (T3, T4, T5).
24. One action, several names: **Move to…** / "Move to another machine" / "Push a Store here";
    **Attach machine** / "Attach machines" / "Attach a machine"; **Remove Sandbox…** / "Delete
    Sandbox?" / **Delete** (T3).
25. Session Branches read "Session ee46ee0" in the machine Mount dialog but the session title in
    the project's (T5). Commit dialog message field has no label (T5). "Commands by This plugin" (T3).
26. "Waiting for another export" when none runs (T4).

## Docs out of date

27. `machine.md` (tabs Overview, Sandboxes, Files, Log), `store.md` (Overview tab), `project.md`
    (Sandboxes, Sessions tabs), `entry-points.md` ("Save to"; the dialog says "Store").
    Tutorial 2's clean-up path (Home › Sandboxes) — fixed with this change.
28. `~/Ephemeral-AI-Lab/lab/README.md` gives LAN IP 192.168.0.100; the Mac and Store URLs use
    another address (T3).

## Cost

29. A 3-turn tiny conversation used 312K tokens (76–137K per turn, ~93% cache hits); the agent
    creates and removes its own Sandbox every turn (T5).

## Not hit

- Ephemeral-AI-Lab/layerfs#1140 (moved SQLite project refused on the new machine) did not show:
  the moved project opened, mounted and committed at once (T3).
- Export matched the committed tree exactly (37 files, SHA-256) (T4).
