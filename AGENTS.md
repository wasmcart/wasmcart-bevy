# Making a wasmcart cart with Bevy: notes for agents

For an agent building a Bevy game as a wasmcart cart (`.wasc`). Copy this
file into the game's project. Working on wasmcart-bevy itself (this
repository) instead: the gate is `node test/run.mjs`, described in the README
under "This repo".

## The loop

The game is a `cdylib` crate; its `Cargo.toml` (Bevy with
`default-features = false`, the three `[patch.crates-io]` lines) is in the
README under "Cargo setup".

```sh
rustup target add wasm32-wasip1             # once
cargo build --release --target wasm32-wasip1
npx -p wasmcart wasmcart-pack --wasm target/wasm32-wasip1/release/my_game.wasm \
  --assets assets --art art/ --name my-game --version 0.1.0 -o my-game.wasc \
  --title "My Game" --description "One or two sentences." --author "Your Name" \
  --controls dpad,left_stick,a,start --width 1280 --height 720
npx wasmcart check my-game.wasc           # what the cart still lacks (--strict exits 1, for CI)
npx wasmcart my-game.wasc                 # play: window, audio, gamepad
npx wasmcart my-game.wasc --frames 300 --shot out.png   # headless: 300 frames, then a PNG
```

`wasmcart check` and the checklist after a pack need wasmcart 0.47.0 or later.

In this repository, an example is `examples/<name>/` with a row in the
`CARTS` table of `scripts/build.sh` (size, controls, title, description);
`scripts/build.sh <name>` builds and packs it into `dist/<name>.wasc`, with
its files from `assets/` and its launcher art from `art/` once that holds a
picture.

## A cart is not done until

- [ ] it carries its art: `icon`, `cover`, 3 to 6 labelled `screenshots`
      (and ideally `background`, `logo`, `title`) in `art/`
- [ ] the manifest has `title`, `description` and `author`
- [ ] `npx wasmcart check my-game.wasc` shows no `[ ]` or `[!]` lines
- [ ] you have LOOKED at frames from the packed `.wasc`: a cart that builds
      and runs 30 frames can still draw nothing
- [ ] every screen plays on a gamepad alone (keyboard and touch are extras)
- [ ] `--controls` names the buttons the game reads, so on-screen pads match

## Art

Launchers, play.wasmcart.org, ES-DE and RetroArch show the pictures a cart
carries, with no scraping. A cart without them is a blank tile. Full guide:
[docs/art.md](https://github.com/wasmcart/wasmcart/blob/main/docs/art.md).

| file in `art/` | shape | size |
|---|---|---|
| `icon.png` | square, no text, subject in the centre 80% circle | 512 x 512 (min 256) |
| `cover.png` / `.jpg` | portrait 2:3, the game's name on it, large | 600 x 900 or more |
| `screenshot-1.png` ... | real play | the cart's resolution |
| `background.jpg` | 16:9 key art, no text | 1920 x 1080 |
| `logo.png` | the name, transparent, wider than tall | 1280 wide |
| `title.png` | the title screen as the game shows it | the cart's resolution |

- Screenshots and the title come from the running cart:
  `npx wasmcart my-game.wasc --frames 600 --shot art/screenshot-1.png`, or play
  it with `--term --shot art/screenshot-2.png` and quit with `q` to keep that
  frame. Never mock-ups.
- Label the screenshots in `art/art.json`:
  `{"screenshots":[{"path":"screenshot-1.png","label":"Trading in a busy harbour"}]}`
  (with an art.json, name every file there: it replaces the by-name lookup).
- Icon, cover, background and logo are drawn or rendered art: make them from
  the game's own assets and look, at the sizes above.
- Never commit placeholder images into `art/`: whatever is there ships.

## Bevy specifics

- Build for `wasm32-wasip1`, not `wasm32-unknown-unknown`: Bevy reads
  `std::time::Instant`, which panics there.
- `wasmcart_bevy::cart!(CART, app)` emits the exports. Write a function that
  builds the `App` with `WasmcartPlugins`; never call `App::run`.
- Leave these Bevy features off: `bevy_winit`, `bevy_gilrs`, `bevy_audio`,
  `bevy_log`, `multi_threaded`, `webgl2`, `webgpu`, `web`. Always set
  `default-features = false`.
- Pass the `CartConfig::new(w, h)` size as `--width`/`--height`. The cart
  does not follow host resizes.
- Pads are Bevy `Gamepad` entities. Read every one and merge them, so any
  pad plays and an idle second pad changes nothing. Keyboard and pointer
  arrive only with `.keyboard()` / `.pointer()` on the `CartConfig`. The
  host draws any on-screen pad; never draw one.
- Sound is `Res<Audio>` with `AudioClip` (WAV files or `AudioClip::tone`),
  not `bevy_audio`. No Ogg or MP3.
- Assets load through the `AssetServer` from what `--assets` packed. No
  `load_folder`, no `.meta` files.
- The cart must run on a compatibility-mode WebGPU device as well as core.
  `.prefer_core()` asks for core where the GPU has it. Several
  shadow-casting point lights need core.
- `.debug()` with `cart!(CART, app, debug)` exports named debug fields for
  checks and test switches (`CartDebug`). Leave it off in a release cart.

## Checking on a host

- `npx wasmcart test` plays the test cart: pads, touch, keyboard, sound and
  saves, to tell a host problem from a game problem.
- `--seed n` makes a run deterministic (fixed clock, seeded RNG): use it to
  compare frames between
  builds.
- Test the packed `.wasc`, and in a browser host as well as Node when the
  game targets the web.
- Read every warning the pack prints, and the checklist after it.

## References

- [wasmcart-bevy README](https://github.com/wasmcart/wasmcart-bevy#readme): Cargo setup, input, audio, debug fields, known gaps
- [wasmcart-rust-examples](https://github.com/wasmcart/wasmcart-rust-examples): two complete Bevy games with art, each a crate to copy
- [Making a cart, for agents](https://github.com/wasmcart/wasmcart/blob/main/docs/AGENTS-cart.md): the language-neutral version of this file
- [SPEC.md](https://github.com/wasmcart/wasmcart/blob/main/SPEC.md): the cart ABI and manifest
- [docs/art.md](https://github.com/wasmcart/wasmcart/blob/main/docs/art.md), [docs/input.md](https://github.com/wasmcart/wasmcart/blob/main/docs/input.md)
- [wasmcart-pack flags](https://github.com/wasmcart/wasmcart#wasmcart-pack)
