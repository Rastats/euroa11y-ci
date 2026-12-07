# Contributing to EuroA11y CI

Thank you for helping make European web accessibility tooling open, accurate, and easy to adopt in CI.

## Quick Setup

Requires Node.js >= 20 and any installed Chromium-based browser (Chrome, Chromium, or Edge).

```bash
npm ci
npm run check
```

`npm run check` runs TypeScript strict type checking, builds `dist/`, validates every standard pack in `standards/`, and executes unit + real-browser integration tests.

## High-Impact Ways to Contribute

### 1. Add a European or National Standard Pack (`standards/*.json`)

Every EU member state transposes the European Accessibility Act (Directive (EU) 2019/882) and Web Accessibility Directive (Directive (EU) 2016/2102) with local references and checkpoints. Needed packs include:

- **Italy (`it-agid.json`)** — Linee Guida AgID / Legge Stanca
- **Spain (`es-une-en301549.json`)** — UNE-EN 301 549 / RD 1112/2018
- **Netherlands (`nl-digitoegankelijk.json`)** — Digitoegankelijk / WCAG-EM NL
- **United Kingdom (`uk-psbar.json`)** — Public Sector Bodies Accessibility Regulations
- **Sweden (`se-dos.json`)**, **Poland**, **Belgium (AnySurfer)**, **Austria**, **Ireland**, **Portugal**

How to add a pack:
1. Copy `standards/bitv-2.0.json` to `standards/<your-id>.json`.
2. Fill in authoritative official criteria and cite the primary legal/technical `sourceUrl` + `readOn` date.
3. Map each criterion strictly to valid WCAG 2.2 A/AA success criterion numbers (`"1.1.1"`, `"1.4.3"`, etc.). Never invent criteria.
4. Run `npm run build && npm run validate:standards && npm test`.
5. Update the standards table in `README.md` and open a Pull Request.

### 2. Add a Modular Custom WCAG 2.2 Rule (`src/custom-rules.ts`)

High-value deterministic checks not fully covered by `axe-core`:
- `euroa11y-focus-not-obscured` (WCAG 2.4.11 — sticky headers covering focused elements)
- `euroa11y-lang-valid-bcp47` (stricter BCP-47 subtag validation)
- `euroa11y-reduced-motion` (detecting infinite CSS animations lacking `prefers-reduced-motion`)
- `euroa11y-font-glyph-coverage` (detecting missing glyphs for declared page language)

Each rule PR should include:
- A minimal failing HTML fixture and a passing HTML fixture in `test/fixtures/`
- Deterministic unit/integration assertions proving 0 false positives on `test/fixtures/clean/`

### 3. Add a Framework CI Recipe (`examples/`)

Tested `.github/workflows/*.yml` examples for Next.js, Astro, Vite, Eleventy, Nuxt, SvelteKit, Docusaurus, and Hugo.

## PR Guidelines

- Keep PRs focused and include confirming tests.
- Never claim automated scans equal legal compliance; keep disclaimers accurate.
- All code and documentation must pass `npm run check` with zero warnings or errors.
