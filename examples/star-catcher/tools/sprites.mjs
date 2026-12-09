// star-catcher's two sprites as formulas over a -1..1 square (u right, v
// down), so they can be sampled at any size: make-assets.mjs samples them
// small for the cart's ship.png and star.png, scripts/make-art.mjs samples
// them large for the launcher key art. Each returns [r, g, b, a] in 0..255
// (not yet clamped or rounded).

export const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** Ship: a swept arrowhead with a cockpit and an engine glow. v -1 is the nose. */
export function shipPixel(u, v) {
  const half = (v + 0.9) * 0.55 * (v < 0.55 ? 1 : 1 - (v - 0.55) * 2.2);
  const d = half - Math.abs(u);
  const body = smooth(-0.04, 0.03, d) * (v > -0.9 ? 1 : 0);
  if (body <= 0) {
    const g = Math.exp(-((u * u) / 0.02 + ((v - 0.78) ** 2) / 0.01));
    return [255, 170 * g + 60, 40, 255 * g];
  }
  const shade = 0.55 + 0.45 * (1 - Math.abs(u) / Math.max(half, 0.01));
  const cockpit = Math.exp(-((u * u) / 0.008 + ((v + 0.15) ** 2) / 0.03));
  const stripe = Math.abs(Math.abs(u) - 0.18) < 0.035 && v > 0.1 ? 1 : 0;
  return [
    (70 + 120 * shade) * (1 - cockpit) + 120 * cockpit + 140 * stripe,
    (110 + 110 * shade) * (1 - cockpit) + 230 * cockpit + 30 * stripe,
    (170 + 80 * shade) * (1 - cockpit) + 255 * cockpit,
    255 * body,
  ];
}

/** Star: five gold points with a soft glow. */
export function starPixel(u, v) {
  const r = Math.hypot(u, v), a = Math.atan2(v, u) + Math.PI / 2;
  const sector = 2 * Math.PI / 5;
  const m = ((a % sector) + sector) % sector;
  const t = 1 - Math.abs(m - sector / 2) / (sector / 2);
  const edge = 0.36 + 0.58 * Math.pow(1 - t, 2.2);
  const inside = smooth(0.03, -0.03, r - edge);
  const glow = Math.exp(-r * r * 5) * 0.6;
  const a8 = Math.min(1, inside + glow) * 255;
  const hot = 1 - r;
  return [255, 190 + 60 * hot, 60 + 150 * hot * inside, a8];
}
