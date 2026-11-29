# tenebrae

Isometric action-horror PWA: a parish exorcist in 1970s London. See `PLAN.md` for the build plan and `CLAUDE.md` for the working rules.

## Commands

Needs Node 22.18+ and [`just`](https://github.com/casey/just).

```
just install         # npm ci
just dev             # dev server
just check           # type check, lint, sim tests, visual tests
just deploy-preview  # production build served at /tenebrae/
```

Visual tests need Playwright's Chromium once: `npx playwright install chromium`.
