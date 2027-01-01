#!/usr/bin/env node
// Browser playback check: open the MP4 in a <video> element with Playwright,
// play for 2 seconds, and confirm currentTime moves with no media error.
// This is a desktop browser check, not a phone or TikTok check.

import { existsSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const HERE = dirname(fileURLToPath(import.meta.url));
const mp4 = resolve(process.argv[2] || join(HERE, "out", "midnight-tape-smoke-promo.mp4"));
if (!existsSync(mp4)) {
  console.error("MP4 not found: " + mp4);
  process.exit(1);
}

function findBrowser() {
  const fromEnv = process.env.MAKECLIP_BROWSER;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), ".cache", "ms-playwright");
  if (existsSync(cache)) {
    for (const d of readdirSync(cache).filter((x) => x.startsWith("chromium_headless_shell-")).sort().reverse()) {
      for (const rel of [
        join("chrome-linux", "headless_shell"),
        join("chrome-headless-shell-linux64", "chrome-headless-shell"),
        join("chrome-linux", "chrome-headless-shell"),
      ]) {
        const p = join(cache, d, rel);
        if (existsSync(p)) return p;
      }
    }
  }
  return null;
}

const browserPath = findBrowser();
if (!browserPath) {
  console.error("No browser found. Set MAKECLIP_BROWSER to a Chromium or Chrome binary.");
  process.exit(1);
}

const libDir = join(HERE, ".browser-libs");
const env = { ...process.env };
if (existsSync(libDir)) {
  env.LD_LIBRARY_PATH = libDir + (process.env.LD_LIBRARY_PATH ? ":" + process.env.LD_LIBRARY_PATH : "");
}

const htmlPath = join(dirname(mp4), ".playback-check-" + process.pid + ".html");
writeFileSync(
  htmlPath,
  '<!doctype html><html><body style="margin:0;background:#000">' +
    '<video id="v" src="' + encodeURIComponent(basename(mp4)) + '" muted playsinline preload="auto" ' +
    'style="width:100vw;height:100vh;object-fit:contain"></video></body></html>',
);

let browser;
let ok = false;
try {
  browser = await chromium.launch({
    executablePath: browserPath,
    headless: true,
    env,
    args: ["--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"],
  });
  const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const v = document.getElementById("v");
        if (v.readyState >= 2) return resolve();
        v.addEventListener("loadeddata", () => resolve(), { once: true });
        v.addEventListener("error", () => reject(new Error("media error code " + (v.error && v.error.code))), { once: true });
        setTimeout(() => reject(new Error("timeout waiting for loadeddata")), 15000);
      }),
  );
  const start = await page.evaluate(async () => {
    const v = document.getElementById("v");
    const codecs = v.canPlayType('video/mp4; codecs="avc1.640028"');
    await v.play();
    return {
      currentTime: Number(v.currentTime.toFixed(3)),
      duration: Number(v.duration.toFixed(3)),
      videoWidth: v.videoWidth,
      videoHeight: v.videoHeight,
      readyState: v.readyState,
      canPlayTypeH264: codecs,
    };
  });
  await page.waitForTimeout(2000);
  const end = await page.evaluate(() => {
    const v = document.getElementById("v");
    return {
      currentTime: Number(v.currentTime.toFixed(3)),
      paused: v.paused,
      ended: v.ended,
      readyState: v.readyState,
      errorCode: v.error ? v.error.code : null,
      errorMessage: v.error ? v.error.message : null,
    };
  });
  const moved = Number((end.currentTime - start.currentTime).toFixed(3));
  ok = end.errorCode === null && moved > 0.5 && end.currentTime > 0.5 && pageErrors.length === 0;
  console.log(
    JSON.stringify(
      {
        check: "browser video element playback, desktop Chrome/Chromium only",
        note: "not a phone or TikTok check",
        browser_path: browserPath,
        browser_version: await browser.version(),
        mp4,
        start,
        after_2s: end,
        currentTime_moved_sec: moved,
        page_errors: pageErrors,
        passed: ok,
      },
      null,
      2,
    ),
  );
} catch (err) {
  console.error("playback check error: " + (err && err.message ? err.message : String(err)));
} finally {
  if (browser) await browser.close().catch(() => {});
  try {
    unlinkSync(htmlPath);
  } catch {}
}
process.exit(ok ? 0 : 1);
