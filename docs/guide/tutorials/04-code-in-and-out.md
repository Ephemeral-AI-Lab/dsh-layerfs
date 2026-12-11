# Tutorial 4: your code in and out

**Video:** [watch the walk-through](video/04-code-in-and-out.mp4) (1:20, played at 3× speed).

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
  `/Users/you/greet-src`:

  | Path | What |
  |---|---|
  | `README.md` | How to run it |
  | `greet/__init__.py`, `greet/__main__.py` | The program |
  | `tests/test_greet.py` | Two tests |
  | `.gitignore` | `__pycache__/`, `*.pyc`, `.venv/` |
  | `.git/` | A Git repository with one commit, `First version of greet` |

- An empty folder for the export. Ours is `/Users/you/Desktop/greet-export`.

## 1. Import the folder

In Center's top bar, press **Add** and choose **Import a folder**. In the **Import a
folder** dialog:

1. **Folder**: type the folder's full path. **Browse** opens a folder chooser instead.
   Everything in the folder is copied, `.git` too, and the folder itself is not changed.
2. **Name**: `greet`. Until you type a name, it follows the folder's name (`greet-src`).
3. **Store**: press **New SQLite Store** and name it `greet-store`. The Store tiles start
   on the Store you used last (**last used**), so check this one: do not import into
   someone else's Store.
4. **Machine**: choose **docker**.

![Import a folder: the folder, greet, a new SQLite Store greet-store, and the docker machine](img/t4-01-import-dialog.png)

Press **Import**. (The dialog never opens a session: to have an agent work on the project
later, press **New session** on its page. You don't need one here.) The dialog says **Creating** and lists each step as it
runs:

| Step | LayerFS call |
|---|---|
| Check folder *your folder* | (the host reads the folder) |
| Create Store greet-store | `store create` |
| Copy *your folder* into greet | `project init greet-store/greet <folder>` |
| Move greet-store to docker | `store move` |

In our run all four took about 6 seconds. The dialog closes on the project's page, on its
**Files** tab: `.git`, `greet`, `tests`, `.gitignore` and `README.md`, saved on `main`.

## 2. Work on it in a Workspace

### Make a Sandbox

Open the project's **Workspaces** tab. It says **Nothing mounts greet now**. Press
**Mount a Workspace**. The dialog lists the Sandboxes on the Store's machine, `docker`.
Other people's Sandboxes show here too: leave them alone, and make your own.

1. Press **New Sandbox…**.
2. **Machine** is **docker**, and **Image** is **LayerFS default**. **Name**: `greet-sb`.
3. Press **Create**. You are back in the Mount dialog, with `greet-sb` chosen.

![New Sandbox greet-sb on docker](img/t4-02-new-sandbox.png)

### Mount a Workspace on a new Branch

Under **What to mount**, **Project** is `greet · greet-store`. The **Branch** is
**main (fork only)**: `main` is never mounted directly, so **Fork a new Branch** is chosen.

1. **New Branch name**: `change`. **Fork from** is **Latest**.
2. Press **Fork and mount**.

![Mount a Workspace in greet-sb: fork change from main](img/t4-03-mount-fork.png)

### Run the tests

The Workspace `change` opens on the right with its **Terminal**. Each line runs in the
Workspace folder:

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

2. Open **Changes**. It lists the two files you changed since the last Commit
   (**Modified · 2**), and the diff of the one you pick. The Workspace's row says
   **2 changed**.

   ![Changes: greet/__init__.py and tests/test_greet.py, with the diff](img/t4-05-changes.png)

3. Press **Commit** at the top of the Workspace, write a message (`Add a welcome to the
   greeting`), and press **Commit**. The Workspace says **Committed** and the Commit's id,
   and **Changes** says **No uncommitted changes**.

   ![Commit change with a message](img/t4-06-commit.png)

4. Make a second edit and commit it the same way, with the message `Say so in the README`:

   ```bash
   printf '\nIt now adds a welcome.\n' >> README.md && python3 -B -m greet Ada
   ```

Your two Commits are on Branch `change`. `main` still holds only the import.

## 3. Where the space goes: Stats

Open the project's **Stats** tab (the tab bar above the Workspaces).

![Stats: 2 saves, from 58.1 KB of snapshots to 956 B packed](img/t4-07-stats.png)

Read the flow from left to right:

| Box | In our run | What it means |
|---|---|---|
| **Saved snapshots** | 58.1 KB | Every save's whole tree, raw: two Commits of a 29 KB tree |
| **New unique** | 11.0 KB | Content that no earlier save had. Unchanged files are stored once: **5.3× dedupe** |
| **Packed** | 956 B | What is written to the Store after compression (**12× compression**), metadata packs included |

The import is not a save. **main, latest** shows its tree (29.0 KB, `.git` included), and
**Imported by Init** counts it. **Share of greet-store's packed data** puts your saves next
to the rest: **greet's saves** and **greet's Init import and publications**.

Press **View Store usage**. It opens the Store page's **Usage** tab: **Size** is the Store
file (content, metadata and free pages), and **Packed data** splits the packed bytes
between the project's saves and **Init imports and publications**.

![The greet-store page, Usage tab: Size and Packed data](img/t4-08-store-usage.png)

## 4. Copy it out: Export

1. On Center's Home, open **Projects**, press **⋯** on the `greet` row and choose
   **Export**. The **Version** starts on **main · latest**.
2. Press **Choose version**. The project's history opens. Press the `change` tag: it
   selects that Branch's latest Commit (`Say so in the README`).
3. Press **View files** to browse the files of that version. Open `README.md`: the line you
   added is there. `.git` is in the tree too.

   ![Files in this version: change at its latest Commit, README.md with the new line](img/t4-09-export-files.png)

4. Press **Use this version**.
5. **Folder**: type an absolute path, like `/Users/you/Desktop/greet-export`. The folder
   must exist. The line under it shows the new folder the export makes inside it:
   **Creates …/greet-change-<commit>**.

   ![Export greet: change latest, into greet-export](img/t4-10-export-dialog.png)

6. Press **Export**. Ours took a fraction of a second: **Exported · 37 files · 29.1 KB**,
   with **Show in Finder** and **OK**.

   ![Exported · 37 files · 29.1 KB](img/t4-11-export-done.png)

Check it on disk against the Workspace. The export is the committed tree, so it matches
what your Workspace held after the second Commit:

```bash
cd ~/Desktop/greet-export/greet-change-<commit>
python3 -B -m unittest discover -s tests && tail -n 1 README.md
git log --oneline && git status --short
```

The tests pass and the README ends with your line. `git log` still shows only `First
version of greet`, and `git status` lists your three files as modified: LayerFS
Commits are not Git commits. Commit them with Git yourself if you want them there.

**Run in background.** While an export runs, the dialog has **Stop** and **Run in
background**. **Run in background** closes the dialog and the export goes on. An export
never overwrites an earlier one: the same version again goes to `greet-change-<commit>-2`.
When it ends, a check mark appears beside the project's size on Home. Hover it to see the
folder.

![The greet row on Home: the check mark beside 29.0 KB marks the finished export](img/t4-12-export-row.png)

## Clean up and get the space back

1. **Unmount the Workspace.** On the project's **Workspaces** tab, press **⋯** at the top
   right of `change` and choose **Unmount…**. With nothing uncommitted it unmounts at once;
   otherwise it asks first and says how many changes will be lost.
2. **Delete the Sandbox.** Open `greet-store` (**Jump to** › `greet-store`), its
   **Machine** tab, press **⋯** on the `greet-sb` row and choose **Delete Sandbox…**. The
   dialog says nothing will be lost and how much disk it frees. Press **Delete**.

   ![Delete Sandbox greet-sb?: nothing will be lost, frees 32.7 MB](img/t4-13-delete-sandbox.png)

3. **Delete the project.** On the `greet` page, press **⋯** (top right) and choose
   **Delete project**. Type `greet` and press **Delete**. This deletes the project and
   all its history, both Branches included, and cannot be undone.

   ![Delete greet?: type the name to confirm](img/t4-14-delete-project.png)

4. **Compact the Store.** Deleting does not shrink the Store: on `greet-store`'s **Usage**
   tab, **Packed data** still holds 17.0 KB, with 0 projects.

   ![greet-store with no projects: the Usage tab still holds the bytes](img/t4-15-store-before.png)

   Press **⋯** › **Compact**, then **Compact**. The Store refuses other work while it
   runs. Ours finished at once: **Compacted greet-store · freed 49.2 KB**, and **Packed
   data** is **0 B**.

   ![Compact greet-store?](img/t4-16-compact.png)

   ![greet-store after the Compact: Packed data 0 B](img/t4-17-compacted.png)

The empty Store `greet-store` stays. Use it for your next import, or remove it with its
page's **⋯ › Remove**. Your own folders, the one you imported and the exports, are
yours to keep or delete: LayerFS never changed the folder you imported.

## What you did

| Step | Where | LayerFS calls |
|---|---|---|
| Import | **Add › Import a folder** | `store create`, `project init`, `store move` |
| Sandbox and Workspace | Project › **Workspaces › Mount a Workspace**, **New Sandbox…** | `sandbox create`, `branch fork`, `workspace mount` |
| Run, change, commit | The Workspace's **Terminal**, **Changes**, **Commit** | `workspace exec`, `workspace changes`, `workspace commit` |
| Space | Project › **Stats**, **View Store usage** | `project stats`, `store get` |
| Export | Home › Projects › **⋯ › Export** | `project export` |
| Clean up | **⋯ › Unmount…**, **⋯ › Delete Sandbox…**, **Delete project**, **Compact** | `workspace unmount`, `sandbox remove`, `project delete`, `store compact` |
