# Tutorial 3: machines and Stores, where your projects live

A project lives in a Store, and a Store lives somewhere. A SQLite Store is one file on one
machine. A PostgreSQL Store is a database on a server, and any machine you attach to it can
run its Sandboxes. In this tutorial you add a machine of your own, `t3-box`, put one
PostgreSQL Store on two machines at once, and move a SQLite Store from Docker to `t3-box`.
At the end you close everything and stop the machine.

It takes about 15 minutes. Making the machine took about 50 seconds in our run. Every other
step finished within a few seconds.

**What you need**

- DSH running with dsh-layerfs, and LayerFS set up ([Entry points › Set up
  LayerFS](../entry-points.md#set-up-layerfs)).
- Docker Desktop running, with LayerFS's `docker` machine started.
- Lima installed (`brew install lima`), for the new machine. A Lima VM takes the memory you
  give it, so check that your Mac has a few GB to spare.
- A PostgreSQL server that the Mac, Docker and Lima can all reach, a role on it with its
  password, and an empty database for this tutorial. We used `t3_pg` on our lab server
  (`createdb t3_pg`). Use the Mac's network address in the Store's address, not
  `localhost`: inside a VM, `localhost` is the VM.
- A small folder to start a project from. Ours, `~/notes`, holds `README.md` and `todo.md`.

## 1. Add a machine

In Center's top bar, press **Add** and choose **New machine**. The **Add a machine**
dialog lists the kinds this Mac can run. **This Mac** and **Docker** are built in and
already running. **Apple Container** and **Lima** each make a Linux VM.

1. Press **Create** on the **Lima** row. We chose Lima: its OS image was already on this
   Mac, so it boots quickly.
2. **Name**: `t3-box`. **CPUs**: `2`. **Memory**: `2G`, half the default, which is plenty
   for this tutorial. **Disk**: `20G`. The line under the fields says what the Mac has and
   what your other VMs already use.

   ![Add a machine: Lima, named t3-box, 2 CPUs, 2G of memory, 20G of disk](img/t3-01-add-machine.png)

3. Press **Create**. The row shows **Creating machine** and its steps, with a timer. Keep
   the dialog open. In our run it took about 50 seconds. Then the machine's page opens.

A new machine starts by itself: its page says **Running**, with a **Stop** button at the
top right. The line under its name is the machine's resources: **2 cores**, **Memory**
(used of 2.1 GB) and **Disk** (free of 21.0 GB).

![t3-box's page: Running, Lima, 2 cores, memory and disk, and no Sandboxes yet](img/t3-02-machine-page.png)

The page has three tabs:

- **Workspaces**: the machine's Sandboxes and the Workspaces mounted in them. None yet.
- **Stores**: the Stores here. **SQLite** lists the Store files on this machine.
  **PostgreSQL** lists the PostgreSQL Stores attached to it.
- **Images**: the Sandbox images the machine holds. **LayerFS default** was copied here
  when the machine was made (1.2 GB).

![t3-box's Images tab: LayerFS default, 1.2 GB, unused](img/t3-03-machine-images.png)

## 2. One PostgreSQL Store on two machines

### Connect the database

Press **Add** › **Connect a database**:

1. **Name**: `t3-pg`.
2. **Address**: the address alone, with no user or password:
   `postgresql://<your Mac's address>:<port>/t3_pg?sslmode=disable`.
3. **User**: the PostgreSQL role, `postgres` here.
4. **Password**: the role's password. The line at the bottom lists what is still needed,
   and **Connect** turns on once every field is filled in.

![Connect a database: t3-pg, its address and user, the password still empty](img/t3-05-connect-database.png)

Press **Connect**. The Store is saved only once this computer can reach the database.

We typed everything except the password here, and connected from a terminal instead, so
the password never went through a browser. The command does the same thing, reading the
password from a file:

```bash
layerfs store connect t3-pg 'postgresql://<your Mac's address>:<port>/t3_pg?sslmode=disable' \
  --user postgres --password-stdin < <password file>
```

It answered `Done` at once. `t3-pg`'s page opens from **Jump to** (type `t3-pg`). It says
**Ready**, **PostgreSQL** and the address, without the password.

### Attach two machines

A PostgreSQL Store runs Sandboxes only on machines attached to it. On `t3-pg`'s page, open
the **Machines** tab and press **Attach machine**. Tick **docker** and **t3-box**, and press
**Attach and check**. Each machine is checked again before it is saved. **Test** on a row
checks one machine without saving anything.

![Attach machines: docker and t3-box ticked](img/t3-06-attach-machines.png)

Both machines appear under **Runs on**, each with **Ready** and its free disk space. On
`t3-box`'s page, **Stores › PostgreSQL** now lists `t3-pg` as **reachable**.

![t3-box's Stores tab, PostgreSQL: t3-pg, reachable](img/t3-04-machine-stores.png)

### Add a project

Press **Add project** at the top of `t3-pg`'s page. **Project name**: `notes`.
**Source folder (optional)**: `~/notes` (type the full path). Press **Create project**. The
files become the first version of `main`.

![Add project to t3-pg: notes, from ~/notes](img/t3-07-add-project.png)

### A Workspace on each machine

Make a Sandbox on each machine. On the **Machines** tab, press **New Sandbox** on the
**t3-box** row, name it `t3-sb-a` and press **Create**. Do the same on the **docker** row
with `t3-sb-b`. Each took a few seconds. The dialog just closes: the new Sandbox shows in the
row only once a Workspace of this Store is mounted in it.

Now mount `notes` in each one. Open the project (the **Projects** tab, then **notes**), go
to its **Workspaces** tab and press **Mount a Workspace**:

1. **Where it runs**: `t3-sb-a`.
2. **Branch**: `main (fork only)`, with **Fork a new Branch**. **New Branch name**: `t3-a`.
3. Press **Fork and mount**.

> **A wrong warning.** With `t3-sb-a` chosen, the **Project** box is greyed out and says
> **No Store is on t3-box: create a Store there first.** Ignore it: the project is `notes`,
> named at the top of the dialog, and **Fork and mount** works.

Press **+** beside **Workspaces** and mount again: **Where it runs** `t3-sb-b`, **Branch**
`main (fork only)`, **New Branch name** `t3-b`.

Each Sandbox is now labelled with its machine: `t3-sb-a` **t3-box** and `t3-sb-b`
**docker**. In each Workspace's **Terminal** we ran:

```bash
echo "running on $(uname -n)"; cat README.md
```

Both print the same `README.md`, from the same Store. `t3-a` runs in the Lima VM, and `t3-b`
in a Docker container.

![notes' Workspaces tab: t3-a in t3-sb-a on t3-box, t3-b in t3-sb-b on docker](img/t3-08-two-sandboxes.png)

### Detach a machine

Back on `t3-pg`'s **Machines** tab, each machine lists its Sandbox. The **✕** at the end of
a machine's row is **Detach**.

![t3-pg's Machines tab: t3-sb-b on docker and t3-sb-a on t3-box; the ✕ beside t3-box is Detach](img/t3-09-store-machines.png)

1. Press **✕** on the **t3-box** row while `t3-sb-a` runs. Nothing happens: the button is
   off, though it looks the same. Hover it to read why: **1 Sandboxes of this Store run on
   t3-box: close them to detach it**.
2. Unmount the Workspace: on the project's **Workspaces** tab, choose `t3-a` and press
   **✕** at the top right of its pane. **✕** still does nothing: the empty Sandbox counts
   too.
3. Delete the Sandbox: its **⋯** on the **Machines** tab, then **Remove Sandbox…**. The
   dialog asks **Delete Sandbox t3-sb-a?** and says what is lost. Press **Delete**.
4. Press **✕** on the **t3-box** row again. It detaches at once, without asking.

![t3-pg's Machines tab after the detach: only docker, with t3-sb-b](img/t3-10-detached.png)

From a terminal, `layerfs store detach t3-pg --machine t3-box` refuses in the same case,
and names the Sandbox to remove first.

## 3. Move a SQLite Store to another machine

A SQLite Store is a file on one machine, and its Sandboxes run there. To run them
somewhere else, move the Store.

1. Press **Add** › **New Store**. Keep **SQLite**, name it `t3-sqlite`, choose **docker**
   under **Location**, and press **Create Store**. The Store's page says **SQLite on
   docker**.
2. Press **Add project**: **Project name** `todo`, **Source folder** `~/notes`, then
   **Create project**.
3. Press **Move to…** at the top of the Store's page. **Free the Store** checks that nothing
   holds it, such as a mounted Workspace: ours said **Nothing holds t3-sqlite now**. Under **Choose where it goes**, choose **t3-box**.
   **What happens** shows the steps: **Pull to this Mac → Push to t3-box**. The Store comes
   to this Mac first, then goes to `t3-box`. If the push fails, it stays on this Mac.

   ![Move t3-sqlite to another machine: Free, t3-box chosen, Pull to this Mac then Push to t3-box](img/t3-11-move-dialog.png)

4. Press **Move to t3-box**. Our Store was 538 KB, and the move took about a second. The
   page says **Moved to t3-box** and **SQLite on t3-box**.

Now use it there. Open `todo`, go to **Workspaces** and press **Mount a Workspace**. A SQLite
project's Workspaces mount only on the Store's machine, so **Where it runs** offers only
Sandboxes on `t3-box`. There are none yet: press **New Sandbox…**, name it `t3-sb-c` and
press **Create**. Back in the Mount dialog, fork **t3-c** from `main` and press **Fork and
mount**. In its terminal we added a line and committed it with **Commit**:

```bash
echo "- moved from docker to $(uname -n)" >> todo.md && cat todo.md
```

![todo's Workspaces tab: t3-c in t3-sb-c on t3-box, the edit made there](img/t3-13-moved-workspace.png)

The Store's **Machine** tab shows `t3-sb-c` on `t3-box`.

![t3-sqlite on t3-box: 1 commit, 1 Branch, and t3-sb-c on its Machine tab](img/t3-12-moved-store.png)

> **A known issue.** LayerFS issue #1140 (not yet merged) reports that after a move, a
> project can be refused on its new machine with **no project record** until something
> mounts it there. We did not hit it: `todo` opened, mounted and committed on `t3-box` right
> after the move. If a step on the new machine says **no project record**, that is this
> issue.

## Clean up

1. Unmount your Workspaces: on each project's **Workspaces** tab, choose the Workspace and
   press **✕** at the top right of its pane (`t3-b` in `notes`, `t3-c` in `todo`). Commit
   first anything you want to keep: **✕** throws away what is not committed.
2. Delete your Sandboxes: on each Store's **Machines** (or **Machine**) tab, the Sandbox's
   **⋯** › **Remove Sandbox…** › **Delete** (`t3-sb-b`, `t3-sb-c`). Deleting a Sandbox keeps
   its Branches.

   ![Delete Sandbox t3-sb-b?: nothing uncommitted, the committed work stays on branch t3-b](img/t3-14-delete-sandbox.png)

3. Detach `docker` from `t3-pg`: its **✕** on the **Machines** tab.
4. Stop `t3-box`: **Stop** at the top right of its page, then **Stop**. Its disks stay,
   and **Start** brings it back.

   ![Stop t3-box?](img/t3-15-stop-machine.png)

While `t3-box` is stopped, `t3-sqlite`'s page says **Machine stopped**, with a **Start
t3-box** button: its file is on `t3-box`. Move the Store back first if you want to keep
using it without the machine. The Stores `t3-pg` and `t3-sqlite` and the machine `t3-box`
stay. When you no longer need them: `t3-sqlite`'s page **⋯ › Remove**, `t3-pg`'s page
**⋯ › Disconnect** (the database itself stays on the server), and `t3-box`'s page
**⋯ › Remove machine**.

## What you did

| Step | Where | LayerFS calls |
|---|---|---|
| New machine | **Add › New machine**, **Lima › Create** | `machine create` |
| Connect a database | **Add › Connect a database** (we used the terminal) | `store connect` |
| Attach, detach | Store › **Machines** › **Attach machine**, **✕** | `store attach`, `store detach` |
| Project | Store › **Add project** | `project init` |
| Sandboxes and Workspaces | **Machines › New Sandbox**, project › **Workspaces › Mount a Workspace** | `sandbox create`, `branch fork`, `workspace mount` |
| Move | Store › **Move to…** | `store move` |
| Clean up | **✕**, **Remove Sandbox…**, **Stop** | `workspace unmount`, `sandbox remove`, `store detach`, `machine stop` |
