# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Check that likely skip links at the start of a page point to an existing, focusable target.

## [0.1.0] - 2026-12-07

### Added
- Zero-download system Chromium/Chrome/Edge auto-detection (`src/browser.ts`) for Linux (`ubuntu-latest`), macOS, and Windows.
- Built-in loopback-only static HTTP server (`--dir`) with automatic HTML route discovery and path traversal protection.
- WCAG 2.2 Level AA scanner (`axe-core` 4.13) + EuroA11y modular custom rules (`euroa11y-single-h1`, `euroa11y-focus-outline-removed`, `euroa11y-meta-viewport-zoom`).
- Schema-validated European accessibility standard packs: `en-301-549` (EU, 50 clauses), `rgaa-4.1.2` (France, 106 criteria), and `bitv-2.0` (Germany, 36 criteria).
- Regression baseline ratchet (`--baseline` / `--update-baseline`) with deterministic SHA-256 element fingerprints and dedicated exit code `2` on new regressions.
- OASIS SARIF 2.1.0 reporter (`--sarif`) for GitHub Code Scanning and sticky Pull Request Markdown comments (`--comment-pr`).
- Offline deterministic European Accessibility Act (Directive (EU) 2019/882) scope checker (`euroa11y-ci eaa`).
- Composite GitHub Action (`action.yml`) and self-testing CI workflow (`.github/workflows/ci.yml`).
