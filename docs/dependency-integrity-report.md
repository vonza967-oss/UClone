# Dependency Integrity Report

## Root Cause

GitHub Actions failed at `npm ci` because `package.json` and `package-lock.json` had drifted. The lockfile did not fully represent the current dependency graph for the platform-specific optional packages needed by esbuild consumers.

The repaired lockfile now includes the Vitest/Vite esbuild peer resolution at `node_modules/vitest/node_modules/esbuild` plus its required `@esbuild/*` optional platform packages. The lockfile was regenerated with npm instead of edited by hand.

## Files Changed

- `package.json`
  - records `packageManager: npm@10.8.2`
  - records Node/npm engine guidance
  - adds `npm run deps:check`
- `package-lock.json`
  - regenerated from the declared dependency graph with npm
  - includes the required esbuild transitive and optional packages
- `.nvmrc`
  - records the local Node.js line: `20.19`
- `.github/workflows/ci.yml`
  - pins CI to Node.js `20.19.x`
  - adds a fast `Dependency Integrity` job before longer checks
- `scripts/check-dependency-integrity.sh`
  - verifies the lockfile can be regenerated without changes
  - verifies `npm ci` succeeds from a clean temporary install path
- `README.md`
  - documents the deterministic install path and dependency-change workflow

## New Prevention Measures

- CI has a dedicated `Dependency Integrity` job that runs before evaluation, lint, typecheck, tests, and build.
- The dependency check fails if `package-lock.json` is stale after `npm install --package-lock-only --include=optional`.
- The dependency check fails if `npm ci --include=optional` cannot install from a clean temporary directory.
- CI and local guidance use the same Node.js and npm lines.
- README instructions state that `package-lock.json` must be committed whenever dependency metadata changes.

## Developer Command

After changing dependencies, run:

```bash
nvm use
npm run deps:check
npm run ci
```

Commit `package.json` and `package-lock.json` together.
