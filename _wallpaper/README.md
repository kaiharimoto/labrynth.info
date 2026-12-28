# Labrynth wallpaper

[labrynth.info/wallpaper/](https://labrynth.info/wallpaper/) opens with the original JPEG.
The last notch is the [16-bit lossless PNG](https://labrynth.info/wallpaper/?size=lossless).
Widths such as `?size=3840` and `?size=19008` always refer to JPEGs. Copy link uses the
current choice. All nine files preserve the full 3:2 frame. Neither original is re-encoded.

## Where the files live

- `wallpaper/` goes to Pages on `main`. The guide and its export process are independent.
- `wallpaper/files.js` records the dimensions, byte counts, digests, tile geometry, detail centres, zoom and release URL.
- The [wallpaper-01 release](https://github.com/kaiharimoto/labrynth.info/releases/tag/wallpaper-01) hosts the eight JPEGs, the PNG, the JPEG checksum list and the separate PNG checksum. Keep the release tag, filenames and direct links stable.
- `preview/` holds the responsive overview and social cards. Only the social cards use a different aspect ratio.
- `detail/*.jpg` are unmodified JPEG blocks for checking the source data. Their borders vary because they lie on block boundaries. Never display them directly for comparison.
- `detail/fixed/` holds the 27 visible samples at 11×. The same coordinates in the full photograph drive every size. The exporter accounts for subpixel offsets before filtering to a common 768 × 384 display grid.
- `tiles/` holds the JPEG blocks for zoom. The two smallest JPEGs are in `preview/`.
- `tiles/png/` holds a separate lossless WebP pyramid for the PNG. These are 8-bit sRGB display tiles computed from the 16-bit file. The download is the exact original 16-bit PNG. Avoid using a shared width as a cache key for the two 19,008-pixel sources.

## Rebuild this edition

Use Node 22, sharp 0.35.5 and mozjpeg 4.1.4 jpegtran with `-revert` and ICC support.
Set `JPEGTRAN` if the executable is outside the search path. Use a delivery directory outside
the repository. The source files can be recovered from the release. The PNG argument can be
omitted if the verified PNG is already in the delivery directory.

```sh
node _wallpaper/build.cjs /path/to/original.jpg /path/to/delivery /path/to/original.png
node _wallpaper/verify.cjs /path/to/original.jpg /path/to/delivery
```

For a preview-only change, run `node _wallpaper/comparison.cjs /path/to/delivery/Labrynth-19008x12672.png`
with the original JPEG beside it. The independent tile build uses the same argument with
`_wallpaper/png-tiles.cjs`. Verification checks both master hashes, all eight JPEGs,
676 JPEG tiles, 24 JPEG insets, 510 PNG-derived display tiles and 27 fixed samples.

## Browser checks

Serve the repository root over HTTP. Confirm both downloads work without JavaScript. Check the
original and lossless deep links, the slider, tap targets, zoom and pan after rotation. Move
through all nine stops at each detail and after using 1:1. Switching formats must keep the
current pan and magnification. A new choice should only replace the visible detail when its
pixels have decoded. No full-size download should be requested until a visitor explicitly clicks.

For a new photograph, use a new release tag. Revisit the dimensions, source hashes, colour profile,
tile alignment, focal points, static HTML links, cache versions and social cards together.
