# Labrynth wallpaper

The standalone viewer lives at [labrynth.info/wallpaper/](https://labrynth.info/wallpaper/).
The canonical link selects the original. A link ending in `?size=3840` selects that exact
width. Copy link uses the current choice. All eight downloads preserve the complete 3:2 frame.

## Files

- `wallpaper/` goes to Pages with the rest of the site on `main`. The guide and its export process are independent.
- `wallpaper/files.js` records the dimensions, measured bytes, SHA-256, tile geometry, focal points and release URL.
- `preview/` holds responsive overviews and the two social cards. Only the social cards use a different aspect ratio.
- `detail/` holds crops from the actual downloads, with a light WebP rendering for larger crops.
- `tiles/` holds JPEG blocks for zoom. The two smallest images fit in a single request from `preview/`.
- The [wallpaper-01 release](https://github.com/kaiharimoto/labrynth.info/releases/tag/wallpaper-01) holds eight JPEG files and `SHA256SUMS.txt`. Its largest JPEG is a byte copy of the original. Keep the filenames and URL stable.

## Rebuild this edition

Use Node 22, sharp 0.35.5 and the mozjpeg 4.1.4 jpegtran executable with `-revert` and ICC support.
Set the `JPEGTRAN` environment variable if it is outside the executable search path.
Use an empty delivery directory outside this checkout. The original can be recovered from the release.

```sh
node _wallpaper/build.cjs /path/to/original.jpg /path/to/delivery
node _wallpaper/verify.cjs /path/to/original.jpg /path/to/delivery
```

The builder checks the input hash and produces every smaller size directly from that file.
Verification decodes all 676 tiles and 24 JPEG insets, compares each row to its matching
download and checks the master hash. Keep the ICC profile when splitting JPEGs.

Serve the repository root over HTTP to test the viewer. Check the original download with
JavaScript disabled, the slider and Copy link at a smaller width, and pan and zoom after rotation.
For a new photograph, use a new release tag. Revisit the source hash, aspect ratio, tile alignment,
focal points, static HTML fallback, social metadata and preview filenames together.
