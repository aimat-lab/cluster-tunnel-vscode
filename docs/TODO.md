# Tasks

- [x] **Raise the output limit for `ctun` calls.** `Ctun.run` in `src/ctun.ts` calls
  `execFile` without `maxBuffer`, so Node stops `ctun` when its output passes 1 MiB.
  - Symptom: `ctun jobs list --json --since 7d failed (exit ?):` with no further message.
    Seen in 0.2.0 with 989 jobs (1,176,487 bytes); a 24h window (362,323 bytes) still fits.
  - Fix: pass `maxBuffer: 64 * 1024 * 1024` in the `execFile` options.
  - Also: `toCtunError` drops non-numeric error codes such as
    `ERR_CHILD_PROCESS_STDIO_MAXBUFFER` and shows `?`. Show the code instead.
  - Test: a launcher that prints more than 1 MiB of valid JSON must parse.

Plan for the rest: [plans/wsl-login-speed-skill.md](plans/wsl-login-speed-skill.md).

- [x] **Run ctun only in WSL on Windows**, with one config (part A).
- [x] **One login form instead of three input boxes** (part B).
- [x] **Make login, response times and overall responsiveness much better** (part C).
- [x] **Measure the ssh handshake** in a login to each cluster (part C). If it is the slowest
  part, start ssh when the login window opens.
  - Measured 2026-12-21: ssh start to first prompt takes 0.27 to 0.40 s. Not the slowest
    part, so ssh does not start early. Numbers in the plan.
- [x] **Show something at once when a window reloads** (part C, "Everything else", step 3).
  - Symptom: after a window reload the extension takes too long to be usable.
  - Every start asks ctun for everything again. Measured 2026-12-20: status 0.5 s, jobs of
    24h 1.6 s, projects of all time 2.3 s. VS Code's own start comes on top, not measured.
  - Fix: show the last known data at once, marked with its age, and refresh behind it.
- [x] **Show in the Setup view when the Claude skill is outdated** (part D).

- [ ] **Show the cluster usage**: job hours and queue waits as plots on a dashboard. Plan:
  [plans/cluster-usage-window.md](plans/cluster-usage-window.md). Open: the check on the real
  clusters.
