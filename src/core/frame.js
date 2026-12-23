import sharp from 'sharp';

// Every frame gets a small grayscale copy. Comparing two small copies takes
// about a millisecond, so we can check every frame without calling the model.
// 640x360 is the smallest size where a changed line of text on a full-HD screen
// is still clearly visible (320x180 missed it in testing).
export const GRID_W = 640;
export const GRID_H = 360;
const PIXEL_DIFF = 14; // ignore small JPEG noise
// Measured: a blinking caret changes 7-32 cells, one short word 36, a row label 121
const MIN_CELLS = 34;

// `ignore` is our own status window {x, y, w, h}, as fractions of the screen. It
// changes all the time while we work, and that must not look like a screen change.
export async function makeFrame(jpeg, ts = performance.now(), ignore = null) {
  const gray = await sharp(jpeg)
    .greyscale()
    .resize(GRID_W, GRID_H, { fit: 'fill', kernel: 'linear' })
    .raw()
    .toBuffer();
  if (ignore) {
    const x0 = Math.max(0, Math.floor(ignore.x * GRID_W));
    const x1 = Math.min(GRID_W, Math.ceil((ignore.x + ignore.w) * GRID_W));
    const y1 = Math.min(GRID_H, Math.ceil((ignore.y + ignore.h) * GRID_H));
    for (let y = Math.max(0, Math.floor(ignore.y * GRID_H)); y < y1; y++) {
      if (x1 > x0) gray.fill(0, y * GRID_W + x0, y * GRID_W + x1);
    }
  }
  return { jpeg, gray, ts };
}

// Count changed cells inside a rectangle (grid units).
export function countChanged(a, b, x0 = 0, y0 = 0, x1 = GRID_W - 1, y1 = GRID_H - 1) {
  let changed = 0;
  for (let y = Math.max(0, y0); y <= Math.min(GRID_H - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(GRID_W - 1, x1); x++) {
      const i = y * GRID_W + x;
      if (Math.abs(a.gray[i] - b.gray[i]) > PIXEL_DIFF) changed++;
    }
  }
  return changed;
}

// Did anything meaningful change? (a blinking text caret is not)
export function frameChanged(a, b, minCells = MIN_CELLS) {
  if (!a) return true;
  return countChanged(a, b) >= minCells;
}

// Is the click target still what the model saw?
// x and y are 0-1000 (Gemini's coordinate system).
// Two checks:
//  1. small box around the target: the button itself moved or changed
//  2. the full-width strip at that height: rows of a list shifted. The buttons
//     can look identical, but the label (often far to the left) is different.
// A false alarm costs one extra model call. A miss costs a wrong click, so the
// check is strict on purpose.
export function targetIsStale(seen, now, x, y) {
  if (!seen || !now || seen === now) return false;
  const cx = Math.round((x / 1000) * (GRID_W - 1));
  const cy = Math.round((y / 1000) * (GRID_H - 1));
  const near = countChanged(seen, now, cx - 24, cy - 10, cx + 24, cy + 10);
  if (near >= MIN_CELLS) return true;
  const row = countChanged(seen, now, 0, cy - 6, GRID_W - 1, cy + 6);
  return row >= MIN_CELLS;
}
