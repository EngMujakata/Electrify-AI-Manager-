import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [templatePath, outputName = "output.mp4"] = process.argv.slice(2);
if (!templatePath) throw new Error("Usage: node scripts/render.mjs <template.html> [output.mp4]");
const root = process.cwd();
const templatesRoot = path.resolve(root, "templates") + path.sep;
const htmlPath = path.resolve(root, templatePath);
if (!htmlPath.startsWith(templatesRoot)) throw new Error("template_path must point inside templates/");
if (!/^[A-Za-z0-9._-]+\\.mp4$/i.test(outputName)) throw new Error("output_name must be a simple .mp4 filename");
const outputPath = path.resolve(root, outputName);
const tempDir = path.join(root, ".render-tmp");
await rm(tempDir, { recursive: true, force: true });
await mkdir(tempDir, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(htmlPath).href + "?render", { waitUntil: "load" });
  const duration = await page.evaluate(() => window.DURATION);
  if (!Number.isFinite(duration) || duration <= 0 || duration > 90) throw new Error("Invalid window.DURATION (must be 0-90 seconds)");
  await page.evaluate(async () => { await document.fonts.ready; window.seek(0); });
  const stage = page.locator("#stage");
  const frames = Math.ceil(duration * 30);
  for (let frame = 0; frame < frames; frame++) {
    await page.evaluate(t => window.seek(t), frame / 30);
    await stage.screenshot({ path: path.join(tempDir, `frame-${String(frame).padStart(6, "0")}.png`) });
  }
  let audioPath = null;
  const hasAudio = await page.evaluate(() => typeof window.renderAudio === "function");
  if (hasAudio) {
    const base64 = await page.evaluate(async () => {
      const blob = await window.renderAudio();
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    });
    audioPath = path.join(tempDir, "audio.wav");
    await writeFile(audioPath, Buffer.from(base64, "base64"));
  }
  const args = ["-y", "-framerate", "30", "-i", path.join(tempDir, "frame-%06d.png")];
  if (audioPath) args.push("-i", audioPath);
  args.push("-t", String(duration), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30");
  if (audioPath) args.push("-c:a", "aac", "-b:a", "160k", "-shortest"); else args.push("-an");
  args.push("-movflags", "+faststart", outputPath);
  await new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", args, { stdio: "inherit" });
    proc.on("error", reject);
    proc.on("close", code => code === 0 ? resolve() : reject(new Error("ffmpeg exited with code " + code)));
  });
  console.log(`Rendered ${duration}s video: ${outputPath}`);
} finally {
  await browser.close();
  await rm(tempDir, { recursive: true, force: true });
}
