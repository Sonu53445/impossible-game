# IMPOSSIBLE — Visual & Audio Customization Guide

## Chapters (50 Levels across 5 Acts)
All 50 chapters are defined in [js/levels.js](js/levels.js) across five 10-chapter acts (`Act I: Foundations` through `Act V: Paradox`). Chapters I–V are the original core puzzles, followed by 45 progressive chambers covering multi-switch bridges, dual-angle perspective alignments, gravity inversion vaults, combined illusions, and 3-act paradox citadels.

## Running Locally
Serve the project folder over HTTP (for example on `http://localhost:4173`) and open it in any modern desktop or mobile browser.

## Editing Colors & Level Moods
- All per-chapter palettes live in `PALETTES` at the top of [js/levels.js](js/levels.js):
  - `skyTop`, `skyMid`, `skyHorizon`, `horizonGlow`: 3-stop dusk sky gradient and lower horizon glow.
  - `top`, `left`, `right`, `bottom`, `stair`: architectural block and stair face shading.
  - `door`, `lightSpill`, `accent`, `cyan`, `mirage`, `firefly`, `starColor`: doors/arches light spill, crystals, fireflies, and stars.
  - Level IV (*The Wrong Door*) uses `PALETTES.ochre` (violet dusk with warm peach horizon and amber doors).
- UI glass surfaces, fonts, and accent variables live in `:root` at the top of [styles.css](styles.css).

## Editing Visual Effects & Animations
- World rendering, sky/clouds/stars/fireflies, ambient occlusion, stone grain, light spill, trails, and character animation live in [js/engine.js](js/engine.js) (`ImpossibleEngine`).
- HUD transitions, letter-by-letter level intro card, floating interact prompt, iris transition, and 3D keycap feedback live in [index.html](index.html), [styles.css](styles.css), and [js/main.js](js/main.js).

## Typography & Limited-Time Save (24h)
- **Typography (`Press Start 2P`)**: Loaded in [index.html](index.html) and configured via `--font-display` / `--font-sans` in [styles.css](styles.css).
- **24-Hour Limited-Time Save & Checkpoints**: Use the HUD **Save** button or **Pause → Save Progress (24h)** to bookmark both unlocked chapters and your exact mid-level puzzle state (player position, world rotation, gravity, switches, bridges, and camera zoom). Saved progress and checkpoints automatically expire and reset cleanly after **24 hours** (`SAVE_TTL_MS` in [js/main.js](js/main.js)), with live countdown badges on the Main Menu, Pause screen, and Settings.

## Quality Toggle, Zoom & Accessibility
- **Camera Zoom (`65%`–`200%`)**: Use the top-right HUD zoom pill (`-`, percentage reset, `+`), keyboard shortcuts (`-`, `+` / `=`, `0` reset), mouse wheel / trackpad scroll, or two-finger pinch on touchscreens (tablet & phone). Zoom resets cleanly between levels and smoothly follows the player when zoomed in.
- **Visual Quality (`High` / `Low`)**: Available in **Settings → Visual Quality** (persisted in `localStorage` under `impossible_game_save_v1`). Setting `Low` disables particles, fireflies, fog clouds, light shafts, movement trails, and procedural stone grain while keeping 60fps geometry sharp.
- **Reduced Motion**: Automatically honors `prefers-reduced-motion: reduce` (disables cursor/rotation parallax, floating bobbing, twinkling, particles, and intro/iris motion).
- **Tab Visibility**: `requestAnimationFrame` pauses updates automatically when `document.hidden` is true, and `devicePixelRatio` is capped at `2`.
