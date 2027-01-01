# makeclip

Smoke Mix Lab promo clip maker. It draws a dark vertical 1080x1920 animation in HTML Canvas, captures each frame with headless Chromium (Playwright) and encodes a looping MP4 with ffmpeg. Optional audio is muxed as AAC 48 kHz stereo. It also writes a PNG poster of frame 1.

Owner: Smoke (Smoke Mix Lab, smokemixlab.org).
Repo: https://github.com/smxkeplugg-oss/makeclip

## What is in this folder

```
makeclip/
  makeclip.mjs                 the CLI (one command)
  check-playback.mjs           browser video element playback check
  package.json                 one dependency: playwright 1.49.1
  renderer/smoke-promo.html    template: title + Smoke + boombox + waveform
  renderer/plugin-tip.html     template: title + two-line tip + low boombox + waveform
  assets/fonts/                Archivo Black, Space Grotesk Bold, Space Mono (ASCII subset WOFF2, SIL OFL)
  assets/fonts/OFL.txt         font licence text
  .browser-libs/               shared libraries for Chromium/Chrome, unpacked without root (Ubuntu 24.04, VM only, not in git)
  out/                         rendered MP4 and PNG poster (not in git)
```

## Source check (step 1)

Source: https://github.com/nexu-io/html-video (Apache-2.0), cloned from that URL only.

How it renders: `packages/adapter-hyperframes/src/render.ts` launches Playwright Chromium headless with `recordVideo`, loads the frame HTML over `file://`, waits the clip duration in real time, takes Playwright's `.webm` and converts it to MP4 with ffmpeg (`libx264`, `yuv420p`, `crf 20`). Upstream `hyperframes` is not needed at runtime.

Install command it documents and that was run: `pnpm install`, then `pnpm -r build` (needs Node 20+, pnpm 9+, ffmpeg and Playwright Chromium). It does need a headless browser and ffmpeg.

Result on this VM: pnpm 9.15.0 via corepack; install exit 0 in 14.7 s; `pnpm -r build` exit 0; `doctor` reported the adapters and 23 templates. The repo's `node_modules` was 1.1 GB, which is not a small footprint. Its own example (`frame-vignelli`, 1080x1920) did not render. The repo resolved Playwright 1.66.1, which asked for browsers not present. After pointing it at the available Chromium headless shell, the render failed with the real error:

```
HtmlVideoError: Playwright produced no webm in /tmp/hv-render-rtzrm1
```

So the repo was not used. It was removed: `rm -rf _src_html-video`, plus the pnpm store (293 MB) and unused browser downloads. The fallback below is the working tool.

## How the fallback works (step 2)

1. A template HTML exposes `render(t, {title, duration, fps, tip_lines})`. It paints the whole 1080x1920 frame on a Canvas 2D.
2. `makeclip.mjs` launches Chromium headless shell, loads the template with local fonts, calls `render(t)` for every frame and saves a PNG per frame (`i / fps`).
3. ffmpeg encodes the PNG sequence: `libx264`, `yuv420p`, `high` profile, `crf 20`, `30 fps`, `+faststart`. With `--audio` it adds an AAC stream: `-c:a aac -ar 48000 -ac 2 -b:a 160k`.
4. Frame 1 is copied to `out/<name>.png` as the poster. Temporary frames are deleted at the end.

The loop is seamless by design: every time term uses whole cycles of the loop phase (speaker spin 2 turns per loop, waveform 1 to 4 cycles per loop, glow 1 cycle per loop), so the last frame leads back into frame 1.

## Templates

`smoke-promo`: dark background, "Smoke." wordmark with orange block, big track title, boombox with rotating speaker cones, centred orange waveform at the bottom, footer `smokemixlab.org`.

`plugin-tip`: same look, smaller main title, a short two-line tip with an orange bar on the left, boombox pushed low in the frame, smaller waveform at the bottom. Tip lines come from `--tip "Line one | Line two"` or a newline. Default tip: `High pass the reverb. | Keep the low end mono.`

The fonts in `assets/fonts` are WOFF2 ASCII subsets (U+0020 to U+007E) of the Google Fonts originals under SIL OFL, rebuilt with fontTools to keep the repo small. ASCII titles render the same. For non-ASCII titles, install the full Google Fonts files and update the `@font-face` lines in the templates.

## Install

Needs Node 20+, npm, ffmpeg and ffprobe on PATH.

```bash
cd makeclip
npm install
npx playwright install chromium-headless-shell
```

This installs Playwright 1.49.1 and downloads the Chromium headless shell (309 MB on this VM) into `~/.cache/ms-playwright`.

This VM has no root and lacks the shared libraries Chromium needs (libnss3, libglib, libgbm and others). `.browser-libs` holds those Ubuntu 24.04 libraries, unpacked without root, and is not in git. `makeclip.mjs` adds that folder to `LD_LIBRARY_PATH` for the browser process when it exists. On a desktop Linux with Chromium libraries installed, or on macOS, ignore or delete `.browser-libs`. On another bare Ubuntu 24.04 machine, use `sudo npx playwright install-deps chromium` or rebuild `.browser-libs` the same way.

Optional overrides: `MAKECLIP_CHROMIUM` (path to the headless shell binary), `MAKECLIP_BROWSER` (browser for `check-playback.mjs`), `FFMPEG_BIN`, `FFPROBE_BIN`, `PLAYWRIGHT_BROWSERS_PATH`.

## Run

```bash
cd makeclip
node makeclip.mjs --title "Midnight Tape" --duration 6 --template smoke-promo --audio assets/test-tone.wav
node makeclip.mjs --title "Mix Tip 01" --duration 5 --template plugin-tip --tip "High pass the reverb. | Keep the low end mono."
```

Flags:

| Flag | Meaning |
| --- | --- |
| `--title <text>` | Main title on the clip. Required. |
| `--duration <sec>` | Clip length, 4 to 8 seconds. Required. |
| `--template <name>` | `smoke-promo` (default) or `plugin-tip`. |
| `--tip <text>` | 1 or 2 lines for `plugin-tip`, split with `|` or a newline. |
| `--audio <file>` | Audio file (WAV or other ffmpeg input) muxed as AAC 48 kHz stereo. |
| `--fps <n>` | Frames per second, integer 12 to 60. Default 30. |
| `--out <dir>` | Output folder. Default `out`. |

Outputs: `out/<title-slug>-<template>.mp4` and `out/<title-slug>-<template>.png` (frame 1 poster).

### Audio behaviour

`--audio` probes the audio length with ffprobe and prints one clear line:

- shorter than the clip: `audio: source 2.500 s, clip 6.000 s, audio is shorter than the clip, padded with silence`
- longer than the clip: `audio: source 8.000 s, clip 4.000 s, audio is longer than the clip, trimmed to the clip length`
- equal: `audio length matches the clip`

ffmpeg gets `-af apad` for silence padding and `-t <duration>` so the video length stays the same.

## Test audio

Made locally with ffmpeg, stereo 48 kHz PCM WAV:

```bash
ffmpeg -y -f lavfi -i "sine=frequency=220:sample_rate=48000:duration=2.5" -f lavfi -i "sine=frequency=330:sample_rate=48000:duration=2.5" -filter_complex "[0:a][1:a]amerge=inputs=2,volume=0.25[a]" -map "[a]" -ac 2 -ar 48000 -c:a pcm_s16le assets/test-tone.wav
ffmpeg -y -f lavfi -i "sine=frequency=220:sample_rate=48000:duration=8" -f lavfi -i "sine=frequency=330:sample_rate=48000:duration=8" -filter_complex "[0:a][1:a]amerge=inputs=2,volume=0.25[a]" -map "[a]" -ac 2 -ar 48000 -c:a pcm_s16le assets/test-tone-long.wav
```

`assets/test-tone.wav` is 2.500 s, `assets/test-tone-long.wav` is 8.000 s. Both are local test files, not in git.

## Real output (this run)

### 1. smoke-promo with short audio (2.500 s into a 6 s clip)

Command:

```bash
node makeclip.mjs --title "Midnight Tape" --duration 6 --template smoke-promo --audio assets/test-tone.wav
```

stdout:

```
audio: source 2.500 s, clip 6.000 s, audio is shorter than the clip, padded with silence
frame 1/180
...
frame 180/180
```

```json
{
  "status": "ok",
  "template": "smoke-promo",
  "title": "Midnight Tape",
  "audio": {
    "path": ".../makeclip/assets/test-tone.wav",
    "source_duration_sec": 2.5,
    "clip_duration_sec": 6,
    "note": "audio is shorter than the clip, padded with silence"
  },
  "mp4": ".../makeclip/out/midnight-tape-smoke-promo.mp4",
  "mp4_bytes": 424802,
  "poster": ".../makeclip/out/midnight-tape-smoke-promo.png",
  "poster_bytes": 415933,
  "requested": { "duration_sec": 6, "fps": 30, "frames": 180 },
  "probe": {
    "width": 1080,
    "height": 1920,
    "fps": "30/1",
    "nb_frames": 180,
    "duration": 6,
    "audio": { "codec": "aac", "sample_rate": 48000, "channels": 2, "duration_sec": 6 },
    "codec": "h264",
    "pix_fmt": "yuv420p",
    "probe_size": 424802
  },
  "render_seconds": 42.9
}
```

ffprobe on the MP4, both streams:

```
index=0
codec_name=h264
profile=High
codec_type=video
width=1080
height=1920
pix_fmt=yuv420p
r_frame_rate=30/1
duration=6.000000
bit_rate=486982
nb_frames=180
index=1
codec_name=aac
profile=LC
codec_type=audio
sample_rate=48000
channels=2
r_frame_rate=0/0
duration=6.000000
bit_rate=68479
nb_frames=283
duration=6.000000
size=424802
```

### 2. plugin-tip

Command:

```bash
node makeclip.mjs --title "Mix Tip 01" --duration 5 --template plugin-tip --tip "High pass the reverb. | Keep the low end mono."
```

```json
{
  "status": "ok",
  "template": "plugin-tip",
  "title": "Mix Tip 01",
  "tip_lines": ["High pass the reverb.", "Keep the low end mono."],
  "audio": null,
  "mp4": ".../makeclip/out/mix-tip-01-plugin-tip.mp4",
  "mp4_bytes": 263672,
  "poster": ".../makeclip/out/mix-tip-01-plugin-tip.png",
  "poster_bytes": 308094,
  "requested": { "duration_sec": 5, "fps": 30, "frames": 150 },
  "probe": {
    "width": 1080,
    "height": 1920,
    "fps": "30/1",
    "nb_frames": 150,
    "duration": 5,
    "audio": null,
    "codec": "h264",
    "pix_fmt": "yuv420p",
    "probe_size": 263672
  },
  "render_seconds": 28.7
}
```

ffprobe:

```
index=0
codec_name=h264
profile=High
codec_type=video
width=1080
height=1920
pix_fmt=yuv420p
r_frame_rate=30/1
duration=5.000000
nb_frames=150
duration=5.000000
size=263672
```

### 3. long audio test (8.000 s into a 4 s clip, output deleted after the test)

```bash
node makeclip.mjs --title "Long Audio Test" --duration 4 --template smoke-promo --audio assets/test-tone-long.wav --out /tmp/makeclip-longtest
```

```
audio: source 8.000 s, clip 4.000 s, audio is longer than the clip, trimmed to the clip length
EXIT=0
"mp4_bytes": 375364, "duration_sec": 4
audio stream: codec_name=aac codec_type=audio sample_rate=48000 channels=2 duration=4.000000
video stream: codec_name=h264 codec_type=video duration=4.000000
format duration=4.000000
```

## Playback check (browser only, not a phone or TikTok check)

Playwright's Chromium headless shell reports no H.264 support (`canPlayType` returns an empty string), so the playback check uses Google Chrome for Testing 159.0.8154.112 with Playwright. It was downloaded to `/tmp/cft` for the check and removed after.

```bash
MAKECLIP_BROWSER=/tmp/cft/chrome-linux64/chrome node check-playback.mjs out/midnight-tape-smoke-promo.mp4
```

Output:

```json
{
  "check": "browser video element playback, desktop Chrome/Chromium only",
  "note": "not a phone or TikTok check",
  "browser_path": "/tmp/cft/chrome-linux64/chrome",
  "browser_version": "159.0.8154.112",
  "mp4": ".../makeclip/out/midnight-tape-smoke-promo.mp4",
  "start": {
    "currentTime": 0,
    "duration": 6,
    "videoWidth": 1080,
    "videoHeight": 1920,
    "readyState": 4,
    "canPlayTypeH264": "probably"
  },
  "after_2s": {
    "currentTime": 1.977,
    "paused": false,
    "ended": false,
    "readyState": 4,
    "errorCode": null,
    "errorMessage": null
  },
  "currentTime_moved_sec": 1.977,
  "page_errors": [],
  "passed": true
}
```

The video element played in a desktop Chrome browser, `currentTime` moved from 0 to 1.977 in 2 seconds, and there was no media error. The video was muted for the check. This says nothing about phones, Safari, or TikTok upload and playback.

## Status

### BUILT

- `makeclip/` CLI with `--audio`, `--tip`, two templates (`smoke-promo`, `plugin-tip`), `check-playback.mjs`, WOFF2 ASCII subset fonts with OFL licence text.
- MP4 1: `makeclip/out/midnight-tape-smoke-promo.mp4`, 424,802 bytes (0.41 MiB), 6.000 s, 180 frames, H.264 + AAC 48 kHz stereo.
- MP4 2: `makeclip/out/mix-tip-01-plugin-tip.mp4`, 263,672 bytes (0.25 MiB), 5.000 s, 150 frames, H.264.
- Posters: `midnight-tape-smoke-promo.png` (415,933 bytes), `mix-tip-01-plugin-tip.png` (308,094 bytes).
- GitHub repo https://github.com/smxkeplugg-oss/makeclip with code, renderer HTML, WOFF2 subset fonts, README, SHARED_STATE. Not pushed: `node_modules`, `.browser-libs`, `out/`, test WAVs, browser caches.

### TESTED

- Render with short audio: exit 0, audio line printed, output 6.000 s, both streams present.
- Render with long audio: exit 0, audio line printed, output stays 4.000 s, AAC duration 4.000 s.
- Render `plugin-tip`: exit 0, 5.000 s, 150 frames.
- Duration guard: `node makeclip.mjs --title "X" --duration 3` prints `makeclip error: --duration must be a number from 4 to 8 seconds`, exit 1.
- Playback check: exit 0, `passed: true`, `currentTime_moved_sec: 1.977`, no error.

### VERIFIED

- ffprobe on both final MP4s: resolution 1080x1920, 30 fps, H.264 High yuv420p, frame counts 180 and 150, durations 6.000 s and 5.000 s.
- Full decode count on MP4 1: `nb_read_frames=180`.
- Audio stream on MP4 1: AAC LC, 48000 Hz, 2 channels, 6.000 s.
- Posters were opened and viewed: both look clean, high contrast, no clipping.
- Loop seam SSIM on the earlier smoke-promo render: frame 0 vs last frame 0.993525, frame 0 vs mid clip 0.971925.
- Repo blob hashes checked against local files after push (see final report).

Not checked: phone playback, TikTok or Instagram upload, sound output through speakers, Safari or Firefox playback, non-ASCII titles with the subset fonts.
