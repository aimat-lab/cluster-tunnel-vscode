# Cluster Tunnel for VS Code

Your HPC clusters and Slurm jobs, inside VS Code. Log in with OTP, watch your jobs
on every cluster, sort them into projects, read the notes your agents write about
them, and see what each project costs in GPU hours.

![A tour: the jobs of two clusters, one job's details, then the usage dashboard](docs/images/overview.gif)

The extension is a thin wrapper around the
[`ctun`](https://github.com/aimat-lab/cluster-tunnel) CLI. It has no SSH of its
own, and your password and OTP go straight to ctun's stdin.

## Quick start

1. **Install ctun** 0.9.0 or newer, as its
   [README](https://github.com/aimat-lab/cluster-tunnel) describes, and run
   `ctun config --init`. On Windows, ctun runs inside WSL 2;
   its README has the steps.
2. **Install the extension** from the
   [Marketplace](https://marketplace.visualstudio.com/items?itemName=AiMatGroup.cluster-tunnel):
   search for **Cluster Tunnel** in the Extensions view (`Ctrl+Shift+X`), or run

   ```bash
   code --install-extension AiMatGroup.cluster-tunnel
   ```

3. **Log in.** Open the ctun icon in the activity bar and click **Log in** under
   a cluster.

The **Setup** view in the sidebar shows what is missing and fixes it in one click.

## Features

### Log in from VS Code

Each cluster shows its tunnel state, budget use and running / queued jobs. Drag a
cluster (or press Alt+Up / Alt+Down on it) to reorder them. **Log in**
opens a small window for the OTP, password and budget. `ctun login -i` from an
agent or terminal opens the same one.

![Logging in to a cluster, whose jobs then join the table](docs/images/login.gif)

### All your jobs in one table

Jobs from every connected cluster, grouped by project. **Filter** opens the
filters for state, time, cluster and columns; the line beside it says what the
table shows. Click a project in the sidebar to see all its jobs, however old
(fast with ctun 0.12, slower with an older one). Click a job to see the agent's note, the commit it ran, and the
commits since the previous run of the same job.

![Cluster jobs table with project bands and an open job](docs/images/jobs-table.png)

### See what your projects cost and how long you wait

The **Cluster usage** tab (the button above the clusters, needs ctun 0.12) answers two
questions from your own jobs of the last 7 to 180 days, on every cluster.

**What does each project cost?** Total job, GPU or core hours per project, cluster or
final state, or the same hours day by day.

![GPU hours of the last 30 days, one bar per project with its share](docs/images/usage-projects.png)

**How long will I wait if I ask for more hours?** The queue wait for each time limit you
requested, per cluster. Here an 8-hour job waits about 2 hours on one cluster and 30
minutes on the other.

![Median queue wait by requested time limit, for two clusters](docs/images/usage-wait.png)

More plots show the wait by weekday or time of day, and how much of their time limit your
jobs use. Put the ones you need on the dashboard: split panes, drag the lines between them,
and give each its own plot, cluster and project. Fetched jobs stay on your PC, so the plots
also show while a cluster is not connected.

### Organize jobs into projects

Drag jobs onto a project, nest projects with `/`, rename them. The project is
stored in the job's record on the cluster, so every machine and agent sees it.

![Dragging selected jobs onto a project band](docs/images/drag-jobs.gif)

### Customize note writing

Tell agents how you want notes written, e.g. "always name the learning rate".
**Customize note writing…** (in the Command Palette) opens `writing-notes.local.md` in ctun's Claude Code skill. Agents follow
it over the skill's own guide, and updating the skill keeps your file.

![writing-notes.local.md with example directions](docs/images/customize-notes.png)

### See what was sent

The **Commands** tab lists every command sent to a cluster this session, with
the state of each submitted job.

![Commands sent to a cluster, each submitted job with its state](docs/images/commands-tab.png)

### W&B training metrics

Turn on the W&B add-on to see each job's epoch and metrics next to it. Your
training script tags the run with its Slurm job:

```python
slurm_job_id = os.environ.get("SLURM_JOB_ID")
if slurm_job_id:
    run.tags = (*run.tags, f"slurm:{os.environ['SLURM_CLUSTER_NAME']}:{slurm_job_id}")
```

Full guide: [docs/wandb-tagging.md](docs/wandb-tagging.md), also **ctun: How to
Tag W&B Runs**.

![Job details with the W&B Training line](docs/images/wandb-training.png)

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `ctun.path` | `ctun` | The `ctun` executable, if it is not on `PATH`. |
| `ctun.login.method` | `vscode` | `vscode`: a small VS Code window. `window`: ctun's own login window. |
| `ctun.addons.wandb.enabled` | `false` | Turns on the W&B add-on. |
| `ctun.addons.wandb.entity` | empty | W&B user or team to search; empty means the API key's own. |
| `ctun.addons.wandb.metrics` | `val/loss`, `val/mae_T_trans` | Metrics shown per run. |

## Development

```bash
npm install
npm test            # compile + unit tests (fixture JSON, no cluster)
npm run test:host   # starts a downloaded VS Code and activates the extension
npm run film        # makes the README's GIFs and screenshots in a real VS Code with invented clusters
npm run package     # builds cluster-tunnel-<version>.vsix
```

Press F5 to start an Extension Development Host. To install the extension into
your VS Code after every commit, run `git config core.hooksPath .githooks` once.

Branches: `main` works with the released ctun and gets published; `dev` adds
features that need unreleased ctun changes. See [PUBLISHING.md](PUBLISHING.md).
