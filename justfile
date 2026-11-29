# tenebrae — every command goes through here.

default:
    @just --list

# Install dependencies from the lockfile.
install:
    npm ci

# Generate PWA icons into public/icons (not checked in).
icons:
    node scripts/gen-icons.ts

# Development server.
dev: icons
    npx vite

# Type check app, tests and tooling.
typecheck:
    npx tsc -p tsconfig.json
    npx tsc -p tsconfig.node.json

# Lint.
lint:
    npx eslint .

# Production build into dist/.
build: icons
    npx vite build

# Simulation tests (vitest).
test:
    npx vitest run

# Screenshot tests (Playwright) against the production build.
visual: build
    npx playwright test --trace off

# Rewrite screenshot baselines. Commit them on their own, after looking at them.
visual-update: build
    npx playwright test --trace off --update-snapshots

# Everything that must pass before a push.
check: typecheck lint test visual

# Serve the production build locally at the Pages base path.
deploy-preview: build
    npx vite preview
