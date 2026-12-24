# Plan: ctun only in WSL, one login form, faster calls, skill updates

Status: 2026-12-19. Part B is built. Part A is built in both
repos, but not released or installed yet. C and D are proposals. The
decisions marked **open** need the user.

Four parts. Each can ship alone, but A gives most of C's speed-up, so build A first.
ctun changes go to `cluster-tunnel`, extension changes to this repo.

## Today, measured

Windows 11, ctun 0.9.0, two live clusters (kcist, justus2), 2-4 runs each, 2026-12-19.
"Linux ctun" was a throwaway install in WSL, started from Windows through `wsl.exe`.

| Call | Windows ctun | Linux ctun | Saved |
| --- | --- | --- | --- |
| `--version` (start-up only) | 0.33 s | 0.21 s | 0.12 s |
| `info` | 0.8 s | 0.3 s | 0.5 s |
| `status` (4 clusters) | 1.05 s | 0.35 s | 0.7 s |
| `jobs list --since 24h` (both clusters) | 3.1-3.4 s | about 1.7 s (1.5 s inside WSL) | 1.5 s |

Why: Windows ctun starts `wsl.exe` for every ssh call, at 0.1-0.2 s each. `ssh -O check`
itself takes 5 ms inside WSL. The network is the smaller part: one command over the live
tunnel takes 0.05 s (kcist) or 0.14 s (justus2).

Not measured: a whole login. It needs a person with an OTP.

## A. ctun runs only in WSL

**Problem.** WSL is required on Windows anyway, yet there are two configs, two sets of
budget scripts and two session stores. They have drifted: the Windows config has four
clusters, the WSL config has only haicore. The control sockets are already shared.

**Goal.** One ctun, one config and one state, all inside WSL. Windows only forwards.

| Option | For | Against |
| --- | --- | --- |
| **1. Forward everything to a Linux ctun (recommended)** | one config; fastest; `wsl.py` and most Windows branches can go | ctun must be installed in WSL |
| 2. Windows ctun reads the config in WSL | no install in WSL | stays slow; keeps the bridge code |
| 3. Sync the two configs | small change | keeps the duplication |

**ctun**

1. On Windows, `ctun` becomes a forwarder: `wsl.exe [-d <distro>] -e <ctun in WSL> ARGS`.
   It must start before any heavy import. Arguments with spaces, quotes, `$` and `%`
   arrive unchanged through `wsl.exe -e` (checked).
2. If WSL or the Linux ctun is missing, it says so and prints the install command.
3. The distro comes from an environment variable, else WSL's default. `wsl_distro` can't
   stay in the config, because the config is now inside the distro.
4. `upload` and `download` still accept `C:\...`; the Linux ctun translates with `wslpath`.
5. A one-time migration copies the Windows config, budget scripts, sessions and command
   logs into WSL. It shows the differences and asks before it replaces anything. It
   keeps the Windows files as a backup.
6. Keep `wsl.py` and the streamed `pty_login.py` for now: the Python API on Windows
   (`cluster_tunnel.api`) still uses them.

**Extension**

7. Moved to part C: call `wsl.exe -e ctun` directly, without the forwarder.
8. Open the config through `\\wsl.localhost\<distro>\...`.
9. Setup view: the ctun row says when WSL or the ctun in WSL needs setup (exit code 15);
   its tooltip has the command to run.
10. New login bridge. `ctun login -i` reaches VS Code through a Windows named pipe today,
    which a Linux process can't open as a Unix socket. The forwarder names its Windows
    Python in `CTUN_WINDOWS_PYTHON`, and ctun in WSL talks to the pipe through it. The
    extension needs no change.

**Trap.** Today's shortcut points the wrong way: on the user's machine
`~/.local/bin/ctun` in WSL is a symlink to the Windows `ctun.exe` (since 2026-12-14). So
both sides already share the Windows config, but a call from WSL goes to Windows and back.
With a forwarder, that is an endless loop. The
forwarder refuses a target that is a Windows program and says how to remove the link.

**Done when:** `ctun config --path` prints the same WSL path from PowerShell, Git Bash and
WSL; a tunnel opened on one side works on the other; agents on both sides get the login
form; a live tunnel and its budget session survive the migration.

## B. One login form

**Problem.** VS Code's input box holds one value, so a login takes three steps. ctun's own
window shows all fields at once, but looks out of place.

| Option | For | Against |
| --- | --- | --- |
| **1. Pop-up window of VS Code (recommended)** | room for all fields; theme colours; no tab stays behind | the size needs an internal VS Code command |
| 2. Form inside the cluster's card in the sidebar | simplest; the view is already a webview | small |
| 3. Restyle the tkinter window | works without VS Code | never looks native; after A it needs a GUI in WSL (WSLg, `python3-tk`) |

Decided 2026-12-19: rather a pop-up than the sidebar. Option 2 is the fallback.

```text
┌ Log in to kcist ─────────────────────┐
│ OTP code        [                  ] │
│ Password        [••••••••••••      ] │
│ Budget (jobh)   [100               ] │
│                   [Cancel]  [Log in] │
└──────────────────────────────────────┘
```

VS Code has no dialog with several fields, but it can open an editor in a window of its
own. The form is a custom editor in such a window (`src/loginWindow.ts`).

1. **Built 2026-12-19.** The window opens at 460 x 310, in front, with the focus in the
   first field. The size needs an internal command, `_workbench.openWith`; the public one
   takes no size. The same code is in 1.142, 1.143 and 1.151. Where it fails, the window
   opens in VS Code's default size. Not tried: Linux, macOS, and VS Code 1.100, the
   extension's minimum.
2. **Log in** and an agent's `ctun login -i` open the same window; for an agent, a line
   says so. Enter submits, Escape cancels. Fields the cluster doesn't need are not shown.
3. A failed login keeps the window open, shows the error in it and keeps the budget.
   A successful one closes it.
4. The secrets go from the form to the extension to ctun's stdin. They are never put in
   webview state, logs or settings, and the fields are cleared on submit.
5. The tkinter window stays as the fallback without VS Code. The input boxes go.

**Done when:** a login is one form and one Enter, in light, dark and high-contrast themes.

## C. Faster

**Login.** Apart from the ssh handshake, today's flow costs about this (summed from the
single calls above, not measured as a whole):

| Phase | Today | After | How |
| --- | --- | --- | --- |
| click to first field | 0.8 s (`info`) | 0 s | load `info` with the status, before the click |
| submit to ssh start | about 0.8 s | about 0.3 s | part A: no preflight or bridge calls |
| ssh up to "connected" | about 0.9 s (`status` with budget probe) | 0 s | trust ctun's exit code; it already checked the tunnel |
| card shows "connected" | about 1 s more | 0 s | update the card first, load jobs after |

The handshake itself is the unknown. First add timestamps and log in once per cluster.
If it is the largest part, start ssh when the form opens, so the prompts already wait when
the user submits. That needs a new ctun command and a limit on idle connections, so do it
only if the numbers justify it.

**Everything else**

1. `jobs`, `projects` and `status` ask the clusters one after another. Ask them in
   parallel: the total becomes the slowest cluster, not the sum.
2. `jobs` makes several calls per cluster (jobs, then records). Merge them into one.
   justus2 needs 1.6 s at a 0.14 s round trip, so first check what Slurm itself takes.
3. At start, show the last known data at once, marked with its age, and refresh behind it.

Not now: a permanent background ctun. It would save only the 0.2 s start-up per call and
adds a process to supervise. Reconsider it if the targets are missed.

**Built 2026-12-20**; the handshake was measured on 2026-12-21 (below). Step 2 is not
needed: the time went into a program start per job on the login node, not into the number
of calls.

| Call, two live clusters | Before | After |
| --- | --- | --- |
| `jobs`, 24 h | 0.9 s | 0.6 s |
| `jobs`, 7 days (1000 jobs) | 4.4 s | 1.0 s |
| `jobs`, 30 days (2700 jobs) | 8.4 s | 2.5 s |
| `projects list` | 1.9 s | 0.4 s |

Measured inside WSL; from Windows, add about 0.3 s. In a test VS Code with a fake ctun that
takes 0.5 s per call, the login window opens after 0.3 s instead of 0.8 s, and the card
shows "connected" 0.6 s after the login.

**Targets:** status under 0.5 s; jobs under 2 s; login overhead besides the handshake under
0.5 s.

**Handshake, measured 2026-12-21.** An early ssh start saves only the time from ssh start to
the first prompt. The measurement ran a fresh ssh from WSL with the master's options, three
times per cluster, and stopped at the first prompt without an answer:

| Cluster | ssh start to first prompt | TCP connect |
| --- | --- | --- |
| justus2 | 0.27 s | 0.03 s |
| haicore | 0.27 to 0.32 s | 0.03 s |
| bwuni3 | 0.39 to 0.41 s | 0.03 s |
| kcist | no prompt: key login, 0.49 s in total | 0.03 s |

Not measured: the time from the submitted answers to a live master. An early start can't
save that part. **Decision: ssh does not start early.** At most it saves 0.4 s, about as
much as the other login overhead. It costs a new ctun command and a limit on idle
connections, and on kcist it saves nothing.

## D. Show when the skill is outdated

**Problem.** The Setup view only checks that `SKILL.md` exists. An old skill looks fine.

| Option | For | Against |
| --- | --- | --- |
| **1. Version number in `SKILL.md` (decided 2026-12-19)** | readable; needs no file comparison | wrong when someone forgets to bump it |
| 2. Compare file contents with ctun's release tag | nobody has to bump anything | shows no version |
| 3. Save the ctun version at install | simple | flags every release, even without a skill change |

1. ctun: add `metadata.version` to `skill/SKILL.md`.
2. ctun: add the rule to `CLAUDE.md`, which agents load in that repo: "Every change under
   `skill/` bumps `metadata.version` in `skill/SKILL.md`."
3. ctun: a CI check that fails when a pull request changes `skill/` but not the version.
   It catches changes made without an agent.
4. Extension: read the version of each installed copy, and the version at the tag of the
   installed ctun from GitHub. Cache the latter per ctun version. Offline, show the
   installed version without a claim. A copy without a version counts as outdated.
5. On Windows there are two copies: `~/.claude/skills/cluster-tunnel` on Windows and the
   same path in WSL, because Claude Code reads the one on its own side. Check both, and
   let one **Update** bring both up to date. Skip a side that has no `~/.claude`.
6. Setup row: "1.2.0, up to date" or "1.1.0, update to 1.2.0"; if the copies differ, one
   child row per side. Show one notification per new version.
7. An update never touches `writing-notes.local.md`.

A skill change reaches users with a ctun release, not before. That is on purpose: the
skill describes the commands of that version.

**Built 2026-12-20.** Two changes from the steps above: the latest version is kept per
window, not on disk, and CI compares with `main`, so one bump per release is enough. With
ctun 0.10 or older the row claims nothing, as their skill has no version.

**Done when:** an old copy on either side shows the update, and **Update** clears it on both.

## Order

1. D (small, independent)
2. A
3. C: measure again, then the steps that still matter
4. B is done; A's new login bridge must open the same window

## Open decisions

1. A: forward everything to a Linux ctun (option 1)?
2. C: are the targets right?
