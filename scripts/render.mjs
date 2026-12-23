import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const inputPath = process.env.TEMPLATE_PATH;
const outputName = safeName(process.env.OUTPUT_NAME || "electrify-video.mp4");
const jobId = process.env.JOB_ID || "";
const callbackUrl = process.env.APPS_SCRIPT_CALLBACK_URL || "";
const callbackSecret = process.env.ELECTRIFY_VIDEO_CALLBACK_SECRET || "";
const fps = Number(process.env.FPS || 30);
const maxDuration = Number(process.env.MAX_DURATION_SECONDS || 45);
const maxCallbackBytes = Number(process.env.MAX_CALLBACK_BYTES || 18 * 1024 * 1024);

function safeName(value) {
  const base = path.basename(String(value)).replace(/[^a-zA-Z0-9._-]/g, "_");
  return base.toLowerCase().endsWith(".mp4") ? base : `${base}.mp4`;
}

async function callback(payload) {
  if (!callbackUrl || !callbackSecret || !jobId) {
    throw new Error("Apps Script callback URL, secret, and job ID must be configured.");
  }
  const body = JSON.stringify({ secret: callbackSecret, jobId, ...payload });
  const response = await fetch(callbackUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    redirect: "follow",
    signal: AbortSignal.timeout(120000)
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Apps Script callback returned HTTP ${response.status}: ${text.slice(0, 1200)}`);
  let parsed;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  if (parsed && parsed.success === false) {
    throw new Error(`Apps Script rejected callback: ${parsed.error || text.slice(0, 1200)}`);
  }
  console.log("Apps Script callback response:", text.slice(0, 1200));
}

async function main() {
  if (!inputPath) throw new Error("TEMPLATE_PATH is required.");
  if (!jobId) throw new Error("JOB_ID is required.");
  const absoluteInput = path.resolve(ROOT, inputPath);
  if (!absoluteInput.startsWith(path.join(ROOT, "video-input") + path.sep)) {
    throw new Error("TEMPLATE_PATH must point inside video-input/.");
  }
  await fs.access(absoluteInput);

  const outputDir = path.join(ROOT, "output");
  const framesDir = path.join(outputDir, `frames-${jobId}`);
  await fs.mkdir(framesDir, { recursive: true });
  const outputPath = path.join(outputDir, outputName);
  const html = await fs.readFile(absoluteInput, "utf8");
  if (!/window\s*\.\s*DURATION\s*=/.test(html) || !/window\s*\.\s*seek\s*=/.test(html)) {
    throw new Error("HTML must define window.DURATION and window.seek(time).");
  }

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 1920 },
      deviceScaleFactor: 1
    });
    page.on("pageerror", error => console.error("Browser page error:", error.message));
    await page.goto(`file://${absoluteInput}`, { waitUntil: "load", timeout: 60000 });
    await page.evaluate(async () => {
      if (document.fonts?.ready) await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });

    const duration = await page.evaluate(() => Number(window.DURATION));
    if (!Number.isFinite(duration) || duration <= 0 || duration > maxDuration) {
      throw new Error(`Invalid video duration: ${duration}. Maximum allowed is ${maxDuration} seconds.`);
    }
    const frameCount = Math.ceil(duration * fps);
    if (frameCount > 1350) throw new Error(`Too many frames (${frameCount}); reduce video duration or FPS.`);

    for (let frame = 0; frame < frameCount; frame++) {
      const time = Math.min(frame / fps, Math.max(0, duration - 1 / fps));
      await page.evaluate(t => { window.seek(t); }, time);
      await page.screenshot({
        path: path.join(framesDir, `frame-${String(frame).padStart(6, "0")}.png`),
        type: "png",
        animations: "disabled"
      });
      if (frame % 90 === 0) console.log(`Rendered frame ${frame + 1}/${frameCount}`);
    }
  } finally {
    await browser.close();
  }

  const frameFiles = await fs.readdir(framesDir);
  const renderedFrameCount = frameFiles.filter(name => /^frame-\d{6}\.png$/.test(name)).length;
  const { execa } = await import("execa");
  await execa("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "warning",
    "-framerate", String(fps),
    "-i", path.join(framesDir, "frame-%06d.png"),
    "-frames:v", String(renderedFrameCount),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    outputPath
  ], { stdout: "inherit", stderr: "inherit" });

  const stat = await fs.stat(outputPath);
  console.log(`MP4 created: ${outputPath} (${stat.size} bytes)`);
  if (stat.size > maxCallbackBytes) {
    throw new Error(`MP4 is ${stat.size} bytes, above callback limit ${maxCallbackBytes}. Reduce file size or use direct Drive upload.`);
  }

  const videoBase64 = (await fs.readFile(outputPath)).toString("base64");
  await callback({ status: "completed", filename: outputName, videoBase64 });
  await fs.rm(framesDir, { recursive: true, force: true });
}

main().catch(async error => {
  console.error(error);
  try {
    await callback({ status: "failed", error: String(error?.stack || error).slice(0, 3500) });
  } catch (callbackError) {
    console.error("Failure callback also failed:", callbackError.message);
  }
  process.exitCode = 1;
});
