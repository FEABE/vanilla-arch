# Changelog

## 0.1.3 — 2026-12-06

- **Frame rate follows the display.** The animation was capped at 30 fps, which halved the rate on 60 Hz monitors
  and gave an uneven ~29 fps on 120/144 Hz ones. It now draws every display frame, and motion follows elapsed time as
  before (packet speed does not change). It drops to 30 fps on its own when frames run slow (the work of a frame
  takes more than half the display interval, or more than 1 in 5 display frames is missed, for two seconds) and comes
  back after 4 s of cheap frames, waiting twice as long after each return. Phones (coarse pointer, short screen side
  under 600 px) stay at 30 fps. Idle nap, `prefers-reduced-motion`, the off-screen / hidden-tab pause and the time
  step clamp are unchanged.
- **`maxFps` option** fixes a cap. A cap counts whole display frames, so the cadence is even: `30` draws every 2nd
  frame on 60 Hz and every 5th on 144 Hz (28.8 fps) instead of mixing 4- and 5-frame gaps.
- Hovering no longer stalls the packets: every pointer move used to restart the frame timing, so the next frame
  moved nothing.
- The trail behind a packet is measured along its path (nine dots, one per 33 ms of travel), not taken from the
  last nine frames, so it looks the same at 30, 60 or 144 fps (identical to 0.1.2 at 30 fps).
- **Flow highlight.** The edge a packet is travelling on glows faintly in the flow's color, under blocks and labels.
  It is drawn on the moving layer (the cached static layer is not redrawn), once per edge however many packets share
  it. `flowHighlight: false` turns it off.
- **`toPNG(o)` and `download(name, o)`.** `toPNG` draws the diagram once more into a temporary canvas at `o.scale`
  (default `max(2, dpr)`, lowered to fit `LIMITS`) with `o.background` (default the palette's `bg`, `false` for
  transparent) and resolves to a PNG `Blob`; `o.packets: true` adds the packets in flight. `download` saves it as a
  file. `toDataURL()` is unchanged.
- When nothing is moving, frames are no longer redrawn.
- Tests: frame pacing with a fake clock (`test/pacing.test.js`) and `create()` in a small fake browser
  (`test/create.test.js`, `test/helpers/fakedom.js`).

## 0.1.2 — 2026-11-27

- `validate()` no longer warns about tall but narrow drawings (for example nodes at `(0, 0)` and `(70, 70)`):
  it measured them against an 8192 px wide host, where the canvas area limit applies, instead of the narrowest host
  the layout uses (280 px). Drawing is unchanged.

## 0.1.1 — 2026-11-27

- **Canvas size limit.** The canvas used to grow with the coordinates without bound (a node at `x: 10000` asked for
  an enormous canvas, which browsers refuse or leave blank). It is now capped by `VanillaArch.LIMITS`: at most 8192
  CSS px per side and 16,777,216 backing pixels after the device pixel ratio. A too-large canvas first gets a lower
  pixel ratio; a too-wide drawing gets a smaller cell size. Nothing throws. Ordinary diagrams render exactly as in
  0.1.0 (checked pixel for pixel).
- `validate()` reports coordinate spans that are too big for one canvas.
- **`vanilla-arch.min.js`**: a minified build (36 KB / 13.6 KB gzipped), made with the vanilla-kit minifier by
  `scripts/build-min.js`. The test suite runs against it as well (`test/min.test.js`).
- Non-finite drawing extents (for example from broken zone coordinates) no longer produce a NaN-sized canvas.

## 0.1.0 — 2026-11-26

- First release: isometric architecture diagrams on Canvas 2D, scenarios with animated packets, light and dark
  palettes, CSS custom properties, `validate()`, `iconOf()`, `toDataURL()`, `still` mode.
