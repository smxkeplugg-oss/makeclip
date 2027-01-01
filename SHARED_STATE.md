# SHARED_STATE

Owner: Smoke (Smoke Mix Lab, smokemixlab.org)
Goal: one working tool that turns an HTML/CSS animation into a real vertical MP4 promo clip.
Repo: https://github.com/smxkeplugg-oss/makeclip
Last update: 2027-01-01

## State

- Tool `makeclip/` is built, tested and verified. Fallback renderer is used (source repo did not render its own example).
- Templates:
  - `smoke-promo`: dark background, "Smoke." wordmark, big track title, boombox with rotating speaker cones, centred waveform at the bottom, footer `smokemixlab.org`.
  - `plugin-tip`: same look, smaller main title, two-line tip with an orange bar, boombox pushed low, smaller waveform at the bottom. Tip comes from `--tip "Line one | Line two"` or a newline. Default tip: `High pass the reverb. | Keep the low end mono.`
- Outputs (1080x1920, h264 High, yuv420p, 30 fps):
  - `out/midnight-tape-smoke-promo.mp4`: 424,802 bytes, 6.000 s, 180 frames, AAC LC 48000 Hz stereo 6.000 s. Command: `node makeclip.mjs --title "Midnight Tape" --duration 6 --template smoke-promo --audio assets/test-tone.wav`.
  - `out/mix-tip-01-plugin-tip.mp4`: 263,672 bytes, 5.000 s, 150 frames, no audio. Command: `node makeclip.mjs --title "Mix Tip 01" --duration 5 --template plugin-tip --tip "High pass the reverb. | Keep the low end mono."`.
  - Posters: `out/midnight-tape-smoke-promo.png` (415,933 bytes), `out/mix-tip-01-plugin-tip.png` (308,094 bytes).
- Audio: `--audio <file>` probes the file length, prints one clear line when the audio is shorter (padded with silence) or longer (trimmed) than the clip, and muxes AAC 48 kHz stereo. Video length stays the same in both cases. Tested with `assets/test-tone.wav` (2.500 s into 6 s) and `assets/test-tone-long.wav` (8.000 s into 4 s, output deleted after test).
- Playback check: `check-playback.mjs` opens the MP4 in a desktop Chrome 159 video element through Playwright, plays 2 s, saw currentTime move 0 to 1.977 with no media error, passed true. Browser check only, not a phone or TikTok check. Playwright's bundled headless shell has no H.264 codec, so Chrome for Testing was used via `MAKECLIP_BROWSER` (downloaded to /tmp, removed after).
- Fonts in repo are WOFF2 ASCII subsets (U+0020 to U+007E) of Archivo Black, Space Grotesk Bold and Space Mono, with `assets/fonts/OFL.txt`.

## Source repo result

- Cloned only https://github.com/nexu-io/html-video (Apache-2.0).
- Renders with Playwright Chromium `recordVideo` then ffmpeg libx264. Needs headless Chromium and ffmpeg. Install: `pnpm install` then `pnpm -r build`.
- Install and build passed (pnpm 9.15.0, node_modules 1.1 GB). Its own example render failed. Repo resolved Playwright 1.66.1 needing browsers not present; with the available Chromium headless shell it failed with `HtmlVideoError: Playwright produced no webm in /tmp/hv-render-rtzrm1`.
- Decision: 1.1 GB node_modules is not a small footprint and the example did not render, so the fallback is used.
- Cleanup done: `_src_html-video` removed (node_modules included), pnpm store (293 MB) removed, extra browser downloads removed.

## Repo contents

Pushed to https://github.com/smxkeplugg-oss/makeclip: README.md, SHARED_STATE.md, .gitignore, makeclip.mjs, check-playback.mjs, package.json, package-lock.json, renderer/smoke-promo.html, renderer/plugin-tip.html, assets/fonts/*.woff2 (4 subset fonts), assets/fonts/OFL.txt.

Not pushed: node_modules, .browser-libs, out MP4s and posters, test WAVs, browser caches.

## Footprint on this VM

- `makeclip/` total: 68 MB (includes `.browser-libs` 53 MB for Chromium/Chrome and node_modules 12 MB). `out/` is under 1.5 MB.
- `~/.cache/ms-playwright`: 309 MB (Chromium headless shell only).
- Free space before this round: 16 GB (614 MB used, 4%). After this round: 15 GB free (671 MB used, 5%) on `/dev/vdc`.

## Untested

- Phone playback, TikTok or Instagram upload and playback, Safari and Firefox.
- Sound output through speakers: the audio stream was checked with ffprobe, and the playback check was muted.
- Audio quality for real music: only sine tones were used.
- Non-ASCII titles: repo fonts are ASCII subsets, so other glyphs fall back or miss.
- Titles longer than the layout allows: smoke-promo tries sizes 88 down to 50 and up to 3 lines, plugin-tip shrinks from 58 to 44; no truncation test with very long text.
- Durations other than the rendered 6 s and 5 s, and fps other than 30.
- Fresh install on another machine: `npm install` and `npx playwright install chromium-headless-shell` were not re-run from scratch here.
