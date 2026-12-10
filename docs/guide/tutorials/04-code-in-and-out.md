# Tutorial 4: your code in and out

You bring a folder of your own into LayerFS, work on it by hand in a Sandbox, see where
the bytes go, and copy the result back out to a folder on your computer. No chat and no
agent this time: everything is done from Center's pages. At the end you remove what you
made and compact the Store to get the space back.

It takes about 10 minutes. Every step in our run finished within a few seconds.

**What you need**

- DSH running with dsh-layerfs, and LayerFS set up ([Entry points › Set up
  LayerFS](../entry-points.md#set-up-layerfs)).
- Docker Desktop running, with LayerFS's `docker` machine started.
- A folder of your own to import. Ours is a tiny Python program, `greet`, in
  `/Users/you/t4-src`:

  | Path | What |
  |---|---|
  | `README.md` | How to run it |
  | `greet/__init__.py`, `greet/__main__.py` | The program |
  | `tests/test_greet.py` | Two tests |
  | `.gitignore` | `__pycache__/`, `*.pyc`, `.venv/` |
  | `.git/` | A Git repository with one commit, `First version of greet` |

## 1. Import the folder

In Center's top bar, press **Add** and choose **Import a folder**. In the **Import a
folder** dialog:

1. **Folder**: type the folder's full path. **Browse** opens your Mac's own folder
   chooser instead. The line under it says what happens: everything in the folder is
   copied, `.git` and ignored files too, and the folder itself is not changed.
2. **Name**: `t4-app`. Until you type a name, it follows the folder's name.
3. **Store**: press **New SQLite Store** and name it `t4-store`. The Store tiles start
   on the Store you used last. Make sure you do not import into someone else's Store.
4. **Machine**: choose **docker**. Choosing **New SQLite Store** sets the machine back to
   **macos-host** (**This Mac · Default**), so choose **docker** after the Store.

![Import a folder: the folder, t4-app, a new SQLite Store t4-store, and the docker machine](img/t4-01-import-dialog.png)

Press **Import and open**. The dialog lists each step as it runs:

| Step | LayerFS call |
|---|---|
| Check folder *your folder* | (the host reads the folder) |
| Create Store t4-store | `store create` |
| Copy *your folder* into t4-app | `project init t4-store/t4-app <folder>` |
| Move t4-store to docker | `store move` |
| Open a session on docker | `branch fork` (DSH's own Branch for the project) |

The steps show your folder's full path. In our run all five took two seconds. The dialog closes on a new session's draft, with
**t4-app** chosen in the project control. You do not need it: leave it without sending
anything.

## 2. Work on it from the docker machine's Workspaces tab

Open the `docker` machine (**Jump to** › `docker`) and its **Workspaces** tab. The list
on the left groups every mounted Workspace under its Sandbox. Other people's
Sandboxes and Workspaces show here too: leave them alone.

### Make a Sandbox

1. Press **+** at the top of the list and choose **New Sandbox…**.
2. **Machine** is **docker**, and **Image** is **LayerFS default**. **Name**: `t4-sb`.
3. Press **Create**. The dialog closes when the Sandbox is ready (four seconds for us),
   and `t4-sb` appears in the list.

![New Sandbox t4-sb on docker](img/t4-02-new-sandbox.png)

### Mount a Workspace on a new Branch

1. Under `t4-sb`, press **Mount a Workspace**.
2. **Project**: open the list and choose **t4-app** (under **t4-store · SQLite**). The
   dialog opens on whatever project was last used here, so check this one.
3. The **Branch** is **main (fork only)**: `main` is never mounted directly. **Fork a new
   Branch** is chosen. **New Branch name**: `t4-change`. **Fork from** is **Latest**.
4. Press **Fork and mount**.

![Mount a Workspace in t4-sb: fork t4-change from main](img/t4-03-mount-fork.png)

### Run the tests

The Workspace `t4-change` opens on the right with its **Terminal**. Each line runs in
the Workspace folder:

```bash
ls -A && git log --oneline
```

```bash
python3 -B -m unittest discover -s tests
```

`.git` came along with the import, so `git log` shows your commit. Both tests pass.
(`-B` keeps Python's `__pycache__/` out of the Workspace. A Workspace has no ignore
file: anything in it when you commit goes into the Commit.)

![The Workspace's Terminal: the files, git log, and the tests passing](img/t4-04-terminal-tests.png)

### Edit, see Changes, Commit

1. Make an edit: add a welcome to the greeting and to the tests, and run the tests again.

   ```bash
   sed -i 's/Hello, {name}!/Hello, {name}! Welcome./' greet/__init__.py && sed -i 's/Hello, Ada!"/Hello, Ada! Welcome."/; s/Hello, world!"/Hello, world! Welcome."/' tests/test_greet.py && python3 -B -m unittest discover -s tests
   ```

2. Open **Changes**. It lists the two files you changed since the last Commit, and the
   diff of the one you pick. The Workspace's row says **2 changed**.

   ![Changes: greet/__init__.py and tests/test_greet.py, with the diff](img/t4-05-changes.png)

3. Press **Commit** at the top of the Workspace, write a message (`Add a welcome to the
   greeting`), and press **Commit**. **Changes** drops to **0** and **No uncommitted
   changes**. Its **since** id is now your Commit.

   ![Commit t4-change with a message](img/t4-06-commit.png)

4. Make a second edit and commit it the same way, with the message `Say so in the README`:

   ```bash
   printf '\nIt now adds a welcome.\n' >> README.md && python3 -B -m greet Ada
   ```

Your two Commits are on Branch `t4-change`. `main` still holds only the import.

## 3. Where the space goes: Stats

Open the project (**Jump to** › `t4-app`) and its **Stats** tab.

![Stats: 2 saves, from 58.1 KB of snapshots to 956 B packed](img/t4-07-stats.png)

Read the flow from left to right:

| Box | In our run | What it means |
|---|---|---|
| **Saved snapshots** | 58.1 KB | Every save's whole tree, raw: two Commits of a 29 KB tree |
| **New unique** | 11.0 KB | Content that no earlier save had. Unchanged files are stored once: **5.3× dedupe** |
| **Packed** | 956 B | What is written to the Store after compression (**12× compression**), metadata packs included |

The import is not a save. **main, latest** shows its tree (29.0 KB, 37 files, `.git`
included), and **Publications to main** counts it (1, **no new bytes**). Its bytes sit
in **rest of the Store** under **Share of Store t4-store**.

Press **View Store usage**. It opens the Store page: **Size** 17.0 KB, and **History**
2 commits, 1 project.

![The t4-store page: Size 17.0 KB, 2 commits, t4-app open in Workspace t4-change](img/t4-08-store-usage.png)

## 4. Copy it out: Export

1. On Center's Home, open **Projects**, press **⋯** on the `t4-app` row and choose
   **Export**. The **Version** starts on **main · latest**.
2. Press **Choose version**. The project's History map opens. Press the `t4-change` tag:
   it selects that Branch's latest Commit (`Say so in the README`).
3. Press **View files** to browse the files of that version. Open `README.md`: the line you
   added is there. `.git` is in the tree too.

   ![Files in this version: t4-change at its latest Commit, README.md with the new line](img/t4-09-export-files.png)

4. Press **Use this version**.
5. **Folder**: type an absolute path, like `/Users/you/Desktop/t4-export`. The
   folder must exist. The line under it shows the new folder the export makes inside it:
   `t4-app-t4-change-<commit>`.

   ![Export t4-app: t4-change latest, into t4-export](img/t4-10-export-dialog.png)

6. Press **Export**. Ours took a fraction of a second: **Exported · 37 files · 29.1 KB**.

   ![Exported · 37 files · 29.1 KB](img/t4-11-export-done.png)

Check it on disk against the Workspace. The export is the committed tree, so it matches
what your Workspace held after the second Commit:

```bash
cd ~/Desktop/t4-export/t4-app-t4-change-1221e6c8
python3 -B -m unittest discover -s tests && tail -n 1 README.md
git log --oneline && git status --short
```

The tests pass and the README ends with your line. `git log` still shows only `First
version of greet`, and `git status` lists your three files as modified: LayerFS
Commits are not Git commits. Commit them with Git yourself if you want them there.

**Run in background.** Export the same version once more. While it runs, the dialog has
**Stop** and **Run in background**. **Run in background** closes the dialog and the
export goes on. A second export never overwrites the first: this one is
`t4-app-t4-change-1221e6c8-2`. When it ends, a check mark appears beside the
project's size on Home. Hover it to see the folder.

![The t4-app row on Home: the check mark beside 29.0 KB marks the finished export](img/t4-12-export-row.png)

## Clean up and get the space back

1. **Unmount the Workspace.** On the docker machine's **Workspaces** tab, pick `t4-change`
   and press **✕** (**Close t4-change**) at the top right of the Workspace. It unmounts
   at once, without asking, and throws away anything not committed. The tab then shows
   another Workspace: do not press **✕** again.
2. **Delete the Sandbox.** Press **⋯** on the `t4-sb` row and choose **Delete**. The dialog
   says nothing will be lost and how much disk it frees. Press **Delete**.

   ![Delete Sandbox t4-sb: no uncommitted changes, frees 32.7 MB](img/t4-13-delete-sandbox.png)

3. **Delete the project.** On the `t4-app` page, press **⋯** (top right) and choose
   **Delete project**. Type `t4-app` and press **Delete**. This deletes the project and
   all its history, both Branches included, and cannot be undone.

   ![Delete t4-app: type the name to confirm](img/t4-14-delete-project.png)

4. **Compact the Store.** Deleting does not shrink the Store: open `t4-store` (**Jump to**
   › `t4-store`), and **Size** still says 17.0 KB with 0 projects.

   ![t4-store with no projects: Size still 17.0 KB](img/t4-15-store-before.png)

   Press **⋯** › **Compact**, then **Compact**. The Store refuses other work while it
   runs. Ours finished at once: **Compacted t4-store · freed 20.5 KB**, and **Size** is
   **0 B**.

   ![Compact t4-store?](img/t4-16-compact.png)

   ![Compacted t4-store · freed 20.5 KB, Size 0 B](img/t4-17-compacted.png)

The empty Store `t4-store` stays. Use it for your next import, or remove it with its
page's **⋯ › Remove**. Your own folders, the one you imported and the exports, are
yours to keep or delete: LayerFS never changed the folder you imported.

## What you did

| Step | Where | LayerFS calls |
|---|---|---|
| Import | **Add › Import a folder** | `store create`, `project init`, `store move` |
| Sandbox and Workspace | docker › **Workspaces** › **+**, **Mount a Workspace** | `sandbox create`, `branch fork`, `workspace mount` |
| Run, change, commit | The Workspace's **Terminal**, **Changes**, **Commit** | `workspace exec`, `workspace changes`, `workspace commit` |
| Space | Project › **Stats**, **View Store usage** | `project stats`, `store get` |
| Export | Home › Projects › **⋯ › Export** | `project export` |
| Clean up | **✕**, Sandbox **⋯ › Delete**, **Delete project**, **Compact** | `workspace unmount`, `sandbox remove`, `project delete`, `store compact` |
