#!/usr/bin/env node
// Shoots each cart's title picture and play screenshots from the packed cart
// in dist/ (scripts/build.sh first), running in a romdev server, and writes
// them with art.json (the labels) into the cart's art directory. The other
// four pictures come from scripts/make-art.mjs.
//
//   node scripts/capture-art.mjs                # every cart
//   node scripts/capture-art.mjs star-catcher   # one
//   node scripts/capture-art.mjs --key-art      # lit-scene's 4K renders for make-art.mjs
//
// --key-art builds lit-scene with its `key-art` feature (3840x2160), packs it
// into target/art-renders and shoots the views the cover and background are
// made from. A software renderer takes about six seconds a frame at that
// size, so the run is a quarter of an hour. Run scripts/build.sh again
// afterwards: the feature build replaces the lit-scene wasm in target/.
//
// ROMDEV_URL names the server (default http://127.0.0.1:7331); wasmcart-pack
// comes from npx, or from a wasmcart checkout named by WASMCART_DIR.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_BASE = (process.env.ROMDEV_URL ?? 'http://127.0.0.1:7331').replace(/\/(mcp)?$/, '');
const SESSION = `wasmcart-bevy-art-${process.pid}`;
const RENDERS = path.join(ROOT, 'target', 'art-renders');

/** Call a romdev tool. node:http rather than fetch: a 4K range runs longer than fetch waits. */
function tool(name, args) {
  return new Promise((resolve, reject) => {
    const req = request(`${URL_BASE}/tool/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-romdev-session': SESSION } }, (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (d) => { text += d; }).on('end', () => {
        let body;
        try { body = JSON.parse(text); } catch { body = { text }; }
        if (res.statusCode >= 400 || body.error) reject(new Error(`${name}: ${body.error?.message ?? body.error ?? text}`));
        else resolve(body);
      });
    });
    req.on('error', reject);
    req.end(JSON.stringify(args));
  });
}
/** A step of a sequence: hold these buttons for this many frames. */
const hold = (buttons, frames) => ({ input: { ports: [buttons] }, frames });
const frameCount = (steps) => steps.reduce((n, s) => n + s.frames, 0);

// ─── lit-scene's camera ─────────────────────────────────────────────────
// The orbit starts at LIT_START and turns at fixed rates a second (src/lib.rs),
// so a view is reached by holding the pad for a counted number of frames.
const LIT_START = { yaw: 0.9, pitch: 0.5, dist: 13.5 };
function litMove(from, to) {
  const left = {
    yaw: Math.round(((to.yaw - from.yaw) / 1.6) * 60),
    pitch: Math.round((to.pitch - from.pitch) * 60),
    dist: Math.round(((to.dist - from.dist) / 6) * 60),
  };
  const steps = [];
  while (left.yaw || left.pitch || left.dist) {
    const n = Math.min(...Object.values(left).filter(Boolean).map(Math.abs));
    const pad = {};
    if (left.yaw) pad[left.yaw > 0 ? 'right' : 'left'] = true;
    if (left.pitch) pad[left.pitch > 0 ? 'up' : 'down'] = true;
    if (left.dist) pad[left.dist > 0 ? 'l' : 'r'] = true;
    steps.push(hold(pad, n));
    for (const k of Object.keys(left)) if (left[k]) left[k] -= Math.sign(left[k]) * n;
  }
  return steps;
}
/** A (the south button) drops a ball: n of them, eight frames apart. */
const litDrops = (n) => Array.from({ length: n }, () => [hold({ south: true }, 2), hold({}, 6)]).flat();
/** Steps and looks that visit `views` in order, dropping each view's `drops` balls on arrival. */
function litTour(views, shotPath) {
  const steps = [hold({}, 10)], looks = [];
  let at = LIT_START;
  views.forEach((v, i) => {
    steps.push(...litMove(at, v), ...litDrops(v.drops ?? 0), hold({}, v.wait ?? 2));
    looks.push({ frame: frameCount(steps), shot: shotPath(v, i), fields: ['yaw', 'pitch', 'dist', 'balls'] });
    at = v;
  });
  return { steps, looks };
}
const LIT_SHOTS = [
  { yaw: 1.67, pitch: 0.12, dist: 8, drops: 7, wait: 14, label: 'Dropped balls fall past the turntable and bounce among the metal and plastic spheres' },
  { yaw: 1.67, pitch: 0.5, dist: 13.5, wait: 30, label: 'The whole scene from above: a shadowed sun and three coloured lights circling it' },
  { yaw: 0.2, pitch: 0.2, dist: 7.5, drops: 3, wait: 20, label: 'Close on the cube, torus and cylinder as they turn' },
  { yaw: -0.5, pitch: 0.1, dist: 10.5, wait: 2, label: 'A low orbit: the roughness ramp, smooth to rough, catches the coloured lights' },
];
// The 4K views: `cover` is cropped to a portrait, `background` leaves the sky clear for a logo.
const LIT_KEY_ART = [
  { name: 'cover', yaw: 1.67, pitch: 0.12, dist: 8, drops: 7, wait: 14 },
  { name: 'background', yaw: 2.0, pitch: 0.1, dist: 10.5, wait: 40 },
];

// ─── what to shoot, cart by cart ────────────────────────────────────────
// `steps` drive the pad, `shots` name frames counted from the first step.
function helloEcsPlay() {
  // walk the white square round the field, pressing A every eight frames
  const dirs = [{ right: true }, { right: true, down: true }, { down: true }, { down: true, left: true }, { left: true }, { left: true, up: true }, { up: true }, { up: true, right: true }];
  const steps = [];
  for (let i = 0; i < 110; i++) {
    const d = dirs[Math.floor(i / 2) % dirs.length];
    steps.push(hold({ ...d, south: true }, 2), hold(d, 6));
  }
  return steps;
}
const CARTS = {
  'hello-ecs': {
    // no title screen: the cart opens on the white square alone
    title: 30,
    steps: helloEcsPlay,
    check: (f) => f.balls > 0,
    fields: ['balls'],
    shots: [
      { frame: 560, label: 'Dozens of coloured squares, each an entity with a position and a velocity, bouncing round the field' },
      { frame: 140, label: 'Early on: every press of A spawns a square at the white one and sends it off on the next golden-angle heading' },
      { frame: 860, label: 'A hundred entities in the framebuffer, drawn by one plain system' },
    ],
  },
  'star-catcher': {
    // no title screen: play starts at once, so the title is its opening frame.
    // Then the cart's own autopilot flies (a debug field).
    title: 20,
    autopilot: true,
    steps: () => [hold({}, 1500)],
    check: (f) => f.over === 0 && f.score > 0,
    fields: ['score', 'lives', 'over'],
    shots: [
      { frame: 1440, label: 'Score 30 on the last life: the ship weaves between two red rocks for the falling stars' },
      { frame: 420, label: 'A star and a rock falling side by side, the ship steering clear of the rock' },
      { frame: 780, label: 'Climbing toward a star as a rock drops past' },
      { frame: 1140, label: 'Score 25: the ship boosts up after a star at the top of the screen' },
    ],
  },
};
for (const name of ['lit-scene', 'lit-scene-core']) {
  CARTS[name] = {
    // no title screen: the scene as the cart opens on it, lights already moving
    title: 60,
    art: name === 'lit-scene' ? 'art' : `art-${name}`,
    package: 'lit-scene',
    jpeg: true,
    tour: LIT_SHOTS,
  };
}

async function capture(name) {
  const spec = CARTS[name];
  if (!spec) throw new Error(`no shots listed for "${name}": ${Object.keys(CARTS).join(', ')}`);
  const art = path.join(ROOT, 'examples', spec.package ?? name, spec.art ?? 'art');
  mkdirSync(art, { recursive: true });
  const ext = spec.jpeg ? 'jpg' : 'png';
  const loaded = await tool('loadMedia', { platform: 'wasmcart', path: path.join(ROOT, 'dist', `${name}.wasc`) });
  await tool('frame', { op: 'stepAndShot', frames: spec.title, path: path.join(art, 'title.png') });
  if (spec.autopilot) await tool('wasm', { op: 'write', name: 'autopilot', value: 1 });

  let steps, looks, labels;
  if (spec.tour) {
    ({ steps, looks } = litTour(spec.tour, (v, i) => path.join(art, `screenshot-${i + 1}.png`)));
    labels = spec.tour.map((v) => v.label);
  } else {
    steps = spec.steps();
    looks = spec.shots.map((s, i) => ({ frame: s.frame, shot: path.join(art, `screenshot-${i + 1}.png`), fields: spec.fields })).sort((a, b) => a.frame - b.frame);
    labels = spec.shots.map((s) => s.label);
  }
  const ran = await tool('input', { op: 'sequence', steps, looks });
  for (const look of ran.lookResults) {
    if (spec.check && !spec.check(look.fields)) throw new Error(`${name}: frame ${look.frame} is not a play screenshot: ${JSON.stringify(look.fields)}`);
  }
  if (spec.jpeg) {
    // a rendered 3D scene: JPEG is a fifth the size of the PNG and looks the same
    for (let i = 1; i <= labels.length; i++) {
      const png = path.join(art, `screenshot-${i}.png`);
      execFileSync('magick', [png, '-quality', '92', path.join(art, `screenshot-${i}.jpg`)]);
      rmSync(png);
    }
  }
  writeFileSync(path.join(art, 'art.json'), JSON.stringify({
    icon: 'icon.png',
    cover: 'cover.jpg',
    background: 'background.jpg',
    logo: 'logo.png',
    title: 'title.png',
    screenshots: labels.map((label, i) => ({ path: `screenshot-${i + 1}.${ext}`, label })),
  }, null, 2) + '\n');
  console.log(`${name}: title + ${labels.length} screenshots at ${loaded.fbWidth}x${loaded.fbHeight} -> ${path.relative(ROOT, art)}`);
}

async function keyArt() {
  mkdirSync(RENDERS, { recursive: true });
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
  run('cargo', ['build', '--release', '-p', 'lit-scene', '--features', 'key-art']);
  const cart = path.join(RENDERS, 'lit-scene-4k.wasc');
  const packArgs = ['--wasm', 'target/wasm32-wasip1/release/lit_scene.wasm', '--name', 'lit-scene-4k', '--width', '3840', '--height', '2160', '--output', cart];
  if (process.env.WASMCART_DIR) run('node', [path.join(process.env.WASMCART_DIR, 'bin', 'wasmcart-pack.js'), ...packArgs]);
  else run('npx', ['--yes', '-p', 'wasmcart', 'wasmcart-pack', ...packArgs]);
  const loaded = await tool('loadMedia', { platform: 'wasmcart', path: cart });
  const { steps, looks } = litTour(LIT_KEY_ART, (v) => path.join(RENDERS, `lit-scene-${v.name}.png`));
  console.log(`lit-scene key art: ${frameCount(steps)} frames at ${loaded.fbWidth}x${loaded.fbHeight} ...`);
  await tool('input', { op: 'sequence', steps, looks });
  console.log(`lit-scene key art: ${LIT_KEY_ART.map((v) => v.name).join(', ')} -> ${path.relative(ROOT, RENDERS)}`);
}

const args = process.argv.slice(2);
try {
  if (args.includes('--key-art')) await keyArt();
  else for (const name of args.length ? args : Object.keys(CARTS)) await capture(name);
} finally {
  await tool('host', { op: 'shutdown' }).catch(() => {});
}
