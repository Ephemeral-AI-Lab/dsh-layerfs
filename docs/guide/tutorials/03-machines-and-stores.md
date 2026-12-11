# Tutorial 3: machines and Stores, where your projects live

**Video:** [watch the walk-through](video/03-machines-and-stores.mp4) (2:02, played at 3× speed).

A project lives in a Store, and a Store lives somewhere. A SQLite Store is one file on one
machine. A PostgreSQL Store is a database on a server, and any machine you attach to it can
run its Sandboxes. In this tutorial you add a machine of your own, `tutorial-box`, put one
PostgreSQL Store on two machines at once, and move a SQLite Store from Docker to
`tutorial-box`. At the end you close everything and stop the machine.

It takes about 15 minutes. Making the machine took about 25 seconds in our run. Every
other step finished within a few seconds.

**What you need**

- DSH running with dsh-layerfs, and LayerFS set up ([Entry points › Set up
  LayerFS](../entry-points.md#set-up-layerfs)).
- Docker Desktop running, with LayerFS's `docker` machine started.
- Lima installed (`brew install lima`), for the new machine. A Lima VM takes the memory you
  give it, so check that your Mac has a few GB to spare.
- A PostgreSQL server that the Mac, Docker and Lima can all reach, a role on it with its
  password, and an empty database for this tutorial. We used `notes_pg` on our lab server
  (`createdb notes_pg`). Use the Mac's network address in the Store's address, not
  `localhost`: inside a VM, `localhost` is the VM.
- A small folder to start a project from. Ours, `/Users/you/notes`, holds `README.md` and
  `todo.md`.

## 1. Add a machine

In Center's top bar, press **Add** and choose **New machine**. The **Add a machine**
dialog lists the kinds this Mac can run. **This Mac** and **Docker** are built in and
already running. **Apple Container** and **Lima** each make a Linux VM.

1. Press **Create** on the **Lima** row. We chose Lima: its OS image was already on this
   Mac, so it boots quickly.
2. **Name**: `tutorial-box`. **CPUs**: `2`. **Memory**: `2G`, half the default, which is
   plenty for this tutorial. **Disk**: `20G`. The line under the fields says what the Mac
   has and what your other VMs are already set to.

   ![Add a machine: Lima, named tutorial-box, 2 CPUs, 2G of memory, 20G of disk](img/t3-01-add-machine.png)

3. Press **Create**. The row shows **Creating machine** and its steps, with a timer. Keep
   the dialog open. In our run it took about 25 seconds. Then the machine's page opens.

A new machine starts by itself: its page says **Running**, with a **Stop** button at the
top right. The line under its name is the machine's resources: **2 cores**, **Memory**
(used of 2.1 GB) and **Disk** (free of 21.0 GB).

![tutorial-box's page: Running, Lima, 2 cores, memory and disk, and No Sandboxes yet](img/t3-02-machine-page.png)

The page has three tabs:

- **Workspaces**: the machine's Sandboxes and the Workspaces mounted in them. None yet:
  **New Sandbox here** makes one.
- **Stores**: the Stores here. **SQLite** lists the Store files on this machine.
  **PostgreSQL** lists the PostgreSQL Stores attached to it.
- **Images**: the Sandbox images the machine holds. **LayerFS default** was copied here
  when the machine was made (1.2 GB).

![tutorial-box's Images tab: LayerFS default, 1.2 GB, unused](img/t3-03-machine-images.png)

## 2. One PostgreSQL Store on two machines

### Connect the database

Press **Add** › **Connect a database**:

1. **Name**: `notes-pg`.
2. **Address**: the address alone, with no user or password:
   `postgresql://<your Mac's address>:<port>/notes_pg?sslmode=disable`.
3. **User**: the PostgreSQL role, `postgres` here.
4. **Password**: the role's password. The line at the bottom lists what is still needed,
   and **Connect** turns on once every field is filled in.

![Connect a database: notes-pg, its address and user, Still needed: Password](img/t3-04-connect-database.png)

Press **Connect**. The Store is saved only once this computer can reach the database.

We typed everything except the password here, pressed **Cancel**, and connected from a
terminal instead, so the password never went through a browser. The command does the same
thing, reading the password from a file:

```bash
layerfs store connect notes-pg 'postgresql://<your Mac's address>:<port>/notes_pg?sslmode=disable' \
  --user postgres --password-stdin < <password file>
```

It answered `done` at once. `notes-pg`'s page opens from **Jump to** (type `notes-pg`). It
says **Ready**, **PostgreSQL** and the address with its user, without the password.

### Attach two machines

A PostgreSQL Store runs Sandboxes only on machines attached to it. On `notes-pg`'s page,
open the **Machines** tab and press **Attach machine**. Tick **docker** and
**tutorial-box**, and press **Attach and check**. Each machine is checked again before it
is saved. **Test** on a row checks one machine without saving anything.

![Attach machine · notes-pg: docker and tutorial-box ticked](img/t3-05-attach-machines.png)

Both machines appear under **Runs on**, each with **Ready** and its free disk space.

### Add a project

Press **Add project** at the top of `notes-pg`'s page. **Project name**: `journal`.
**Source folder (optional)**: `/Users/you/notes` (type the full path: `~` is refused). Press
**Create project**. The files become the first version of `main`.

![Add project to notes-pg: journal, from /Users/you/notes](img/t3-06-add-project.png)

### A Workspace on each machine

Make a Sandbox on each machine. On the **Machines** tab, press **New Sandbox** on the
**tutorial-box** row, name it `journal-a` and press **Create**. Do the same on the **docker**
row with `journal-b`. The dialog closes at once, and the Sandbox shows under its machine,
**Creating** and then **Ready**.

Now mount `journal` in each one. Open the project (the **Projects** tab, then
**journal**), go to its **Workspaces** tab and press **Mount a Workspace**:

1. **Sandbox**: `journal-a` (it says **tutorial-box** under its name).
2. **What to mount** appears. **Project** is `journal · notes-pg`. **Branch** is
   **main (fork only)**: `main` is never mounted directly, so **Fork a new Branch** is
   chosen. **New Branch name**: `on-box`. **Fork from** is **Latest**.
3. Press **Fork and mount**.

Press **+** beside **Workspaces** and mount again: **Sandbox** `journal-b` (**docker**). The
**Branch** now starts on the Branch you just made, `on-box`: open it and choose
**main (fork only)**, then **New Branch name** `on-docker` and **Fork and mount**.

The list groups each Workspace under its Sandbox, and each Sandbox is labelled with its
machine: `journal-a` **tutorial-box** and `journal-b` **docker**. In each Workspace's
**Terminal** we ran:

```bash
echo "running on $(uname -n)"; cat README.md
```

Both print the same `README.md`, from the same Store. `on-box` runs in the Lima VM
(`lima-…-tutorial-box`), and `on-docker` in a Docker container.

![journal's Workspaces tab: on-box in journal-a on tutorial-box, on-docker in journal-b on docker](img/t3-07-two-sandboxes.png)

On `tutorial-box`'s page, **Stores › PostgreSQL** now lists `notes-pg`.

![tutorial-box's Stores tab, PostgreSQL: notes-pg](img/t3-08-machine-stores.png)

### Detach a machine

Back on `notes-pg`'s **Machines** tab, each machine lists its Sandbox. A machine can be
detached only when no Sandbox of this Store is on it, so instead of **Detach** each row
says why: **A Sandbox of this Store is on tutorial-box: delete it to detach the machine**.

![notes-pg's Machines tab: journal-b on docker and journal-a on tutorial-box; each row says why it can't be detached](img/t3-09-store-machines.png)

1. Delete the Sandbox: its **⋯** on the **Machines** tab, then **Delete Sandbox…**. The
   dialog **Delete Sandbox journal-a?** says what is lost (here **No uncommitted changes;
   nothing will be lost**), that the committed work stays on Branch `on-box`, and how much
   disk it frees. Press **Delete**. The Workspace in it is unmounted with it.
2. **Detach** now shows on the **tutorial-box** row. Press it. The dialog **Detach
   tutorial-box from notes-pg?** says what follows: sessions on `tutorial-box` can't use
   `notes-pg` until you attach it again. Press **Detach**.

   ![Detach tutorial-box from notes-pg?](img/t3-10-detach-confirm.png)

![notes-pg's Machines tab after the detach: only docker, with journal-b](img/t3-11-detached.png)

From a terminal, `layerfs store detach notes-pg --machine tutorial-box` refuses in the same
case, and names the Sandbox to remove first.

## 3. Move a SQLite Store to another machine

A SQLite Store is a file on one machine, and its Sandboxes run there. To run them
somewhere else, move the Store.

1. Press **Add** › **New Store**. Keep **SQLite**, name it `tasks-sqlite`, choose **docker**
   under **Location**, and press **Create Store**. The Store's page says **SQLite on
   docker** and **Created on docker**.
2. Press **Add project**: **Project name** `tasks`, **Source folder**
   `/Users/you/notes`, then **Create project**.
3. Press **⋯** at the top right of the Store's page and choose **Move to…**. The dialog's
   title gives the Store's size (538 KB). **Free the Store** checks that nothing holds
   it, such as a mounted Workspace: ours said **Nothing holds tasks-sqlite now**. Under
   **Choose where it goes**, choose **tutorial-box**. **What happens** shows the steps:
   **Pull to this Mac → Push to tutorial-box**. The Store comes to this Mac first, then
   goes to `tutorial-box`. If the push fails, it stays on this Mac and nothing is lost.

   ![Move tasks-sqlite to another machine: Free, tutorial-box chosen, Pull to this Mac then Push to tutorial-box](img/t3-12-move-dialog.png)

4. Press **Move to tutorial-box**. Ours took about a second. The page says **Moved to
   tutorial-box** and **SQLite on tutorial-box**.

Now use it there. Open `tasks` (the **Projects** tab), go to **Workspaces** and press
**Mount a Workspace**. A SQLite project's Workspaces mount only on the Store's machine, so
**Sandbox** offers only Sandboxes on `tutorial-box`, and there are none yet: **No Sandbox
on tutorial-box yet**. Press **New Sandbox…**, name it `tasks-a` and press **Create**. Back
in the Mount dialog, `tasks-a` is chosen: fork **New Branch name** `after-move` from `main`
and press **Fork and mount**. In its terminal we added a line:

```bash
echo "- moved from docker to $(uname -n)" >> todo.md && cat todo.md
```

The Workspace's row says **1 changed**. Press **Commit** at the top of the Workspace, write
`Note the move to tutorial-box`, and press **Commit**.

![The tasks project's Workspaces tab: after-move in tasks-a on tutorial-box, the edit committed](img/t3-13-moved-workspace.png)

The Store's **Machine** tab shows `tasks-a` on `tutorial-box`, with its Workspace.

![tasks-sqlite on tutorial-box: its Machine tab with tasks-a](img/t3-14-moved-store.png)

## Clean up

1. Unmount a Workspace: on the project's **Workspaces** tab, choose the Workspace, press
   **⋯** at the top right of its pane and choose **Unmount…**. With nothing uncommitted
   it unmounts at once. Otherwise it asks first (**Unmount on-docker?**, with the number
   of changes that will be lost and **Discard and unmount**). We unmounted `on-docker`.

   ![on-docker's ⋯ menu: Copy path, Open on machine page, Unmount…](img/t3-15-unmount-menu.png)

2. Delete your Sandboxes: on each Store's **Machines** (or **Machine**) tab, the Sandbox's
   **⋯** › **Delete Sandbox…** › **Delete** (`journal-b` on `notes-pg`, `tasks-a` on
   `tasks-sqlite`). Deleting a Sandbox keeps its Branches, and unmounts any Workspace still
   in it: `after-move` went with `tasks-a`, its Commit kept.

   ![Delete Sandbox journal-b?: nothing will be lost, committed project history is kept, frees 32.7 MB](img/t3-16-delete-sandbox.png)

3. Detach `docker` from `notes-pg`: **Detach** on its row, then **Detach**.
4. Stop `tutorial-box`: **Stop** at the top right of its page, then **Stop**. Its running
   Sandboxes would stop with it. Its disks stay, and **Start** brings it back.

   ![Stop tutorial-box?](img/t3-17-stop-machine.png)

While `tutorial-box` is stopped, `tasks-sqlite`'s page says **Machine stopped**, with a
**Start tutorial-box** button: its file is on `tutorial-box`. Move the Store back first if
you want to keep using it without the machine. The Stores `notes-pg` and `tasks-sqlite` and
the machine `tutorial-box` stay. When you no longer need them: `tasks-sqlite`'s page
**⋯ › Remove**, `notes-pg`'s page **⋯ › Disconnect** (the database itself stays on the
server), and `tutorial-box`'s page **⋯ › Remove machine**.

## What you did

| Step | Where | LayerFS calls |
|---|---|---|
| New machine | **Add › New machine**, **Lima › Create** | `machine create` |
| Connect a database | **Add › Connect a database** (we used the terminal) | `store connect` |
| Attach, detach | Store › **Machines** › **Attach machine**, **Detach** | `store attach`, `store detach` |
| Project | Store › **Add project** | `project init` |
| Sandboxes and Workspaces | **Machines › New Sandbox**, project › **Workspaces › Mount a Workspace** | `sandbox create`, `branch fork`, `workspace mount` |
| Change and commit | The Workspace's **Terminal**, **Commit** | `workspace exec`, `workspace commit` |
| Move | Store › **⋯ › Move to…** | `store move` |
| Clean up | **⋯ › Unmount…**, **⋯ › Delete Sandbox…**, **Detach**, **Stop** | `workspace unmount`, `sandbox remove`, `store detach`, `machine stop` |
