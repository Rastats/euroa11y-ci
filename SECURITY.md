# Security Policy

## Scope & Threat Model

EuroA11y CI runs a headless Chromium-based browser against local build directories or user-specified URLs:

- **SSRF mitigation**: URL scans block loopback (`127.0.0.1`, `::1`, `localhost`), link-local (`169.254.0.0/16`, `fe80::/10`), and private RFC 1918 / CGNAT IP ranges unless `--allow-localhost` is explicitly provided. Non-HTTP(S) protocols (`file:`, `javascript:`, `data:`) are rejected.
- **Static directory traversal protection**: `--dir` resolves all HTTP requests strictly inside the canonical root directory and serves on `127.0.0.1` only.
- **Untrusted page bounding**: scanned pages execute JavaScript inside a Chromium sandbox; output selectors, HTML snippets, and node counts are clipped and capped to avoid unbounded memory or log injection.
- **Zero telemetry**: no URLs, reports, or usage metrics are sent to any external server.

## Reporting a Vulnerability

Please report security issues privately via GitHub Security Advisories on this repository or by email to `contact@euroa11y.com`. Include reproduction steps and affected version. We aim to acknowledge reports within 72 hours.
