# Electrify AI Manager — HTML-to-MP4 renderer

This repository includes a small, server-side HTML video renderer designed for the Electrify AI Manager workflow:

**Google Sheets / Apps Script → Gemini-generated HTML → GitHub Contents API → GitHub Actions → Playwright + FFmpeg → MP4 artifact → review / optional publishing.**

The renderer is based on a deliberately simple contract that matches the supplied HTML video: `window.DURATION`, `window.seek(seconds)`, and optional `window.renderAudio()`. It captures the SVG stage at 30 fps and encodes H.264 MP4 with `yuv420p`, suitable for common Facebook and Reels playback.

## Repository structure

- `templates/promo-10s.html` — 10-second promotional template.
- `templates/feature-reel.html` — 20-second feature reel.
- `templates/job.html` — working target updated by Apps Script.
- `scripts/render.mjs` — Playwright frame capture and FFmpeg muxing.
- `.github/workflows/render.yml` — manual GitHub Actions render workflow.
- `apps-script/triggerRender.gs` — Apps Script helper to commit HTML and dispatch a render.

## Local test

Requirements: Node.js 20+, FFmpeg, and Playwright Chromium.

```bash
npm install --no-save playwright
npx playwright install chromium
# Install ffmpeg using your OS package manager.
node scripts/render.mjs templates/promo-10s.html output.mp4
```

The HTML must expose:
- `window.DURATION`: duration in seconds (maximum 90 seconds in this sample renderer).
- `window.seek(time)`: synchronously draw the requested frame.
- Optional `window.renderAudio()`: return a WAV `Blob`.

Keep the stage at 1080×1920 for vertical 9:16 output. The renderer captures `#stage`; if you change its ID, update `scripts/render.mjs`.

## GitHub Actions setup

1. Ensure Actions are enabled for this repository.
2. In **Settings → Secrets and variables → Actions**, add the secrets you need:
   - `VIDEO_WEBHOOK_URL` — optional HTTPS endpoint to receive the rendered MP4 as multipart form data (`video`, `filename`). Use this to hand the video to a review/approval step.
   - `FB_PAGE_ID` — optional Facebook Page ID, only for direct publishing.
   - `FB_PAGE_ACCESS_TOKEN` — optional Page access token, only for direct publishing. Treat it as a password.
   - `FB_GRAPH_API_VERSION` — optional Graph API version string, e.g. the version currently supported by your Meta app.
3. The workflow is started from **Actions → Render HTML video → Run workflow**. Select the HTML path and output filename. Leave direct Facebook publishing off unless you explicitly intend to publish immediately.

No token or Facebook credential belongs in a template, HTML file, or committed source code.

## Fine-grained GitHub Personal Access Token

Create a fine-grained PAT at **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens**.

- Resource owner: your account.
- Repository access: only this repository.
- Repository permissions:
  - **Contents: Read and write** — Apps Script reads the current target file and commits the generated HTML.
  - **Actions: Read and write** — Apps Script dispatches the workflow.
- Generate the token and save it only in Apps Script **Project Settings → Script Properties** as `GITHUB_TOKEN`. Also set:
  - `GITHUB_REPO` = `EngMujakata/Electrify-AI-Manager-`
  - `GITHUB_BRANCH` = `main`

Never paste the PAT into a Sheet cell, HTML, GitHub commit, or source file.

## Apps Script setup

1. Add the contents of `apps-script/triggerRender.gs` to your Apps Script project.
2. Add the three Script Properties above.
3. Call `triggerVideoRender(geminiGeneratedHtml, "big-drop-reel.mp4")` after Gemini has produced and validated the HTML.
4. The function commits to `templates/job.html` and starts the workflow. The workflow_dispatch API returns HTTP 204 when accepted.
5. Open the repository's **Actions** tab and download the `rendered-video` artifact when the job finishes.

For an approval-first publishing process, keep `publish_to_facebook=false`. Download or receive the MP4, show it for approval, then publish only after approval. The optional direct-publish input intentionally bypasses that approval step.

## Free-tier and billing notes

- GitHub-hosted standard runners are free for public repositories. This repository is public, so standard Ubuntu Actions compute is currently free under GitHub's published policy.
- Private repositories use the plan's included Actions compute and storage allowances; additional usage can be billed. Check your account's current billing page before switching this repository to private.
- Uploaded artifacts consume storage and expire after 7 days in this workflow.
- This does not use a paid video-generation API. GitHub Actions provides the machine, while Chromium and FFmpeg render the HTML. Very frequent renders can still hit GitHub concurrency, artifact-storage, or usage limits.
- Gemini API usage is separate from rendering and remains subject to the Gemini plan/quota you use.

## Upstream reference

The architecture was informed by [nexu-io/html-video](https://github.com/nexu-io/html-video), an Apache-2.0 project. This integration is a small custom renderer rather than a full clone of that monorepo. If you want to import the upstream gallery and studio later, use GitHub's **Fork** button on https://github.com/nexu-io/html-video and choose your account, or clone it locally and push it to a new repository. Preserve its Apache-2.0 LICENSE and attribution files when redistributing upstream code or templates.
