#!/usr/bin/env node
// makeclip: render an HTML/CSS/Canvas template frame by frame with headless
// Chromium (Playwright) and encode a vertical 1080x1920 MP4 with ffmpeg.
// Optional audio is muxed as AAC 48 kHz stereo. Writes a PNG poster of frame 1.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, copyFileSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const HERE = dirname(fileURLToPath(import.meta.url));
const WIDTH = 1080;
const HEIGHT = 1920;
const TEMPLATES = {
  "smoke-promo": join(HERE, "renderer", "smoke-promo.html"),
  "plugin-tip": join(HERE, "renderer", "plugin-tip.html"),
};
const DEFAULT_TIP = "High pass the reverb. | Keep the low end mono.";

function parseArgs(argv) {
  const args = {
    template: "smoke-promo",
    fps: 30,
    out: join(HERE, "out"),
    title: "",
    duration: 6,
    audio: "",
    tip: DEFAULT_TIP,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error("missing value for " + a);
      return v;
    };
    if (a === "--title") args.title = next();
    else if (a === "--duration") args.duration = Number(next());
    else if (a === "--template") args.template = next();
    else if (a === "--fps") args.fps = Number(next());
    else if (a === "--out") args.out = resolve(next());
    else if (a === "--audio") args.audio = next();
    else if (a === "--tip") args.tip = next();
    else if (a === "--help" || a === "-h") args.help = true;
    else throw new Error("unknown flag: " + a);
  }
  return args;
}

function usage() {
  console.log(
    [
      "Usage: node makeclip.mjs --title \"Track Title\" --duration 6 [--template smoke-promo] [--tip \"Line one | Line two\"] [--audio file.wav] [--fps 30] [--out out]",
      "",
      "Flags:",
      "  --title <text>      Main title on the clip (required)",
      "  --duration <sec>    Clip length, 4 to 8 seconds (required)",
      "  --template <name>   smoke-promo (default) or plugin-tip",
      "  --tip <text>        1 or 2 lines for plugin-tip, split them with | or a newline",
      "  --audio <file>      Audio file (WAV or other ffmpeg input) muxed as AAC 48 kHz stereo",
      "  --fps <n>           Frames per second, integer 12 to 60, default 30",
      "  --out <dir>         Output folder, default ./out",
    ].join("\n"),
  );
}

function slugify(text) {
  const s = String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return s || "clip";
}

function parseTip(text) {
  const parts = String(text).split(/\||\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error("--tip must not be empty");
  if (parts.length > 2) throw new Error("--tip must have 1 or 2 lines (split them with | or a newline)");
  return parts;
}

function findExecutable(envName, candidates) {
  const fromEnv = process.env[envName];
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

function findHeadlessShell() {
  const fromEnv = process.env.MAKECLIP_CHROMIUM;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const cache = join(process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), ".cache", "ms-playwright"));
  if (!existsSync(cache)) return null;
  const dirs = readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse();
  for (const d of dirs) {
    for (const rel of [
      join("chrome-linux", "headless_shell"),
      join("chrome-headless-shell-linux64", "chrome-headless-shell"),
      join("chrome-linux", "chrome-headless-shell"),
    ]) {
      const p = join(cache, d, rel);
      if (existsSync(p)) return p;
    }
  }
  return null;
}

function run(cmd, args) {
  return new Promise((resolvePromise, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    let out = "";
    p.stdout.on("data", (d) => (out += d.toString()));
    p.stderr.on("data", (d) => (err += d.toString()));
    p.on("error", (e) => reject(new Error(cmd + " failed to start: " + e.message)));
    p.on("close", (code) => {
      if (code === 0) resolvePromise({ out, err });
      else reject(new Error(cmd + " exited " + code + ": " + err.slice(-1500)));
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) return usage();
  if (!args.title || !args.title.trim()) throw new Error("--title is required");
  if (!Number.isFinite(args.duration) || args.duration < 4 || args.duration > 8) {
    throw new Error("--duration must be a number from 4 to 8 seconds");
  }
  if (!Number.isInteger(args.fps) || args.fps < 12 || args.fps > 60) {
    throw new Error("--fps must be an integer from 12 to 60");
  }
  const templatePath = TEMPLATES[args.template];
  if (!templatePath || !existsSync(templatePath)) {
    throw new Error("unknown template: " + args.template + " (known: " + Object.keys(TEMPLATES).join(", ") + ")");
  }
  const tipLines = args.template === "plugin-tip" ? parseTip(args.tip) : [];

  const headlessShell = findHeadlessShell();
  if (!headlessShell) {
    throw new Error(
      "Chromium headless shell not found. Run: npx playwright install chromium-headless-shell\n" +
        "or set MAKECLIP_CHROMIUM to the headless_shell binary path.",
    );
  }
  const ffmpeg = findExecutable("FFMPEG_BIN", ["/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg", "/opt/freebuff/ffmpeg/b6.1.1/ffmpeg"]);
  if (!ffmpeg) throw new Error("ffmpeg not found. Put ffmpeg on PATH or set FFMPEG_BIN.");
  const ffprobe = findExecutable("FFPROBE_BIN", ["/usr/local/bin/ffprobe", "/usr/bin/ffprobe", "/opt/freebuff/ffmpeg/b6.1.1/ffprobe"]);

  let audioInfo = null;
  let audioPath = "";
  if (args.audio) {
    audioPath = resolve(args.audio);
    if (!existsSync(audioPath)) throw new Error("audio file not found: " + audioPath);
    if (!ffprobe) throw new Error("ffprobe is required to check audio length. Put ffprobe on PATH or set FFPROBE_BIN.");
    const { out } = await run(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", audioPath]);
    const audioDur = Number(out.trim());
    if (!Number.isFinite(audioDur) || audioDur <= 0) throw new Error("could not read the audio length: " + audioPath);
    let note;
    if (audioDur < args.duration - 0.001) note = "audio is shorter than the clip, padded with silence";
    else if (audioDur > args.duration + 0.001) note = "audio is longer than the clip, trimmed to the clip length";
    else note = "audio length matches the clip";
    audioInfo = { path: audioPath, source_duration_sec: Number(audioDur.toFixed(3)), clip_duration_sec: args.duration, note };
    console.log(
      "audio: source " + audioDur.toFixed(3) + " s, clip " + args.duration.toFixed(3) + " s, " + note,
    );
  }

  const fps = args.fps;
  const frames = Math.round(args.duration * fps);
  const slug = slugify(args.title);
  const base = slug + "-" + args.template;
  mkdirSync(args.out, { recursive: true });
  const mp4Path = join(args.out, base + ".mp4");
  const posterPath = join(args.out, base + ".png");

  const libDir = join(HERE, ".browser-libs");
  const launchEnv = { ...process.env };
  if (existsSync(libDir)) {
    launchEnv.LD_LIBRARY_PATH = libDir + (process.env.LD_LIBRARY_PATH ? ":" + process.env.LD_LIBRARY_PATH : "");
  }

  const frameDir = mkdtempSync(join(tmpdir(), "makeclip-frames-"));
  let browser;
  const t0 = Date.now();
  try {
    browser = await chromium.launch({
      executablePath: headlessShell,
      headless: true,
      env: launchEnv,
      args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--force-color-profile=srgb"],
    });
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on("pageerror", (e) => console.error("page error: " + e.message));
    await page.goto(pathToFileURL(templatePath).href, { waitUntil: "load" });
    await page.evaluate(async () => {
      const specs = [
        "252px 'Archivo Black'",
        "200px 'Archivo Black'",
        "700 88px 'Space Grotesk'",
        "700 76px 'Space Grotesk'",
        "500 40px 'Space Grotesk'",
        "700 28px 'Space Mono'",
        "400 26px 'Space Mono'",
      ];
      await Promise.all(specs.map((s) => document.fonts.load(s).catch(() => [])));
      await document.fonts.ready;
    });
    const ready = await page.evaluate(() => {
      const tpl = window.smokePromo || window.pluginTip;
      return !!(tpl && typeof tpl.render === "function");
    });
    if (!ready) throw new Error("template did not expose a render function");

    for (let i = 0; i < frames; i++) {
      const t = i / fps;
      await page.evaluate(
        ([time, opts]) => (window.smokePromo || window.pluginTip).render(time, opts),
        [t, { title: args.title.trim(), duration: args.duration, fps, tip_lines: tipLines }],
      );
      const file = join(frameDir, String(i + 1).padStart(6, "0") + ".png");
      await page.screenshot({ path: file, type: "png", clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });
      if (i === 0) copyFileSync(file, posterPath);
      if (i % 30 === 0 || i === frames - 1) {
        console.error("frame " + (i + 1) + "/" + frames);
      }
    }
    await context.close();
    await browser.close();
    browser = undefined;

    const ffArgs = [
      "-y",
      "-hide_banner",
      "-loglevel", "error",
      "-framerate", String(fps),
      "-start_number", "1",
      "-i", join(frameDir, "%06d.png"),
    ];
    if (audioPath) ffArgs.push("-i", audioPath);
    ffArgs.push("-map", "0:v:0");
    if (audioPath) {
      // apad pads short audio with silence, -t cuts the clip to the exact length.
      ffArgs.push(
        "-map", "1:a:0",
        "-af", "apad",
        "-c:a", "aac",
        "-ar", "48000",
        "-ac", "2",
        "-b:a", "160k",
      );
    }
    ffArgs.push(
      "-c:v", "libx264",
      "-preset", "medium",
      "-crf", "20",
      "-pix_fmt", "yuv420p",
      "-profile:v", "high",
      "-r", String(fps),
      "-t", String(args.duration),
      "-movflags", "+faststart",
      mp4Path,
    );
    await run(ffmpeg, ffArgs);

    const probe = {
      width: WIDTH,
      height: HEIGHT,
      fps,
      nb_frames: frames,
      duration: args.duration,
      audio: null,
    };
    if (ffprobe) {
      const { out } = await run(ffprobe, [
        "-v", "error",
        "-show_entries",
        "stream=codec_type,codec_name,width,height,pix_fmt,nb_frames,r_frame_rate,duration,sample_rate,channels",
        "-show_entries", "format=duration,size",
        "-of", "json",
        mp4Path,
      ]);
      const data = JSON.parse(out);
      const streams = data.streams || [];
      const st = streams.find((s) => s.codec_type === "video") || {};
      const au = streams.find((s) => s.codec_type === "audio");
      const fm = data.format || {};
      probe.width = Number(st.width);
      probe.height = Number(st.height);
      probe.codec = st.codec_name;
      probe.pix_fmt = st.pix_fmt;
      probe.fps = st.r_frame_rate;
      probe.nb_frames = Number(st.nb_frames);
      probe.duration = Number(Number(fm.duration).toFixed(3));
      probe.probe_size = Number(fm.size);
      probe.audio = au
        ? {
            codec: au.codec_name,
            sample_rate: Number(au.sample_rate),
            channels: Number(au.channels),
            duration_sec: Number(Number(au.duration).toFixed(3)),
          }
        : null;
    }

    const summary = {
      status: "ok",
      template: args.template,
      title: args.title.trim(),
      tip_lines: tipLines.length ? tipLines : undefined,
      audio: audioInfo,
      mp4: mp4Path,
      mp4_bytes: statSync(mp4Path).size,
      poster: posterPath,
      poster_bytes: statSync(posterPath).size,
      requested: { duration_sec: args.duration, fps, frames },
      probe,
      render_seconds: Number(((Date.now() - t0) / 1000).toFixed(1)),
    };
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    if (browser) await browser.close().catch(() => {});
    rmSync(frameDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("makeclip error: " + (err && err.message ? err.message : String(err)));
  process.exit(1);
});
