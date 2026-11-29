# tenebrae

Isometric action-horror PWA: a parish exorcist in 1970s London. Read `PLAN.md` before any work; it is the source of truth for scope, systems, graphics and milestones.

## How to work

- Work on one milestone from `PLAN.md` section 8 at a time, on its own branch, as one pull request.
- Tick the milestone's checkboxes in `PLAN.md` in the same pull request.
- Run `just check` before every commit that you intend to push. It must pass.
- All commands go through the `justfile`. If you need a new command, add a recipe.
- Do not add a dependency beyond those in `PLAN.md` section 2 without stating the reason in the pull request description.
- If a decision in `PLAN.md` turns out to be wrong, change `PLAN.md` in the same pull request and say why.

## Hard rules

- **No binary assets.** No images, models, audio samples or font files checked in, except generated PWA icons. Geometry, textures, audio and text come from code.
- **`src/sim/` is headless and deterministic.** No DOM, no three.js, no `Math.random`, no `Date`, no `performance.now`. Fixed 30 Hz timestep. One seeded PRNG, passed explicitly.
- **`src/render/` and `src/audio/` never mutate simulation state.** They read state and events only.
- **Any run must replay from `(seed, command log)`** to an identical state hash.
- **Only the palette in `PLAN.md` section 5** reaches the screen. New colours are added to that table first.
- TypeScript strict mode; no `any` without a comment explaining it.

## Layout

```
src/sim/      game logic
src/gen/      seeded generators (levels, textures, names, text)
src/render/   three.js scene, materials, post-process
src/audio/    WebAudio synthesis
src/ui/       HUD and screens (plain DOM)
src/input/    touch, mouse, keyboard -> sim commands
src/app/      boot, loop, saves, PWA glue
tests/sim/    vitest
tests/visual/ playwright screenshots
```

## Testing

- Every gameplay rule gets a vitest case in `tests/sim/`.
- Visual tests load fixed `?seed=&freeze=` URLs at 390x844 and 844x390. Update baselines only in a dedicated commit, and look at the new image before committing it.
- Debug URL parameters: `?seed=`, `?level=`, `?freeze=<tick>`, `?sight=1`, `?nopost=1`, `?hud=0`. `?level=arena` is the combat test room.

## Deployment

GitHub Pages from `main` via GitHub Actions. Vite `base` is `/tenebrae/`.

## Budgets

60 fps on a mid-range phone, under 150 draw calls per frame, initial JavaScript under 500 kB gzipped, level generation under 200 ms.
