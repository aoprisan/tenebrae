# tenebrae — build plan

An isometric action-horror PWA. London, 1974–79. You are a parish exorcist: investigate, descend, learn the demon's name, bind it. Tone: Diablo 1, Clive Barker's Undying, Dennis Wheatley.

*Tenebrae* is the Holy Week service in which fifteen candles are put out one by one until the church is dark, ending in a sudden crash of noise (the strepitus). That is the game's clock and its ending.

## 1. Pillars

1. **Darkness is the default.** The player sees only what their light reaches. Everything else is black.
2. **Demons are bound, not killed.** Combat weakens; only the true name ends it.
3. **Slow and scarce.** Diablo 1 pace. Few enemies, each one dangerous. Few consumables.
4. **No binary assets.** All geometry, textures, audio and text come from code. No sprites, no samples, no model files.

## 2. Stack

- TypeScript (strict), Vite, three.js. No game engine, no UI framework (plain DOM for HUD and menus).
- `vite-plugin-pwa` for manifest and service worker; offline after first load.
- Vitest for simulation tests, Playwright for screenshot tests.
- `justfile` as the only entry point for commands.
- GitHub Pages via GitHub Actions. Vite `base` is `/tenebrae/`.
- Saves in IndexedDB.

Do not add dependencies beyond these without writing the reason in the PR description.

## 3. Repo layout

```
src/
  sim/        pure game logic, no DOM, no three.js
  gen/        seeded generators: levels, textures, names, case text
  render/     three.js scene, materials, post-process
  audio/      WebAudio synthesis
  ui/         HUD, case file screens, menus (DOM)
  input/      touch + mouse + keyboard -> sim commands
  app/        boot, game loop, save/load, PWA glue
tests/
  sim/        vitest
  visual/     playwright screenshots
justfile
PLAN.md
CLAUDE.md
```

## 4. Architecture rules

- **`sim/` is headless and deterministic.** Fixed 30 Hz timestep. Input is a list of commands per tick; output is state plus a list of events. No `Math.random`, no `Date`, no DOM. One seeded PRNG (mulberry32) passed explicitly.
- **`render/` and `audio/` only read state and events.** They never mutate the simulation.
- Rendering interpolates between the last two sim states.
- The world is a tile grid (1 tile = 1 m). Actors move continuously; pathfinding is A* on the grid.
- Any run is reproducible from `(seed, command log)`. Tests rely on this.
- Debug URL parameters: `?seed=`, `?level=`, `?freeze=<tick>`, `?sight=1`, `?nopost=1`, `?hud=0`. `?level=arena` is a bare room with three enemies beside the door, for tests and tuning.
- `window.tenebrae` is a read-only debug hook (tick, player, state hash, command log, draw calls) for tests and the console.

## 5. Graphics

### Camera and resolution
- Orthographic, yaw 45°, pitch 30° (2:1 dimetric, as Diablo). No rotation, no zoom.
- Render to an offscreen target whose short side is 270 px; long side follows the device aspect ratio. Works in portrait and landscape.
- Upscale to the canvas with nearest-neighbour filtering. `image-rendering: pixelated`.

### Scene
- Geometry is built in code from a small kit: wall, arch, pillar, stair, door, pew, coffin, altar, shelf, pipe, rail. Merge static geometry per level chunk; instance repeated props.
- Textures are generated at load as 64×64 layers of one array texture (so a level stays one draw call): brick, damp plaster, flagstone, wallpaper, wood, rust, plus a plain layer for cloth and skin. Value noise plus simple patterns. One texture spans 2 m.
- The camera never turns, so walls that would stand between it and the floor (those with floor on their far side) are cut away entirely, and only the two camera-facing sides of the remaining walls are built. Cut planes are unlit black. A wall is cut if floor lies within the three tiles behind it that its height would cover on screen.
- Actors are low-poly robed or coated figures, under 200 triangles, with code-driven animation (walk bob, lunge, stagger, kneel). Silhouette matters; detail does not.

### Light
- One primary light: the player's lantern. Hard radius of about 6 tiles with a steep falloff to pure black.
- Line of sight is computed in `sim/` on the grid and passed to the shader as a texture, so walls occlude light without shadow maps. Nothing outside the player's line of sight is drawn lit, whatever light falls on it.
- Secondary lights: candles, a failing sodium lamp, a television. Each flickers from a seeded noise function.
- Optional later: a single low-resolution shadow map for the lantern, behind a quality toggle.

### Post-process (one fullscreen pass)
1. Film grain.
2. Ordered dither (4×4 Bayer).
3. Quantise to the palette through a lookup texture. The lookup gives two palette colours and a mixing share per input colour; the dither picks between them. Only listed pairs of neighbouring colours may mix (`src/render/lut.ts`), which keeps the dither from approximating browns with red-green speckle.
4. Vignette, dithered to coal rather than blended, so that only palette colours reach the screen.

### Palette

| Name | Hex | Use |
|---|---|---|
| coal | `#0b0a0c` | darkness |
| soot | `#1c1a1e` | deep shadow |
| damp brick | `#3a2a26` | walls |
| oxblood | `#5c1a1b` | blood, vestments, danger |
| nicotine | `#b89b4a` | interiors, paper |
| sodium | `#e08a2c` | street light |
| candle | `#f2d38a` | lantern core |
| ward green | `#6f8f72` | institutional paint, sickness |
| bone | `#cfc6b0` | highlights, text |
| astral indigo | `#2a2350` | second sight shadow |
| astral violet | `#6b4fa3` | second sight mid |
| astral pale | `#b9c4ff` | spirits, hidden marks |

Second sight swaps the lookup texture to the astral rows, adds a slow UV distortion, and shows geometry flagged `astral`. The astral lookup places every colour by brightness alone on the ramp coal, indigo, violet, pale, so nothing keeps its mortal hue. The swap spreads pixel by pixel over a third of a second as the sight opens. Possessed hosts show pale in second sight whether or not the lantern reaches them.

### UI
- Typewriter face for case files, a condensed sans for headings, both from system font stacks or a single small open-licence webfont.
- HUD: faith and health as two candles that burn down. Tool slots along the bottom edge, sized for thumbs (minimum 48 px). The HUD is DOM over the canvas: every colour it names is a palette colour, but the browser anti-aliases text edges, so the palette-only test examines the rendered view with `?hud=0`.
- Case file screens look like manila folders with typed sheets and rubber stamps, drawn with CSS.

## 6. Audio

All synthesised with WebAudio; no sample files.
- Bed: low drone, filtered noise for tape hiss and distant traffic.
- Motifs: detuned plucked-string voice (Karplus-Strong), sparse, minor key.
- Events: bell (FM), footsteps by surface, door, match strike, the strepitus (a loud broadband crash).
- Second sight: bed pitch-shifts down and gains a reversed-feel reverb tail.
- Audio starts on first user gesture.

## 7. Game systems

### Player
- **Health**: physical harm.
- **Faith** (0–100): powers rites and second sight. Falls when fleeing a case, killing the possessed, or speaking a wrong name. Rises on a successful binding or a saved victim. At 0, rites fail.

### Tools
| Tool | Effect | Limit |
|---|---|---|
| Blessed blade | melee; harms everything | none |
| Holy water | thrown, small area; heavy damage to spirits, staggers possessed | carried count |
| Salt | draw a line or circle spirits cannot cross | carried count |
| Bell | stuns spirits in a radius | cooldown |
| Revolver | ranged; harms humans only | six rounds, rare ammunition |

### Controls
- The eye slot opens and closes second sight. The salt slot puts the bag in hand; drag on the floor to pour.
- Tap the floor to walk. Tap an enemy to close on it and strike once: one tap, one swing, so that restraint is possible. Tap a kneeling host to exorcise it.
- Holy water: tap the slot to take a vial in hand, then tap where it should land. The bell rings when its slot is tapped.
- Bodies do not block the player's movement (enemies keep apart from one another). Revisit if fights feel weightless.

### Combat numbers (M2)
The values live in `src/sim/constants.ts` and `ENEMY_SPECS` in `src/sim/state.ts`; this is the intent behind them.
- The blade does 20–30 in a narrow arc after a short windup. A struck cultist flinches and loses the blow he was preparing. The possessed do not flinch.
- A possessed host at 30% health or less drops to its knees for 4 s. Holy water (1.5 m splash, no damage) does the same at any health. Left alone it rises again at half health.
- Exorcism takes 2 s beside a kneeling host, holds the host down while it lasts, costs 5 faith to begin and returns 20 on success. Any blow taken, or walking away, breaks it. Killing a host costs 15 faith. At 0 faith the rite fails and the blade falls instead.
- The bell is for spirits: it stuns the possessed within 5 m for 2.5 s (the thing inside the host hears it), does nothing to cultists, and is heard by everything within 10 m. Cooldown 10 s.
- The possessed outrun the player, but their blow is slow enough to step out of. A cultist's nerve breaks once at low health; he runs for 4 s and comes back.
- Enemies stand idle until the player is within 7 m and in line of sight; one that notices rouses others within 6 m.

### Second sight
A toggle. Reveals astral geometry, hidden marks, shades, and which humans are possessed. Drains faith per second and raises a hidden attention value that spawns shades.

As built in M3 (values in `src/sim/constants.ts`):
- Faith drains 1.5 a second while the sight is open. At 0 it closes and will not open.
- Attention rises with every tick the sight is open and ebbs at half that rate when it is closed. The first shade rises after 8 s of sight, then one every 6 s, up to four at once, 5 to 9 m from the player.
- Shades do not leave when the sight closes. They are still there, unseen, and cannot be tapped as targets until it is opened again.
- **Shade**: slow (slower than the player's walk), 40 health. The blade harms it and makes it recoil; the bell stuns it; holy water destroys it; it cannot enter a salted tile. It costs no faith and does not count towards clearing a room.
- **Salt**: with the bag in hand, drag across the floor; each tile crossed within reach takes one measure (8 carried). A line is tiles in a row; a circle is the eight tiles round the player.
- **Hidden doors** are wall to mortal eyes, with their outline drawn in astral light. One opens when the player stands beside it with the sight open. The door and the room behind it are built as solid wall until then; when it opens, the walls in front fall away like any other wall that would hide floor.
- **Pickups** (holy water, salt) are taken by walking over them.

### Enemies (first set)
- **Possessed**: a human host. Fast melee. Killing the host costs faith; staggering then exorcising them restores it.
- **Cultist**: human, ranged or knife. Flees at low health.
- **Shade**: visible only in second sight. Immune to revolver. Blocked by salt.
- **Named demon**: one per case. Cannot die. See binding.

### Binding
- Each demon's name is three glyphs from a set of twelve, fixed by the case seed.
- Glyphs are found through investigation: a parish register, a victim's testimony, a mark visible only in second sight.
- When the demon's strength is below a threshold it staggers. The player starts the rite and enters the three glyphs in order.
- A correct name binds it. A wrong glyph costs faith and restores some of its strength.
- A rite performed inside a salt circle cannot be interrupted by shades.

### The hearse
Fifteen candles stand in the parish church. One goes out each time the player dies, abandons a case, or lets a victim die. When the last goes out, the strepitus sounds and the final descent opens whether the player is ready or not. Bound demons relight nothing.

### Structure
- **Hub**: the church in Spitalfields. Hearse, case board, stores, the stair down.
- **Cases**: short surface levels (terraced house, tower block flat, Mayfair townhouse). Each yields glyphs, supplies, and a key to the next stratum.
- **Descent**: five strata of three levels each: cellars and crypt, disused Tube, Victorian sewers, plague pit, Roman temple. Fifteen levels, fifteen candles.

## 8. Milestones

Each milestone is one branch and one pull request. Tick the boxes here as part of that PR.

### M0 — Scaffold
- [x] Vite + TypeScript strict, three.js, vitest, Playwright, ESLint.
- [x] `justfile`: `dev`, `build`, `test`, `visual`, `check`, `deploy-preview`.
- [x] GitHub Actions: run `just check`, deploy `main` to Pages.
- [x] PWA manifest, service worker, icons generated by a script.
- [x] `CLAUDE.md` with the architecture rules from section 4.

**Done when:** the Pages URL shows a blank installable app and CI is green.

### M1 — The look
- [x] One hand-authored crypt room (in code) built from the geometry kit.
- [x] Procedural textures.
- [x] Lantern light with grid line of sight and flicker.
- [x] Low-resolution target, post-process pass, palette lookup.
- [x] Tap or click to walk, with A* pathfinding.
- [x] Drone and footsteps.
- [x] Playwright screenshot of `?seed=1&freeze=120`.

**Done when:** on a phone, standing still in the crypt for ten seconds feels uneasy, and the frame rate holds 60.

### M2 — Combat
- [x] Health, faith, HUD candles.
- [x] Blade, holy water, bell.
- [x] Possessed and cultist with simple state machines.
- [x] Hit, stagger and death feedback; screen shake kept subtle.
- [x] Sim tests for damage, stagger and faith rules.

**Done when:** a three-enemy room is tense and can be lost.

### M3 — Second sight
- [x] Toggle, faith drain, attention value.
- [x] Astral palette, distortion, astral-only geometry.
- [x] Shade enemy, salt lines and circles.
- [x] Audio shift.

**Done when:** a hidden door can be found only with second sight, and using it too long gets the player killed.

### M4 — One full case
- [ ] Case file UI.
- [ ] Terraced house level with three glyph sources.
- [ ] Named demon, stagger threshold, rite input, binding.
- [ ] Win and fail outcomes.

**Done when:** a new player can finish the case in 10–15 minutes without instructions beyond the case file.

### M5 — Hub, hearse, descent
- [ ] Seeded level generator for the first stratum.
- [ ] Church hub, case board, hearse logic.
- [ ] Save and load in IndexedDB.
- [ ] Revolver and ammunition.

**Done when:** a session can run hub, case, three descent levels, and survive a reload.

### M6 — Content and finish
- [ ] Remaining four strata, each with its own kit pieces and one new enemy.
- [ ] Two more case types.
- [ ] Generated case text and demon lore.
- [ ] Final descent and strepitus ending.
- [ ] Settings: quality toggle, audio levels, reduced flicker.

## 9. Testing

- **Sim**: every rule in section 7 has a vitest case. Replay tests assert that `(seed, command log)` gives an identical state hash.
- **Visual**: Playwright loads fixed `?seed=&freeze=` URLs at 390×844 and 844×390 and compares screenshots. Update baselines deliberately, in their own commit.
- **`just check`** runs type check, lint, sim tests and visual tests. It must pass before any PR.

## 10. Budgets

- 60 fps on a mid-range phone; under 150 draw calls per frame.
- Initial JavaScript under 500 kB gzipped.
- Level generation under 200 ms.

## 11. Not in scope for now

Multiplayer, character classes, loot rarity tiers, voice acting, native app wrappers, any Rust or WASM.
