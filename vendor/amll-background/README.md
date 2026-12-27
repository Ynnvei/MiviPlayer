# AMLL background integration

The two renderers come from AMLL revision recorded in UPSTREAM.json and remain
under AGPL-3.0-only. Mesh geometry, artwork material/color processing, Pixi
sprites, filters and their movement formulas are retained from the reviewed
six-cover sample. No LyricsBlossom code is included.

MiviPlayer owns scheduling through entry.ts: a monotonic local clock at 0.70,
60/120 limits, hidden pause and immediate reduced-motion frames. The bridge
calls native draw functions instead of running additional upstream timers.
Source changes extend cover fades to 2.4 seconds, reject stale/disposed Pixi
loads, clean failed constructors and release Pixi children/textures. The
official @pixi/unsafe-eval module supplies static uniform synchronization for
strict CSP; the application does not enable unsafe-eval.

Build with npm ci followed by npm run build. The prebuild command generates
src/vendor/amll-background.js from this source and the locked dependencies.
Original file hashes and the upstream revision are recorded in UPSTREAM.json.
