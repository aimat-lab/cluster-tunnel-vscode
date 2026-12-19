# Tasks

- [ ] **Raise the output limit for `ctun` calls.** `Ctun.run` in `src/ctun.ts` calls
  `execFile` without `maxBuffer`, so Node stops `ctun` when its output passes 1 MiB.
  - Symptom: `ctun jobs list --json --since 7d failed (exit ?):` with no further message.
    Seen in 0.2.0 with 989 jobs (1,176,487 bytes); a 24h window (362,323 bytes) still fits.
  - Fix: pass `maxBuffer: 64 * 1024 * 1024` in the `execFile` options.
  - Also: `toCtunError` drops non-numeric error codes such as
    `ERR_CHILD_PROCESS_STDIO_MAXBUFFER` and shows `?`. Show the code instead.
  - Test: a launcher that prints more than 1 MiB of valid JSON must parse.
