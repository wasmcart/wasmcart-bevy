#!/usr/bin/env node
// Makes the examples' launcher key art (icon, cover, background, logo) in
// examples/<name>/art, from what each cart itself draws with: star-catcher's
// sprite formulas, hello-ecs's squares and its spawn rule, and for lit-scene
// 4K renders of the scene (scripts/capture-art.mjs shoots those, with the
// title and screenshot pictures of every cart).
//
//   node scripts/make-art.mjs                 # every cart
//   node scripts/make-art.mjs star-catcher    # one
//
// Needs ImageMagick 7 (`magick`) for the lettering and the final sizes, and
// cargo (to find Bevy's default font, the one the carts print with).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Canvas, bounds, clamp, fbm, mix, mixc, rect, rgb, rng, sdCircle, sdPoly, smooth } from './art-canvas.mjs';
import { shipPixel, starPixel } from '../examples/star-catcher/tools/sprites.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, 'target', 'art-tmp');
/** Where capture-art.mjs leaves lit-scene's 4K renders. */
const RENDERS = path.join(ROOT, 'target', 'art-renders');
mkdirSync(TMP, { recursive: true });

const magick = (...args) => execFileSync('magick', args.map(String), { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });

/** Bevy's default font (a Fira Mono subset), from the bevy_text the carts build with. */
function gameFont() {
  const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }));
  const text = meta.packages.find((p) => p.name === 'bevy_text');
  const font = path.join(path.dirname(text.manifest_path), 'src', 'FiraMono-subset.ttf');
  if (!existsSync(font)) throw new Error(`Bevy's default font is not at ${font}`);
  return font;
}

/**
 * Give a transparent picture a dark outline and a soft shadow, so it reads
 * over anything, then trim it (and scale it to `width`).
 */
function outlined(src, out, { outline = 16, outlineColor = '#0a0c20', kernel = 'Disk', width } = {}) {
  magick(
    src, '-bordercolor', 'none', '-border', outline * 4,
    '(', '+clone', '-alpha', 'extract', '-morphology', 'Dilate', `${kernel}:${outline}`, '-background', outlineColor, '-alpha', 'shape', ')',
    '(', '+clone', '-background', 'black', '-shadow', `70x${outline}+0+${Math.round(outline * 0.9)}`, ')',
    '-reverse', '-background', 'none', '-layers', 'merge', '+repage', '-trim', '+repage',
    ...(width ? ['-resize', `${width}x`] : []), '-depth', 8,
    out,
  );
}

/**
 * Lettering as a transparent PNG: `lines` of text in Bevy's font, made
 * heavier by `bold` pixels, each line with its own fill (top and bottom
 * colour) and `scale`, outlined as above.
 */
function lettering(out, font, lines, { size = 400, bold = 8, gap = 0.12, ...rest } = {}) {
  const rows = lines.map((line, i) => {
    const mask = path.join(TMP, `row-${i}-mask.png`), fill = path.join(TMP, `row-${i}-fill.png`), row = path.join(TMP, `row-${i}.png`);
    const b = Math.max(1, Math.round(bold * (line.scale ?? 1)));
    magick('-background', 'black', '-fill', 'white', '-font', font, '-pointsize', Math.round(size * (line.scale ?? 1)), `label:${line.text}`,
      '-bordercolor', 'black', '-border', b * 2, '-morphology', 'Dilate', `Disk:${b}`, mask);
    const [w, h] = magick('identify', '-format', '%w %h', mask).trim().split(' ').map(Number);
    magick('-size', `${w}x${h}`, `gradient:${line.fill[0]}-${line.fill[1]}`, fill);
    magick(fill, mask, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', '-trim', '+repage', row);
    return row;
  });
  const stacked = path.join(TMP, 'rows.png');
  magick(...rows.flatMap((r, i) => (i ? ['(', '-size', `1x${Math.round(size * gap)}`, 'xc:none', ')', r] : [r])), '-background', 'none', '-gravity', 'center', '-append', stacked);
  outlined(stacked, out, rest);
}

/** Scale a picture to its final size with a good filter. */
const finish = (src, out, size) => magick(src, '-filter', 'Lanczos', '-resize', `${size}!`, out);
/** Put the name on a cover, near the top. */
const nameOnCover = (cover, name, y, out) => magick(cover, name, '-gravity', 'north', '-geometry', `+0+${y}`, '-composite', '-quality', 92, out);

// ════════════════════════════════════════════════════════════════════════
// star-catcher: its sprites (tools/sprites.mjs) and colours (src/lib.rs)
// ════════════════════════════════════════════════════════════════════════
const ST = {
  twinkle: [0.6, 0.7, 1.0],
  rock: [0.85, 0.25, 0.2],
  gold: [1.0, 0.8, 0.3],
  flame: [1.0, 0.55, 0.15],
};

/** The game's near-black blue sky, a faint nebula, and its twinkling backdrop stars. */
function stSky(c, u, seed, nebula = 1) {
  const { w, h } = c;
  c.fill((x, y, o) => {
    const v = y / h;
    const n = fbm(x / (170 * u) + seed, y / (170 * u) + 3, 5);
    const m = fbm(x / (80 * u) + 21 + seed, y / (80 * u), 4);
    const cloud = nebula * smooth(0.44, 0.82, n) * (0.5 + 0.5 * m);
    const tint = mixc(rgb(30, 60, 170), rgb(130, 40, 140), smooth(0.38, 0.68, m));
    o[0] = mix(0.03, 0.045, v) + tint[0] * cloud * 0.36;
    o[1] = mix(0.03, 0.05, v) + tint[1] * cloud * 0.36;
    o[2] = mix(0.09, 0.17, v) + tint[2] * cloud * 0.36;
  });
  const r = rng(seed * 131 + 7);
  const n = Math.round((w * h) / (u * u) / 900);
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, s = 1 + 2 * r(), a = 0.2 + 0.6 * r();
    c.glow(x, y, s * u * 1.5, ST.twinkle, a, 2.2);
    if (s > 2.8 && a > 0.55) {
      const f = 7 * u;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) c.streak(x, y, x + dx * f, y + dy * f, 1.2 * u, ST.twinkle, 0.5);
    }
  }
}

/** One of the game's sprites, `half` pixels from centre to edge, turned `rot` degrees. */
function stSprite(c, pixel, cx, cy, half, rot = 0) {
  const a = (-rot * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a), reach = half * 1.42;
  c.paint([cx - reach, cy - reach, cx + reach, cy + reach], (x, y, o) => {
    const dx = (x - cx) / half, dy = (y - cy) / half;
    const u = dx * cs - dy * sn, v = dx * sn + dy * cs;
    if (Math.abs(u) > 1 || Math.abs(v) > 1) return;
    const p = pixel(u, v);
    o[0] = clamp(p[0] / 255); o[1] = clamp(p[1] / 255); o[2] = clamp(p[2] / 255); o[3] = clamp(p[3] / 255);
  });
}
/** The ship sprite, with its engine light carried on behind it. */
function stShip(c, x, y, half, rot = 0) {
  const a = (rot * Math.PI) / 180, bx = -Math.sin(a), by = Math.cos(a); // the way the tail points
  const ex = x + bx * half * 0.74, ey = y + by * half * 0.74;
  c.streak(ex, ey, ex + bx * half * 1.5, ey + by * half * 1.5, half * 0.5, ST.flame, 0.9);
  c.streak(ex, ey, ex + bx * half * 0.9, ey + by * half * 0.9, half * 0.22, [1, 0.95, 0.7], 0.9);
  c.glow(ex, ey, half * 0.8, ST.flame, 0.5, 2);
  c.glow(x, y, half * 2.1, rgb(90, 150, 255), 0.14, 2);
  stSprite(c, shipPixel, x, y, half, rot);
}
/** A falling star sprite, glowing, with the trail of its fall. */
function stStar(c, x, y, half, rot, trail = 0) {
  if (trail > 0) {
    c.streak(x, y, x, y - trail, half * 0.95, ST.gold, 0.5);
    c.streak(x, y, x, y - trail * 0.7, half * 0.4, [1, 0.97, 0.8], 0.5);
  }
  c.glow(x, y, half * 3.4, ST.gold, 0.3, 2.4);
  stSprite(c, starPixel, x, y, half, rot);
  c.glow(x, y, half * 0.5, [1, 1, 0.9], 0.3, 1.5);
}
/** A rock: the game's red disc, given a lit side and a trail. */
function stRock(c, x, y, r, trail = 0, dim = 1) {
  if (trail > 0) c.streak(x, y, x, y - trail, r * 1.8, ST.rock, 0.3 * dim);
  c.glow(x, y, r * 2.2, ST.rock, 0.16 * dim, 2);
  c.shape(sdCircle(x, y, r), [x - r - 2, y - r - 2, x + r + 2, y + r + 2], (px, py, o) => {
    const t = clamp(Math.hypot(px - (x - r * 0.35), py - (y - r * 0.4)) / (r * 1.5));
    const rim = smooth(0.8, 1.0, Math.hypot(px - x, py - y) / r);
    const k = (1.22 - 0.6 * t * t) * (1 - 0.25 * rim) * dim;
    o[0] = clamp(ST.rock[0] * k); o[1] = clamp(ST.rock[1] * k); o[2] = clamp(ST.rock[2] * k);
  });
}

function starCatcher(font) {
  const art = path.join(ROOT, 'examples', 'star-catcher', 'art');
  mkdirSync(art, { recursive: true });

  // Background, 3840x2160: the ship banking after a star on the right, the left kept calm.
  {
    const u = 6, c = new Canvas(3840, 2160);
    stSky(c, u, 5);
    stRock(c, 1700, 760, 46, 300, 0.6);
    stRock(c, 2120, 380, 70, 420, 0.8);
    stRock(c, 3520, 1560, 112, 700);
    stStar(c, 1960, 1330, 62, 20, 330);
    stStar(c, 2330, 700, 92, -14, 470);
    stStar(c, 3420, 470, 76, 30, 400);
    stStar(c, 2860, 300, 50, 8, 250);
    stStar(c, 3130, 1010, 128, -8, 600);
    stShip(c, 2690, 1420, 270, 15);
    c.vignette(0.5, 0.5);
    const big = path.join(TMP, 'star-catcher-background.png');
    c.save(big);
    magick(big, '-quality', 90, path.join(art, 'background.jpg'));
  }

  // Cover, 1200x1800, drawn at twice that.
  {
    const u = 8, c = new Canvas(2400, 3600);
    stSky(c, u, 14, 1.2);
    stRock(c, 2010, 1560, 150, 760, 0.85);
    stRock(c, 380, 3050, 128, 640);
    stRock(c, 1990, 2420, 76, 380, 0.7);
    stStar(c, 400, 1500, 96, 16, 480);
    stStar(c, 520, 2330, 140, -20, 660);
    stStar(c, 2000, 3000, 110, 26, 520);
    stStar(c, 1440, 1900, 300, -10, 1200);
    stShip(c, 1150, 2700, 520, -7);
    c.vignette(0.5, 0.55);
    const big = path.join(TMP, 'star-catcher-cover.png'), small = path.join(TMP, 'star-catcher-cover-small.png'), name = path.join(TMP, 'star-catcher-name.png');
    c.save(big);
    finish(big, small, '1200x1800');
    lettering(name, font, [
      { text: 'STAR', scale: 1.75, fill: ['#fff6c0', '#ffb62e'] },
      { text: 'CATCHER', fill: ['#ffffff', '#a9c8ff'] },
    ], { size: 300, bold: 9, outline: 16, width: 1020 });
    nameOnCover(small, name, 80, path.join(art, 'cover.jpg'));
  }

  // Icon, 512x512, drawn at 1536: the ship under a star.
  {
    const u = 10, c = new Canvas(1536, 1536);
    stSky(c, u, 27, 1.5);
    c.glow(768, 768, 900, rgb(50, 70, 200), 0.25, 1.6);
    stStar(c, 1010, 500, 235, 14, 0);
    stShip(c, 700, 920, 400, -12);
    c.vignette(0.55, 0.6);
    const big = path.join(TMP, 'star-catcher-icon.png');
    c.save(big);
    finish(big, path.join(art, 'icon.png'), '512x512');
  }

  lettering(path.join(art, 'logo.png'), font, [{ text: 'STAR CATCHER', fill: ['#fff6c0', '#ffb62e'] }], { size: 360, bold: 10, outline: 16, width: 1800 });
}

// ════════════════════════════════════════════════════════════════════════
// hello-ecs: 8x8 squares in a 2D framebuffer, spawned on the golden angle
// ════════════════════════════════════════════════════════════════════════
const HE = {
  white: [1, 1, 1],
  // Tint values of the squares A spawns, in the order the cart cycles them
  tints: [rgb(255, 128, 64), rgb(64, 255, 128), rgb(255, 64, 192), rgb(64, 128, 255)],
  ink: rgb(20, 8, 22),
};
/** The cart's backdrop colour for a shade of 0..1 (it drifts through these as it runs). */
const heBack = (shade, o) => { o[0] = (0x20 + 63 * shade) / 255; o[1] = 0x18 / 255; o[2] = 0x30 / 255; };

/**
 * A picture made of framebuffer pixels `k` screen pixels wide. The backdrop
 * is brightest around (lx, ly), in framebuffer pixels.
 */
function heCanvas(w, h, k, lx, ly) {
  const c = new Canvas(w * k, h * k);
  const reach = Math.hypot(w, h) * 0.62;
  c.fill((x, y, o) => {
    const fx = Math.floor(x / k), fy = Math.floor(y / k);
    const d = Math.hypot(fx - lx, fy - ly) / reach;
    heBack(Math.round(clamp(1 - d) ** 1.6 * 14) / 14, o); // in steps, like the cart's
  });
  return c;
}
/** One square, `size` framebuffer pixels wide with its corner at fx,fy, snapped to the pixel grid. */
function heSquare(c, k, fx, fy, color, alpha = 1, size = 8) {
  const x = Math.round(fx) * k, y = Math.round(fy) * k, s = size * k;
  c.paint([x, y, x + s, y + s], (px, py, o) => { o[0] = color[0]; o[1] = color[1]; o[2] = color[2]; o[3] = alpha; });
}
const heGlow = (c, k, fx, fy, color, strength = 0.3, size = 8) => c.glow((Math.round(fx) + size / 2) * k, (Math.round(fy) + size / 2) * k, size * 2.6 * k, color, strength, 2);

/**
 * Play the cart's own rules: the player walks a small circle and spawns
 * `count` squares, each leaving on the golden angle at 90 px/s and bouncing
 * off the edges of a w x h field. Returns every square's recent positions.
 */
function heBurst(w, h, px, py, count, every, tail) {
  const squares = [];
  const frames = Math.round(count * every);
  const at = (f) => [px + 14 * Math.cos(f * 0.09), py + 14 * Math.sin(f * 0.09)];
  for (let n = 1; n <= count; n++) {
    const born = Math.round((n - 1) * every), a = n * 2.399;
    let [x, y] = at(born), vx = Math.cos(a) * 90, vy = Math.sin(a) * 90;
    const path = [];
    for (let f = born; f < frames; f++) {
      x += vx / 60; y += vy / 60;
      if (x < 0 || x > w - 8) vx = -vx;
      if (y < 0 || y > h - 8) vy = -vy;
      x = clamp(x, 0, w - 8); y = clamp(y, 0, h - 8);
      path.push([x, y]);
    }
    if (path.length) squares.push({ color: HE.tints[n % 4], path: path.slice(-tail) });
  }
  return { squares, player: at(frames) };
}
function heDrawBurst(c, k, burst) {
  for (const s of burst.squares) {
    // the trail: where the square was, fading
    for (let i = 0; i < s.path.length - 1; i += 3) {
      const t = (i + 1) / s.path.length;
      heSquare(c, k, s.path[i][0], s.path[i][1], s.color, 0.3 * t * t);
    }
  }
  for (const s of burst.squares) {
    const [x, y] = s.path.at(-1);
    heGlow(c, k, x, y, s.color);
    heSquare(c, k, x, y, s.color);
  }
  heGlow(c, k, burst.player[0], burst.player[1], HE.white, 0.5);
  heSquare(c, k, burst.player[0], burst.player[1], HE.white);
}

// A 5x7 block alphabet, enough for the name: every dot is drawn as a square.
const HE_FONT = {
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
};
/** Columns a word takes: letters and the one-column gaps between them. */
const heWidth = (word) => [...word].reduce((n, ch) => n + HE_FONT[ch][0].length + 1, -1);
/** Draw a word in squares of `cell` screen pixels, top left at x,y. colors: one per letter. */
function heWord(c, word, x, y, cell, colors, shadow = true) {
  let col = 0;
  [...word].forEach((ch, i) => {
    const rows = HE_FONT[ch];
    rows.forEach((row, ry) => [...row].forEach((on, rx) => {
      if (on !== '1') return;
      const px = x + (col + rx) * cell, py = y + ry * cell, s = cell - Math.max(1, Math.round(cell / 8));
      if (shadow) c.paint([px + cell * 0.3, py + cell * 0.3, px + cell * 0.3 + s, py + cell * 0.3 + s], (a, b, o) => { o[0] = HE.ink[0]; o[1] = HE.ink[1]; o[2] = HE.ink[2]; o[3] = 0.85; });
      const color = colors[i % colors.length];
      c.paint([px, py, px + s, py + s], (a, b, o) => { o[0] = color[0]; o[1] = color[1]; o[2] = color[2]; o[3] = 1; });
    }));
    col += rows[0].length + 1;
  });
}

function helloEcs() {
  const art = path.join(ROOT, 'examples', 'hello-ecs', 'art');
  mkdirSync(art, { recursive: true });
  const [orange, green, pink, blue] = HE.tints;

  // Background, 3840x2160: a 320x180 field at 12 screen pixels a pixel.
  {
    const k = 12, c = heCanvas(320, 180, k, 226, 90);
    heDrawBurst(c, k, heBurst(320, 180, 222, 86, 64, 1, 30));
    c.vignette(0.4, 0.55);
    const big = path.join(TMP, 'hello-ecs-background.png');
    c.save(big);
    magick(big, '-quality', 92, path.join(art, 'background.jpg'));
  }

  // Cover, 1200x1800: a 200x300 field at 12, halved; the name in squares.
  {
    const k = 12, c = heCanvas(200, 300, k, 96, 206);
    // squares that have flown up behind the name are left out, so it stays readable
    const burst = heBurst(200, 300, 96, 206, 84, 1.1, 34);
    burst.squares = burst.squares.filter((s) => s.path.every(([, y]) => y > 146));
    heDrawBurst(c, k, burst);
    const hello = 6 * k, ecs = 10 * k;
    heWord(c, 'HELLO', (2400 - heWidth('HELLO') * hello) / 2, 20 * k, hello, [HE.white]);
    heWord(c, 'ECS', (2400 - heWidth('ECS') * ecs) / 2, 70 * k, ecs, [blue, orange, green]);
    c.vignette(0.3, 0.75);
    const big = path.join(TMP, 'hello-ecs-cover.png');
    c.save(big);
    magick(big, '-filter', 'Box', '-resize', '1200x1800!', '-quality', 94, path.join(art, 'cover.jpg'));
  }

  // Icon, 512x512: a 64x64 field at 8: the white square and one of each colour leaving it.
  {
    const k = 8, c = heCanvas(64, 64, k, 28, 28);
    const cx = 28, cy = 28;
    [[blue, 0.5, 18], [orange, 2.1, 17], [green, 3.7, 18], [pink, 5.3, 17]].forEach(([color, a, d]) => {
      for (let i = 1; i <= 4; i++) heSquare(c, k, cx + Math.cos(a) * (d - i * 3), cy + Math.sin(a) * (d - i * 3), color, 0.34 - i * 0.07);
      heGlow(c, k, cx + Math.cos(a) * d, cy + Math.sin(a) * d, color, 0.35);
      heSquare(c, k, cx + Math.cos(a) * d, cy + Math.sin(a) * d, color);
    });
    heGlow(c, k, cx, cy, HE.white, 0.6);
    heSquare(c, k, cx, cy, HE.white);
    c.vignette(0.4, 0.65);
    c.save(path.join(art, 'icon.png'));
  }

  // Logo: the name in squares. Drawn twice, in colour and as a white mask, to cut it out.
  {
    const cell = 32, word = 'HELLO ECS', w = heWidth(word) * cell, h = 7 * cell;
    const colour = new Canvas(w, h), mask = new Canvas(w, h);
    heWord(colour, word, 0, 0, cell, [HE.white, HE.white, HE.white, HE.white, HE.white, HE.white, blue, orange, green], false);
    heWord(mask, word, 0, 0, cell, [HE.white], false);
    const a = path.join(TMP, 'hello-ecs-logo-colour.png'), b = path.join(TMP, 'hello-ecs-logo-mask.png'), cut = path.join(TMP, 'hello-ecs-logo-cut.png');
    colour.save(a); mask.save(b);
    magick(a, b, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', cut);
    outlined(cut, path.join(art, 'logo.png'), { outline: 10, outlineColor: '#14081a', kernel: 'Square', width: 1600 });
  }
}

// ════════════════════════════════════════════════════════════════════════
// lit-scene: 4K renders of the scene itself (capture-art.mjs --key-art)
// ════════════════════════════════════════════════════════════════════════
// The cart has no lettering of its own, so its name is set in Bevy's font,
// in the gold of its metal spheres. lit-scene-core is the same scene built
// another way: the same pictures, with its own name on the cover and logo.
const LIT_GOLD = ['#fff2c4', '#e0a23a'], LIT_STEEL = ['#ffffff', '#b8c4d8'];

function litScene(font) {
  const cover4k = path.join(RENDERS, 'lit-scene-cover.png'), back4k = path.join(RENDERS, 'lit-scene-background.png');
  for (const f of [cover4k, back4k]) if (!existsSync(f)) throw new Error(`${path.relative(ROOT, f)} is missing: run scripts/capture-art.mjs --key-art first`);
  for (const [dir, tag] of [['art', null], ['art-lit-scene-core', '(core)']]) {
    const art = path.join(ROOT, 'examples', 'lit-scene', dir);
    mkdirSync(art, { recursive: true });

    // Background: the low wide render as it is; its night sky is the calm half.
    magick(back4k, '-quality', 90, path.join(art, 'background.jpg'));

    // Cover: a portrait slice of the close render, the sky deepened a little behind the name.
    const small = path.join(TMP, 'lit-cover-small.png'), name = path.join(TMP, 'lit-name.png');
    magick(cover4k, '-gravity', 'center', '-crop', `1440x2160${LIT_CROP.cover}`, '+repage', '-filter', 'Lanczos', '-resize', '1200x1800!',
      '(', '-size', '1200x1800', 'radial-gradient:white-#8088a0', ')', '-compose', 'Multiply', '-composite', small);
    lettering(name, font, [
      { text: 'LIT', scale: 1.62, fill: LIT_GOLD },
      { text: 'SCENE', fill: LIT_GOLD },
      ...(tag ? [{ text: tag, scale: 0.5, fill: LIT_STEEL }] : []),
    ], { size: 330, bold: 10, outline: 16, outlineColor: '#090b12', width: tag ? 820 : 900 });
    nameOnCover(small, name, tag ? 56 : 80, path.join(art, 'cover.jpg'));

    // Icon: a square of the same render, on the torus and the spheres round it.
    magick(cover4k, '-gravity', 'center', '-crop', `${LIT_CROP.icon}`, '+repage', '-filter', 'Lanczos', '-resize', '512x512!', path.join(art, 'icon.png'));

    lettering(path.join(art, 'logo.png'), font, [{ text: tag ? `LIT SCENE ${tag}` : 'LIT SCENE', fill: LIT_GOLD }],
      { size: 360, bold: 10, outline: 16, outlineColor: '#090b12', width: tag ? 2000 : 1600 });
  }
}
// Where the cover and the icon are cut from the 3840x2160 close render.
const LIT_CROP = { cover: '+0+0', icon: '1500x1500+0+0' };

// ════════════════════════════════════════════════════════════════════════
const all = { 'hello-ecs': helloEcs, 'star-catcher': starCatcher, 'lit-scene': litScene };
const want = process.argv.slice(2);
const font = gameFont();
for (const name of want.length ? want : Object.keys(all)) {
  if (!all[name]) throw new Error(`no key art for "${name}": ${Object.keys(all).join(', ')}`);
  all[name](font);
  console.log(`${name}: icon, cover, background, logo`);
}
rmSync(TMP, { recursive: true, force: true });
