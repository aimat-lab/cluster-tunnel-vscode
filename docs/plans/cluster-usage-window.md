# Plan: the Cluster usage window

Status: built 2026-12-24 (Parts 1 and 2); the Gate is open. Branches: `release/0.12.0` (cluster-tunnel) and
`release/0.3.0` (cluster-tunnel-vscode).

Mockup, the UI specification: <https://claude.ai/artifact/7zp6PDPj8jnGqCFDnTQN9W>.

## What it is

An editor tab "Cluster usage" that shows where job hours went and how long jobs wait. Example:
4 GPUs for 10 hours, submitted 08:00 and started 09:30, is 10 job hours, 40 GPU hours and a
queue wait of 90 minutes.

Tabs: **Dashboard**, then one per plot: Hours per day, Total hours, Wait distribution, Wait by
submission time, Wait by time limit, Time limit use. The dashboard tiles plots like tmux.

## Decisions

Do not re-open these without the user.

| # | Decision |
| --- | --- |
| U1 | **One period for the whole window**: 7, 30, 90, 180 days or custom dates. Why: two plots side by side must show the same time span to be comparable. |
| U2 | **ctun passes on Slurm's facts, the extension calculates.** Why: a new plot then needs no ctun release. The one exception is `gpus`: ctun reads the count from Slurm's TRES text, since that format is Slurm's, not the plot's. |
| U3 | **A job history file per cluster on the PC**, in the extension's global storage. Why: the window works while a tunnel is down, a refresh asks only for the new jobs, and jobs stay after the cluster deletes them. |
| U4 | **Dashboard as a split tree** without gaps. Each pane keeps at least 30% of the window's width and height, so at most 3×3. |
| U5 | **The extension builds the model, the webview only draws it**, as in "Cluster jobs". Why: the numbers and the layout rules are then testable without a browser. |

## Definitions

- **Hours**: run time × 1 (job hours), × GPUs (GPU hours) or × cores (core hours, Slurm's CPU
  count). Jobs that run at the same time add up. A job past midnight is split between the days.
- **Queue wait**: start − *eligible* time. Without a dependency or a `--begin` time, eligible is
  the submit time. Why not submit: a job that waits a day for another job did not wait for the
  cluster. A job that never started has no wait.
- **Times** are the cluster's local time, as Slurm prints them, without a time zone. They are
  never compared with the UTC times of a job record.
- **Period**: hours count where they were run; waits count by when the job became eligible.

## Part 1: ctun

`jobs --json` gets five fields per job, all strings as `start` is, `""` when unknown:

| Field | Active job | Finished job |
| --- | --- | --- |
| `submit` | squeue `%V` | sacct `Submit` |
| `eligible` | sacct `Eligible` | sacct `Eligible` |
| `end` | `""` | sacct `End` |
| `cpus` | squeue `%C` | sacct `NCPUS` |
| `gpus` | sacct `AllocTRES` | sacct `AllocTRES` |

The probe's `sacct` call already lists unfinished jobs and drops them. It now prints them with
the source `unfinished`, and ctun copies `eligible` and `gpus` from them into the queue's entry.
Why not squeue's `%b`: it is per node and misses `--gpus`. With `--since 0` there is no `sacct`
call, so both stay `""`.

Each cluster also gets `accounting_error`: why finished jobs are missing, e.g. a range `sacct`
refuses. Without it a failed `sacct` looks like "no jobs", and the history would keep that.

Done when: tests pass, a job name with `|` still parses, and CHANGELOG and reference cover it.

## Part 2: extension

| File | Concern |
| --- | --- |
| `src/usage/usageJob.ts`, `jobMeasures.ts` | one job in numbers, from a ctun job; its hours and queue wait |
| `src/usage/clusterHistory.ts`, `jobHistoryFile.ts`, `jobHistory.ts` | the job history: merge rules, its files, and the service that fetches |
| `src/usage/plotSettings.ts`, `plotControls.ts` | what a person can choose per plot, and the period |
| `src/usage/plotModel.ts` | what the webview draws: marks in percent of the plot area |
| `src/usage/calendar.ts`, `period.ts`, `statistics.ts`, `plotText.ts` | days, periods, quantiles and axis ticks, number texts |
| `src/usage/colors.ts`, `series.ts` | which color a cluster, project or state has in every plot |
| `src/usage/plots/` | one file per plot, what they share, and `buildPlot` |
| `src/usage/paneTree.ts` | the split tree: split, close, resize, move |
| `src/usage/usageLayout.ts`, `usageLayoutStore.ts` | the remembered dashboard, period and tab |
| `src/usage/usageState.ts`, `usageModel.ts` | what each click changes, and the model the webview draws |
| `src/usagePanel.ts`, `media/usage.js`, `media/usage.css` | the tab and its drawing |

### Job history

- First fetch: 180 days. Later fetches: since the last one plus one hour, because accounting can lag.
- **Refresh** loads the 180 days again, which also picks up projects changed on another machine.
  A move or rename in this extension reaches the history at once, and a rename also the plots
  limited to the project.
- A fetch without its finished jobs or its job records is not stored: it would look complete, or
  all its jobs unassigned.
- A cluster renamed in ctun's config keeps its history: Slurm's own cluster name matches it.
- Two VS Code windows share the files. Each write reads the file again, merges and renames.
- Every 5 minutes while the tab is visible, live clusters are fetched again.

### Known limits

- A job array limited with `%N` waits for itself; its tasks show long waits.
- A wait across a daylight-saving change is off by one hour.
- Needs ctun 0.12. With an older one the window says so.
- With two VS Code windows, a Refresh running in one can bring back a job's old project in the
  history when the other moves it meanwhile. The next Refresh corrects it.
- After a cluster is renamed in ctun's config, a second open window counts its jobs twice until
  that window is reloaded.

## Not in this plan

- A "Submitted" column in "Cluster jobs". Part 1 makes it possible.

## Gate: real clusters

kcist passed the first three on 2026-12-24: 168 jobs in 0.9 s (306 KB). Hours and waits match a separate
calculation. Its waits are almost all 0. justus2 gave 3,275 jobs of 180 days, all with submit and
eligible times, and fills the wait plots.

- [ ] `submit`, `eligible`, `cpus`, `gpus` are right on haicore, kcist, bwuni3 and justus2.
- [ ] Time and size of the first 180-day fetch.
- [ ] No cluster refuses a 180-day range (Slurm's `MaxQueryTimeRange`). One that does never gets a
  history; the first fetch would then have to ask for less.
- [ ] `sacct` exits with an error when it refuses, and without one for `-j` with purged job IDs.
