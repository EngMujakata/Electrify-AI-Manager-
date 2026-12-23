# Electrify AI Manager — GitHub video renderer setup

This workflow receives HTML video templates from Apps Script, renders them with Chromium and FFmpeg, and sends the MP4 back to the same Apps Script web app. Apps Script saves the finished MP4 in the existing Electrify Generated Graphics Drive folder.

## Required repository layout

- `.github/workflows/render.yml`
- `scripts/render.mjs`
- `package.json`
- `video-input/` (Apps Script commits generated HTML files here)

## GitHub Actions secrets

In **Settings → Secrets and variables → Actions**, add:

- `APPS_SCRIPT_CALLBACK_URL`: the deployed Apps Script Web App URL ending in `/exec`.
- `ELECTRIFY_VIDEO_CALLBACK_SECRET`: the same long random secret stored in Apps Script Script Properties.

## Apps Script Script Properties

Set these in the Apps Script project:

- `GITHUB_OWNER` = `EngMujakata`
- `GITHUB_REPO` = `Electrify-AI-Manager-`
- `GITHUB_BRANCH` = `main`
- `GITHUB_WORKFLOW_FILE` = `render.yml`
- `GITHUB_TOKEN` = fine-grained token with Contents read/write and Actions read/write on this repository only
- `ELECTRIFY_VIDEO_CALLBACK_SECRET` = same value as the GitHub Actions secret

Never put tokens or callback secrets in source files, templates, or Sheets.

## HTML template requirements

Each template must be a complete HTML document and define:

```js
window.DURATION = 25; // seconds
window.seek = function (time) {
  // Draw the exact visual state for this timestamp.
};
```

The renderer calls `window.seek(time)` for every frame at 30 FPS using a 1080 × 1920 viewport. Keep images, fonts, and other assets inline or local; external network resources are not guaranteed. This initial renderer exports silent MP4 video.

Limits: 45 seconds maximum duration and 18 MiB maximum MP4 size for the Apps Script callback. Larger files need a direct-to-Drive upload design.

## Run

1. Run `videoSetup()` in Apps Script.
2. Paste complete HTML templates into the `Video Templates` sheet.
3. Configure the Script Properties and deploy the Apps Script project as a Web App (execute as you; access available to anyone, with the callback secret protecting POST requests).
4. Run `videoAutopilot()` or `generateVideoFromInstruction()`.
5. Check the repository Actions tab for the render run. The MP4 is also retained as a workflow artifact for seven days.

Apps Script sends the HTML to `video-input/`, dispatches `render.yml`, then receives the MP4 through `doPost(e)` and saves it to Drive.
