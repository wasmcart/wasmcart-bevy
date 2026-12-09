// A small software canvas for drawing key art from code: signed-distance
// shapes with soft edges, glows, streaks, shadows and noise, written out as
// PNG. Used by make-art.mjs; nothing here knows about any one cart.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
/** [r,g,b] 0..1 from 0..255 values. */
export const rgb = (r, g, b) => [r / 255, g / 255, b / 255];
export const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const scalec = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/** A seeded random source (mulberry32): the same art on every run. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ─── noise ──────────────────────────────────────────────────────────────
const hash2 = (x, y) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return mix(mix(hash2(xi, yi), hash2(xi + 1, yi), u), mix(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v);
}
/** Fractal noise, 0..1. */
export function fbm(x, y, octaves = 5) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < octaves; i++) {
    s += a * noise(x, y);
    n += a;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
    a *= 0.5;
  }
  return s / n;
}

// ─── signed distances (negative inside) ─────────────────────────────────
export const sdCircle = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;
/** Any simple polygon, points as [[x,y], ...]. */
export function sdPoly(pts) {
  const n = pts.length;
  return (x, y) => {
    let d = Infinity, s = 1;
    for (let i = 0, j = n - 1; i < n; j = i, i++) {
      const ex = pts[j][0] - pts[i][0], ey = pts[j][1] - pts[i][1];
      const wx = x - pts[i][0], wy = y - pts[i][1];
      const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey));
      const bx = wx - ex * t, by = wy - ey * t;
      d = Math.min(d, bx * bx + by * by);
      const c1 = y >= pts[i][1], c2 = y < pts[j][1], c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  };
}
/** Points of a regular polygon, first point at `rot` degrees (as macroquad's draw_poly). */
export function ngon(cx, cy, sides, r, rot = 0) {
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = (rot * Math.PI) / 180 + (i * 2 * Math.PI) / sides;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}
/** Corners of a w x h rectangle centred on cx,cy, turned by `rot` degrees. */
export function rect(cx, cy, w, h, rot = 0) {
  const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
}
export function bounds(pts, pad = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}

// ─── the canvas ─────────────────────────────────────────────────────────
export class Canvas {
  /** An opaque w x h picture, black to start. Colours are sRGB 0..1. */
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Float32Array(w * h * 3);
  }

  /** Set every pixel: fn(x, y, out) writes out[0..2]. */
  fill(fn) {
    const o = [0, 0, 0];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      fn(x + 0.5, y + 0.5, o);
      const i = (y * this.w + x) * 3;
      this.px[i] = o[0]; this.px[i + 1] = o[1]; this.px[i + 2] = o[2];
    }
  }

  /**
   * Visit the pixels of a box: fn(x, y, out) writes out[0..3] (r, g, b,
   * amount). mode 'over' blends by amount, 'add' adds colour * amount.
   */
  paint([x0, y0, x1, y1], fn, mode = 'over') {
    const o = [0, 0, 0, 0];
    const ax = Math.max(0, Math.floor(x0)), ay = Math.max(0, Math.floor(y0));
    const bx = Math.min(this.w, Math.ceil(x1)), by = Math.min(this.h, Math.ceil(y1));
    for (let y = ay; y < by; y++) for (let x = ax; x < bx; x++) {
      o[3] = 0;
      fn(x + 0.5, y + 0.5, o);
      const a = o[3];
      if (a <= 0) continue;
      const i = (y * this.w + x) * 3;
      if (mode === 'add') {
        this.px[i] += o[0] * a; this.px[i + 1] += o[1] * a; this.px[i + 2] += o[2] * a;
      } else {
        const k = Math.min(1, a);
        this.px[i] += (o[0] - this.px[i]) * k;
        this.px[i + 1] += (o[1] - this.px[i + 1]) * k;
        this.px[i + 2] += (o[2] - this.px[i + 2]) * k;
      }
    }
  }

  /**
   * Fill where sdf < 0 with a soft one-pixel edge. color is [r,g,b] or
   * fn(x, y, out). opts: alpha, grow (move the edge out), soft (edge width).
   */
  shape(sdf, box, color, { alpha = 1, grow = 0, soft = 1 } = {}) {
    const flat = Array.isArray(color);
    this.paint(box, (x, y, o) => {
      const d = sdf(x, y) - grow;
      if (d > soft) return;
      if (flat) { o[0] = color[0]; o[1] = color[1]; o[2] = color[2]; } else color(x, y, o);
      o[3] = alpha * clamp(0.5 - d / soft);
    });
  }
  /** A line of `width` along the edge of sdf. */
  stroke(sdf, box, width, color, opts = {}) {
    this.shape((x, y) => Math.abs(sdf(x, y)) - width / 2, box, color, opts);
  }
  /** A soft dark shadow of sdf, moved by dx,dy and blurred over `blur`. */
  shadow(sdf, [x0, y0, x1, y1], dx, dy, blur, alpha = 0.5) {
    this.paint([x0 + dx - blur, y0 + dy - blur, x1 + dx + blur, y1 + dy + blur], (x, y, o) => {
      const d = sdf(x - dx, y - dy);
      o[0] = 0; o[1] = 0; o[2] = 0;
      o[3] = alpha * smooth(blur, -blur, d);
    });
  }
  /** Additive round glow: colour * strength at the centre, gone by radius r. */
  glow(cx, cy, r, color, strength = 1, power = 2) {
    this.paint([cx - r, cy - r, cx + r, cy + r], (x, y, o) => {
      const t = Math.hypot(x - cx, y - cy) / r;
      if (t >= 1) return;
      o[0] = color[0]; o[1] = color[1]; o[2] = color[2];
      o[3] = strength * Math.pow(1 - t, power);
    }, 'add');
  }
  /** Additive glow that follows a shape: bright at its edge, gone `r` away. */
  halo(sdf, box, r, color, strength = 1, power = 2) {
    this.paint([box[0] - r, box[1] - r, box[2] + r, box[3] + r], (x, y, o) => {
      const d = sdf(x, y);
      if (d >= r) return;
      o[0] = color[0]; o[1] = color[1]; o[2] = color[2];
      o[3] = strength * Math.pow(1 - Math.max(0, d) / r, power);
    }, 'add');
  }
  /**
   * Additive tapered streak from (x0,y0), where it is `w` wide and full
   * strength, to (x1,y1), where it has faded out: a motion trail.
   */
  streak(x0, y0, x1, y1, w, color, strength = 1) {
    const ex = x1 - x0, ey = y1 - y0, len2 = ex * ex + ey * ey, len = Math.sqrt(len2);
    this.paint([Math.min(x0, x1) - w, Math.min(y0, y1) - w, Math.max(x0, x1) + w, Math.max(y0, y1) + w], (x, y, o) => {
      const t = ((x - x0) * ex + (y - y0) * ey) / len2;
      if (t < 0 || t > 1) return;
      const across = Math.abs((x - x0) * ey - (y - y0) * ex) / len;
      const half = (w / 2) * (1 - 0.75 * t);
      if (across >= half) return;
      const k = 1 - across / half;
      o[0] = color[0]; o[1] = color[1]; o[2] = color[2];
      o[3] = strength * k * k * (1 - t) * (1 - t) * smooth(0, 0.04, t + 0.04);
    }, 'add');
  }
  /** Darken toward the corners. */
  vignette(amount = 0.45, start = 0.55) {
    const { w, h } = this;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x + 0.5) / w - 0.5, dy = (y + 0.5) / h - 0.5;
      const k = 1 - amount * smooth(start, 1.0, Math.hypot(dx, dy) * 1.414);
      const i = (y * w + x) * 3;
      this.px[i] *= k; this.px[i + 1] *= k; this.px[i + 2] *= k;
    }
  }

  /** Write an 8-bit RGB PNG (with a little dither, so gradients do not band). */
  save(file) {
    const { w, h, px } = this;
    const raw = Buffer.alloc((w * 3 + 1) * h);
    let p = 0;
    for (let y = 0; y < h; y++) {
      raw[p++] = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3;
        const dither = hash2(x, y) - 0.5;
        for (let c = 0; c < 3; c++) raw[p++] = clamp(Math.round(px[i + c] * 255 + dither), 0, 255);
      }
    }
    writeFileSync(file, encodePng(w, h, raw, 2));
  }
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** PNG from filtered scanlines; colorType 2 = RGB, 6 = RGBA. */
function encodePng(w, h, raw, colorType) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = colorType;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}
