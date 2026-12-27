---
name: film-readme
description: Update the README's GIFs and screenshots, which a script takes in a real VS Code with invented clusters. Use when asked to update the README images, film a feature, or refresh the README after UI changes. Optional arguments name the images to retake, e.g. `/film-readme login`.
---

# Film the README

`npm run film` makes every image of the README, `npm run film -- login usage-wait` only the
named ones. Each takes about 30 s, opens a VS Code window and overwrites its file in `docs/images/`.

## Steps

1. **Pick the images.** With arguments, take those. Without, find what changed since they were
   last taken, in commits and in the working tree:
   `git log -1 --format=%h -- docs/images`, then `git diff --stat <commit> -- media src package.json`
   and the newest section of `CHANGELOG.md`. Match the changes to the table below. Retake only
   those: every image shows today's dates, so each retake changes its file.
2. **Propose before adding.** For a feature no image shows, tell the user which image to change
   or add and why, and wait for the answer. Use a GIF only where the movement is the message; use
   a screenshot for what a reader studies, such as a table or a plot.
3. **Update the scripts** in `src/film/` if a step or the mock data no longer fits.
4. **Film**, at most two images at the same time: more slow VS Code down and it shows warnings.
5. **Look at every new image.** Read PNGs directly. For a GIF, make a contact sheet in the
   scratchpad and read that:
   `node_modules/ffmpeg-static/ffmpeg -v error -y -i docs/images/login.gif -vf "fps=1,scale=800:-1,tile=3x5" -frames:v 1 <scratchpad>/sheet.png`
   Check for cut-off columns, notifications, tooltips over data, and a last frame that shows the result.
6. **Update `README.md`**: the text, alt text and order that the images need.
7. **Run `npm test`** and report the images, their sizes and any bug they revealed. Do not commit.

## Images

| Name | Script | Shows |
|---|---|---|
| `overview` (GIF) | `clips/overview.ts` | jobs, one job's details, the usage dashboard |
| `login` (GIF) | `clips/login.ts` | the login window, and the cluster that connects |
| `jobs-table` | `screenshots/jobsTable.ts` | the jobs by project, one of them open |
| `usage-projects` | `screenshots/usage.ts` | GPU hours per project |
| `usage-wait` | `screenshots/usage.ts` | queue wait by requested time limit |
| `drag-jobs` (GIF) | `clips/dragJobs.ts` | three jobs dropped on a project |
| `commands-tab` | `screenshots/commandsTab.ts` | the commands sent, with their jobs' states |

Taken by hand, not by the script: `customize-notes.png`, and `wandb-training.png`, whose data
comes from the W&B web API.

## Where things are

- `film.ts`: the list of images. A new one is a `Clip` or `Screenshot` (`readmeImage.ts`) added there.
- `mockCtun/demoClusters.ts` and `demoHistory.ts`: the invented jobs, commands and job history.
  All images share them, so after a change look at every image that shows the changed data.
- `mockCtun/commands.ts`: the ctun commands the mock answers. It throws for any other, so a
  feature that calls a new one needs it here.
- `filmWindow.ts`: the VS Code settings and its pinned version.

## When it fails

The error names a screenshot of the window at that moment. Usually a label or class name the
script looks for has changed in `media/` or in VS Code. The old image stays.

Drags inside a webview need `dragInWebview`: Playwright's own drop never arrives there.
